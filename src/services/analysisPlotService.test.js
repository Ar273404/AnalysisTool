import { describe, expect, it } from "vitest";
import {
  buildGpsRadarOverlay,
  buildGpsTrajectoryPlot,
  buildSelectedPlots,
  calculatePaddedDomain,
  areAzimuthReferencesCompatible,
  findNearestPlotPoint,
  getBrushSelectionForXRange,
  getBrushXRange,
  isPointInXRange,
} from "./analysisPlotService";

describe("Nearest plotted point selection", () => {
  it("returns an existing record nearest to the click in chart coordinates", () => {
    const firstTrackPoint = {
      x: 2,
      y: 8,
      series: "Radar TRK-046",
      trackId: "TRK-046",
      recordNumber: 1,
    };
    const secondTrackPoint = {
      x: 8,
      y: 2,
      series: "Radar TRK-047",
      trackId: "TRK-047",
      recordNumber: 2,
    };

    expect(
      findNearestPlotPoint(
        [firstTrackPoint, secondTrackPoint],
        { x: 19, y: 19 },
        { x: 0, y: 0, width: 100, height: 100 },
        [0, 10],
        [0, 10],
      ),
    ).toBe(firstTrackPoint);
    expect(
      findNearestPlotPoint(
        [firstTrackPoint, secondTrackPoint],
        { x: 79, y: 79 },
        { x: 0, y: 0, width: 100, height: 100 },
        [0, 10],
        [0, 10],
      ),
    ).toBe(secondTrackPoint);
  });

  it("does not invent a point when chart coordinates are invalid", () => {
    expect(
      findNearestPlotPoint([], { x: 10, y: 10 }, null, [0, 10], [0, 10]),
    ).toBeNull();
  });
});

describe("Radar plot data association", () => {
  it("keeps each track point paired with its own source record", () => {
    const plots = buildSelectedPlots(
      [["timeVsElevation"]],
      [],
      [
        {
          trackId: "TRK-046",
          records: [
            {
              trackId: "TRK-046",
              recordNumber: 8,
              timestamp: "2026-08-24T10:30:50Z",
              elevation: 6.35,
            },
            {
              trackId: "TRK-046",
              recordNumber: 12,
              timestamp: "2026-08-24T10:30:54Z",
              elevation: 6.5,
            },
          ],
        },
        {
          trackId: "TRK-047",
          records: [
            {
              trackId: "TRK-047",
              recordNumber: 2,
              timestamp: "2026-08-24T10:30:52Z",
              elevation: 2.4,
            },
          ],
        },
      ],
      null,
      { enabled: false },
      { elevation: "deg" },
      "RADAR_ONLY",
    ).plots[0];

    expect(plots.chartData.map((row) => row.seriesName)).toEqual([
      "Radar TRK-046",
      "Radar TRK-047",
      "Radar TRK-046",
    ]);
    expect(
      plots.chartData.map((row) => {
        const point = row.details[row.seriesName];
        return [point.trackId, point.recordNumber, point.y];
      }),
    ).toEqual([
      ["TRK-046", 8, 6.35],
      ["TRK-047", 2, 2.4],
      ["TRK-046", 12, 6.5],
    ]);
    expect(plots.xAxisLabel).toBe("Elapsed Time (s)");
    expect(plots.yAxisLabel).toBe("Elevation (deg)");
  });

  it("uses the source range unit in radar-only graph labels", () => {
    const plot = buildSelectedPlots(
      [["timeVsRange"]],
      [],
      [
        {
          trackId: "TRK-046",
          records: [
            {
              trackId: "TRK-046",
              timestamp: "2026-08-24T10:30:50Z",
              range: 255.577,
            },
          ],
        },
      ],
      "nmi",
      { enabled: false },
      { range: "nmi" },
      "RADAR_ONLY",
    ).plots[0];

    expect(plot.yAxisLabel).toBe("Range (nmi)");
    expect(plot.points[0].y).toBe(255.577);
  });

  it("converts verified range values for plotting but retains source values", () => {
    const plot = buildSelectedPlots(
      [["timeVsRange"]],
      [],
      [
        {
          trackId: "TRK-046",
          records: [
            {
              trackId: "TRK-046",
              timestamp: "2026-08-24T10:30:50Z",
              range: 1500,
            },
          ],
        },
      ],
      "m",
      { enabled: false },
      { range: "m" },
      "RADAR_ONLY",
    ).plots[0];

    expect(plot.yAxisLabel).toBe("Range (km)");
    expect(plot.points[0].y).toBe(1.5);
    expect(plot.points[0].range).toBe(1500);
    expect(plot.points[0].units.range).toBe("m");
  });
});

describe("Radar chart axis domains", () => {
  it("pads actual negative, decimal and positive values", () => {
    const [min, max] = calculatePaddedDomain([-4.5, 0, 5.5]);
    expect(min).toBeLessThan(-4.5);
    expect(max).toBeGreaterThan(5.5);
  });

  it("creates a readable domain for constant and very small data", () => {
    expect(calculatePaddedDomain([0, 0])).toEqual([-1, 1]);
    const [min, max] = calculatePaddedDomain([1e-12, 1e-12]);
    expect(min).toBeLessThan(1e-12);
    expect(max).toBeGreaterThan(1e-12);
  });

  it("handles large, mixed-sign values and ignores invalid points", () => {
    const domain = calculatePaddedDomain([
      -1e308,
      1e308,
      NaN,
      Infinity,
      null,
    ]);
    expect(domain[0]).toBeLessThan(-1e308);
    expect(domain[1]).toBeGreaterThan(1e308);
    expect(calculatePaddedDomain([NaN, Infinity])).toBeUndefined();
  });
});

describe("GPS and Radar combined plotting", () => {
  it("plots selected GPS and Radar records together without timestamp matching", () => {
    const result = buildSelectedPlots(
      [["timeVsRange"]],
      [{ timestamp: "2026-08-24T10:00:00Z", rangeKm: 1 }],
      [
        { trackId: "A", records: [{ timestamp: "2026-08-24T11:00:00Z", range: 2, trackId: "A" }] },
        { trackId: "B", records: [{ timestamp: "2026-08-24T12:00:00Z", range: 3, trackId: "B" }] },
      ],
      "km",
      { enabled: false },
      { range: "km" },
      "GPS_RADAR_COMBINED",
    );
    expect(result.plots).toHaveLength(1);
    expect(result.plots[0].series).toEqual(["GPS", "Radar A", "Radar B"]);
    expect(result.plots[0].points.map((point) => point.x)).toEqual([0, 3600, 7200]);
    expect(result.plots[0].points.map((point) => point.y)).toEqual([1, 2, 3]);
  });

  const timestamps = ["2026-08-24T10:30:00Z", "2026-08-24T10:30:01Z"];
  const gpsRecords = timestamps.map((timestamp, index) => ({
    timestamp,
    latitude: 26.51 + index * 0.0001,
    longitude: 83.38 + index * 0.0001,
    altitude: 80 + index,
    rangeKm: 1.2 + index * 0.1,
    elapsedSeconds: index,
  }));
  const radarTracks = [
    {
      trackId: "TRK-046",
      records: timestamps.map((timestamp, index) => ({
        trackId: "TRK-046",
        timestamp,
        range: 1.2 + index * 0.1,
        azimuth: 54 + index,
        elevation: 6 + index * 0.1,
      })),
    },
  ];

  it("only generates selected combined overlay graphs", () => {
    const result = buildGpsRadarOverlay(
      gpsRecords,
      radarTracks,
      { latitude: 26.7606, longitude: 83.3732, altitude: 80 },
      "km",
      { enabled: false },
      { range: "km", azimuth: "deg", elevation: "deg" },
      {
        includeGeographic: false,
        includeRange: true,
        radarMetadata: { azimuthReference: "TRUE_NORTH_CLOCKWISE" },
      },
    );

    expect(result.plots.map((plot) => plot.id)).toEqual([
      "gpsRadarTimeRange",
    ]);
    expect(result.plots[0].points).toHaveLength(4);
  });

  it("builds combined plots with declared radar units by default", () => {
    const result = buildGpsRadarOverlay(
      gpsRecords,
      radarTracks,
      { latitude: 26.7606, longitude: 83.3732, altitude: 80 },
      "km",
      { enabled: false },
      { range: "km", azimuth: "deg", elevation: "deg" },
      {
        radarMetadata: {
          coordinateSystem: "WGS84",
          azimuthReference: "TRUE_NORTH_CLOCKWISE",
        },
      },
    );

    expect(result.plots.map((plot) => plot.id)).toEqual([
      "gpsRadarGeographic",
      "gpsRadarTimeRange",
    ]);
  });

  it("plots each actual GPS record and every selected Radar track without duplicating matches", () => {
    const baseTime = Date.parse("2026-08-24T10:30:00Z");
    const gps = Array.from({ length: 5 }, (_, index) => ({
      timestamp: new Date(baseTime + index * 1000).toISOString(),
      latitude: 26.5 + index * 0.0001,
      longitude: 83.3 + index * 0.0001,
    }));
    const radar = [
      {
        trackId: "A",
        records: [0, 4].map((index) => ({
          timestamp: new Date(baseTime + index * 1000).toISOString(),
          latitude: 26.6 + index * 0.0001,
          longitude: 83.4 + index * 0.0001,
        })),
      },
      {
        trackId: "B",
        records: [2].map((index) => ({
          timestamp: new Date(baseTime + index * 1000).toISOString(),
          latitude: 26.7,
          longitude: 83.5,
        })),
      },
    ];

    const result = buildGpsRadarOverlay(
      gps,
      radar,
      {},
      null,
      { enabled: false },
      {},
      {
        includeRange: false,
        radarMetadata: { coordinateSystem: "WGS84" },
      },
    );
    const graph = result.plots[0];

    expect(graph.points).toHaveLength(8);
    expect(graph.points.filter((point) => point.source === "GPS")).toHaveLength(5);
    expect(graph.points.filter((point) => point.source === "Radar")).toHaveLength(3);
    expect(graph.tracks).toEqual(["A", "B"]);
    expect(graph.series).toEqual(["GPS", "Radar A", "Radar B"]);
  });

  it("plots non-overlapping intervals and geographic points without valid timestamps", () => {
    const noOverlap = buildGpsRadarOverlay(
      [
        { timestamp: "2026-08-24T10:00:00Z", latitude: 26, longitude: 83, rangeKm: 1 },
        { timestamp: "invalid", latitude: 26.1, longitude: 83.1 },
      ],
      [{
        trackId: "A",
        records: [{
          timestamp: "2026-08-24T11:00:00Z",
          latitude: 27,
          longitude: 84,
          range: 2,
        }],
      }],
      {},
      "km",
      { enabled: false },
      { range: "km" },
      {
        radarMetadata: { coordinateSystem: "WGS84" },
      },
    );
    const geographic = noOverlap.plots.find((plot) => plot.id === "gpsRadarGeographic");
    const range = noOverlap.plots.find((plot) => plot.id === "gpsRadarTimeRange");
    expect(geographic.points).toHaveLength(3);
    expect(geographic.points.find((point) => point.timestamp === "invalid").utcTimestamp).toBeNull();
    expect(range.points.map((point) => point.source)).toEqual(["GPS", "Radar"]);
  });

  it("normalizes equivalent azimuth ranges and excludes undeclared or different references", () => {
    const gpsMetadata = {
      azimuthReference: "TRUE_NORTH_CLOCKWISE",
      azimuthRange: "0-360",
      coordinateSystem: "WGS84",
    };
    const matchingMetadata = {
      azimuthReference: "true north clockwise",
      azimuthRange: "-180 to +180",
      coordinateSystem: "EPSG:4326",
    };
    expect(
      areAzimuthReferencesCompatible(gpsMetadata, matchingMetadata),
    ).toBe(true);
    expect(
      areAzimuthReferencesCompatible(gpsMetadata, {
        azimuthReference: "MAGNETIC_NORTH_CLOCKWISE",
        azimuthRange: "0-360",
        coordinateSystem: "WGS84",
      }),
    ).toBe(false);

    const result = buildSelectedPlots(
      [["timeVsAzimuth"]],
      [{
        timestamp: "2026-08-24T10:00:00Z",
        azimuth: 350,
      }],
      [{
        trackId: "A",
        records: [{
          timestamp: "2026-08-24T10:00:00Z",
          azimuth: -10,
        }],
      }],
      null,
      { enabled: false },
      { azimuth: "deg" },
      "GPS_RADAR_COMBINED",
      { gpsMetadata, radarMetadata: matchingMetadata },
    );
    expect(result.plots[0].points.map((point) => point.y)).toEqual([350, 350]);
    expect(result.plots[0].points[1]).toMatchObject({
      azimuth: -10,
      normalizedAzimuth: 350,
    });

    const incompatible = buildSelectedPlots(
      [["timeVsAzimuth"]],
      [{ timestamp: "2026-08-24T10:00:00Z", azimuth: 350 }],
      [{
        trackId: "A",
        records: [{ timestamp: "2026-08-24T10:00:00Z", azimuth: 10 }],
      }],
      null,
      { enabled: false },
      { azimuth: "deg" },
      "GPS_RADAR_COMBINED",
      { gpsMetadata, radarMetadata: {} },
    );
    expect(incompatible.plots[0].points.map((point) => point.source)).toEqual([
      "GPS",
    ]);
    expect(incompatible.unavailable.join(" ")).toContain(
      "angular reference is not declared compatible",
    );
  });
});

describe("GPS trajectory plotting", () => {
  it("sorts GPS records by timestamp and allows unavailable altitude", () => {
    const plot = buildGpsTrajectoryPlot([
      {
        timestamp: "2026-08-24T10:30:01Z",
        latitude: 26.51,
        longitude: 83.38,
      },
      {
        timestamp: "2026-08-24T10:30:00Z",
        latitude: 26.5,
        longitude: 83.37,
        altitude: 80,
      },
    ]);

    expect(plot.chartData.map((point) => point.timestamp)).toEqual([
      "2026-08-24T10:30:00Z",
      "2026-08-24T10:30:01Z",
    ]);
    expect(plot.chartData[0]).toMatchObject({
      x: 83.37,
      GPS: 26.5,
      y: 26.5,
      altitude: 80,
    });
    expect(plot.chartData[1].altitude).toBeUndefined();
    expect(plot.statistics.minimumAltitude).toBe(80);
    expect(plot.statistics.maximumAltitude).toBe(80);
  });
});

describe("Plot brush X ranges", () => {
  const sortedPoints = [
    { x: 0, series: "Radar TRK-046" },
    { x: 1, series: "Radar TRK-047" },
    { x: 1, series: "Radar TRK-046" },
    { x: 4, series: "Radar TRK-047" },
  ];

  it("maps brush handles to shared actual X values, including duplicate Xs", () => {
    const range = getBrushXRange(sortedPoints, {
      startIndex: 1,
      endIndex: 2,
    });

    expect(range).toEqual({
      startIndex: 1,
      endIndex: 2,
      startX: 1,
      endX: 1,
    });
    expect(
      sortedPoints.filter((point) => isPointInXRange(point, range)),
    ).toEqual([sortedPoints[1], sortedPoints[2]]);
  });

  it("clamps brush handles to available data and rejects invalid ranges", () => {
    expect(
      getBrushXRange(sortedPoints, { startIndex: -4, endIndex: 50 }),
    ).toMatchObject({ startIndex: 0, endIndex: 3, startX: 0, endX: 4 });
    expect(getBrushXRange(sortedPoints, null)).toBeNull();
    expect(isPointInXRange({ x: NaN }, null)).toBe(false);
  });

  it("maps numeric X ranges to brush indices without assuming uniform spacing", () => {
    const data = [{ x: 0 }, { x: 1 }, { x: 10 }, { x: 30 }, { x: 60 }];
    expect(getBrushSelectionForXRange(data, { startX: 10, endX: 30 })).toEqual({
      startIndex: 2,
      endIndex: 3,
      startX: 10,
      endX: 30,
    });
    expect(
      getBrushSelectionForXRange(data, { startX: 20, endX: 25 }),
    ).toEqual({
      startIndex: 3,
      endIndex: 3,
      startX: 30,
      endX: 30,
    });
  });

  it("clamps numeric X ranges to available data and supports reversed bounds", () => {
    const data = [{ x: 0 }, { x: 1 }, { x: 10 }, { x: 30 }, { x: 60 }];
    expect(
      getBrushSelectionForXRange(data, { startX: 40, endX: -10 }),
    ).toEqual({
      startIndex: 0,
      endIndex: 3,
      startX: 0,
      endX: 40,
    });
  });
});
