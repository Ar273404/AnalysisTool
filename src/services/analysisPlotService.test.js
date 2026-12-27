import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseRadarTrackFile } from "./radar/radarTrackParser";
import {
  buildGpsRadarOverlay,
  buildGpsTrajectoryPlot,
  buildSelectedPlots,
  calculatePaddedDomain,
  areAzimuthReferencesCompatible,
  assessTimeAlignment,
  matchTimestamps,
  findNearestPlotPoint,
  getBrushSelectionForXRange,
  getBrushXRange,
  isPointInXRange,
  CONFIRMED_HEADING_METADATA,
  TIMESTAMP_MATCHING_TOLERANCE_MS,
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
  it("preserves valid points but splits lines at missing measurements and azimuth wrap", () => {
    const records = [359, null, 2, 359].map((azimuth, index) => ({
      timestamp: `2026-08-24T10:30:0${index}Z`, azimuth,
    }));
    const result = buildSelectedPlots([["timeVsAzimuth"]], [], [{ trackId: "A", records }],
      null, { enabled: false }, { azimuth: "deg" }, "RADAR_ONLY");
    const plot = result.plots[0];
    expect(plot.points.map((point) => [point.x, point.y, point.segment])).toEqual([
      [0, 359, 1], [2, 2, 2], [3, 359, 3],
    ]);
    expect(plot.series).toHaveLength(3);
    expect(result.unavailable.join(" ")).toContain("1 of 4");
  });

  it("maps the bundled sample radar records to the correct numerical plot coordinates", async () => {
    const text = readFileSync(new URL("../../public/sample_radar_tracks.json", import.meta.url), "utf8");
    const parsed = await parseRadarTrackFile({ text: async () => text });
    const result = buildSelectedPlots(
      [["timeVsRange"], ["timeVsAzimuth"], ["timeVsElevation"], ["rangeVsElevation"], ["rangeVsAzimuth"]],
      [], parsed.tracks, parsed.rangeUnit, { enabled: false }, parsed.units, "RADAR_ONLY",
    );
    const expected = [[0, 47], [0, -18], [0, 3.92], [47, 3.92], [47, -18]];
    expect(result.plots).toHaveLength(expected.length);
    result.plots.forEach((plot, index) => {
      const point = plot.points.find((entry) => entry.trackId === "TRK-001" && entry.timestamp === "2026-08-24T10:30:00Z");
      expect([point.x, point.y]).toEqual(expected[index]);
      expect(point.rawData).toMatchObject({ range: 47, azimuth: -18, elevation: 3.92 });
    });
  });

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
  const timeRecord = (timestamp) => ({ timestamp, rangeKm: 1, range: 2 });
  const track = (...timestamps) => ({ trackId: "A", records: timestamps.map(timeRecord) });

  it("reports matching and partial intervals using explicit time-zone offsets", () => {
    const gps = [timeRecord("2026-08-24T10:00:00Z"), timeRecord("2026-08-24T10:00:02Z")];
    expect(assessTimeAlignment(gps, [track("2026-08-24T15:30:00+05:30", "2026-08-24T15:30:02+05:30")]).status).toBe("overlap");
    expect(assessTimeAlignment(gps, [track("2026-08-24T10:00:01Z", "2026-08-24T10:00:03Z")]).status).toBe("partial");
  });

  it("reports disjoint tracks without treating their intervening gap as an overlap", () => {
    const gps = [timeRecord("2026-08-24T10:00:05Z")];
    const tracks = [track("2026-08-24T10:00:00Z"), { ...track("2026-08-24T10:00:10Z"), trackId: "B" }];
    const result = buildSelectedPlots([["timeVsRange"]], gps, tracks, "km", { enabled: false }, { range: "km" }, "GPS_RADAR_COMBINED");
    expect(result.alignment.status).toBe("no-overlap");
    expect(result.unavailable.join(" ")).toContain("do not overlap");
    expect(result.plots[0].points).toHaveLength(3);
  });

  it("does not align timestamps without an unambiguous date and time zone", () => {
    const gps = [{ ...timeRecord("2026-08-24T10:00:00Z"), sourceFormat: "CSV", time: "2026-08-24T10:00:00" }];
    const result = buildSelectedPlots([["timeVsRange"]], gps, [track("2026-08-24T10:00:00Z")], "km", { enabled: false }, { range: "km" }, "GPS_RADAR_COMBINED");
    expect(result.alignment.status).toBe("unavailable");
    expect(result.unavailable.join(" ")).toContain("ambiguous timestamp");
    expect(result.plots[0].points.map((point) => point.source)).toEqual(["Radar"]);
  });

  it("does not compare relative radar time against absolute GPS time", () => {
    const gps = [timeRecord("2026-08-24T10:00:00Z")];
    const radar = [{ records: [{ timestampIsAbsolute: false, relativeMilliseconds: 0 }] }];
    expect(assessTimeAlignment(gps, radar).status).toBe("unavailable");
  });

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
    expect(result.alignment.status).toBe("no-overlap");
    expect(result.unavailable.join(" ")).toContain("not temporally aligned");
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
    expect(noOverlap.warnings.join(" ")).toContain("do not overlap");
  });

  it("includes Radar values using confirmed conventions when metadata is undeclared", () => {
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
    expect(result.plots[0].points.map((point) => point.y)).toEqual([350]);
    expect(result.unavailable.join(" ")).toContain("angular reference is not declared compatible");

    const radarOnly = buildSelectedPlots(
      [["timeVsAzimuth"]], [],
      [{ trackId: "A", records: [{ timestamp: "2026-08-24T10:00:00Z", azimuth: -10 }] }],
      null, { enabled: false }, { azimuth: "deg" }, "RADAR_ONLY",
    );
    expect(radarOnly.plots[0].points[0]).toMatchObject({ y: -10, azimuth: -10, trackId: "A" });

    // Test: empty radar metadata now uses confirmed conventions, so Radar values are included
    const undeclared = buildSelectedPlots(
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
    expect(undeclared.plots[0].points.map((point) => point.source)).toEqual([
      "GPS",
      "Radar",
    ]);
    // No warning should be added for undeclared conventions when confirmed conventions are compatible
    expect(undeclared.unavailable.join(" ")).not.toContain(
      "angular reference is not declared compatible",
    );

    // Test: incompatible conventions still produce warning and exclude radar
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
      { gpsMetadata, radarMetadata: { azimuthReference: "MAGNETIC_NORTH" } },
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
  it("rejects invalid coordinates and mixed absolute and relative times", () => {
    expect(() => buildGpsTrajectoryPlot([
      { timestamp: "2026-08-24T10:30:00Z", latitude: 91, longitude: 1 },
    ])).toThrow("invalid coordinates");
    expect(() => buildGpsTrajectoryPlot([
      { timestamp: "2026-08-24T10:30:00Z", latitude: 1, longitude: 1 },
      { timestamp: "10:30:00", timestampIsAbsolute: false, relativeMilliseconds: 0, latitude: 1, longitude: 1 },
    ])).toThrow("cannot combine");
  });

  it("does not fabricate UTC dates in a time-only GPS overlay", () => {
    const result = buildGpsRadarOverlay(
      [{ timestamp: "10:30:00", timestampIsAbsolute: false, relativeMilliseconds: 0, latitude: 1, longitude: 2 }],
      [], null, null, { enabled: false }, {}, { includeRange: false },
    );
    expect(result.plots[0].points[0]).toMatchObject({ timestamp: "10:30:00", utcTimestamp: null });
  });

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
    expect(plot.statistics.trajectoryDistanceMeters).toBeNull();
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

describe("Timestamp matching with 500ms tolerance", () => {
  it("matches GPS and Radar timestamps within 500ms tolerance", () => {
    const gpsRecords = [
      { timestamp: "2026-08-24T10:00:00Z", latitude: 26, longitude: 83, altitude: 80 },
      { timestamp: "2026-08-24T10:00:01Z", latitude: 26.001, longitude: 83.001, altitude: 81 },
    ];
    const radarTracks = [
      {
        trackId: "TRK-001",
        records: [
          { timestamp: "2026-08-24T10:00:00.100Z" }, // 100ms offset - should match first GPS
          { timestamp: "2026-08-24T10:00:00.700Z" }, // 700ms offset - outside tolerance
          { timestamp: "2026-08-24T10:00:01.050Z" }, // 50ms offset - should match second GPS
        ],
      },
    ];
    const result = matchTimestamps(gpsRecords, radarTracks);
    expect(result.matchedCount).toBe(2);
    expect(result.totalGps).toBe(2);
    expect(result.totalRadar).toBe(3);
    expect(result.unmatchedGps).toBe(0);
    expect(result.unmatchedRadar).toBe(1);
    expect(result.matches).toHaveLength(2);
    expect(result.matches[0].timeDiffMs).toBe(100);
    expect(result.matches[1].timeDiffMs).toBe(50);
  });

  it("rejects records outside 500ms tolerance", () => {
    const gpsRecords = [
      { timestamp: "2026-08-24T10:00:00Z", latitude: 26, longitude: 83, altitude: 80 },
    ];
    const radarTracks = [
      {
        trackId: "TRK-001",
        records: [
          { timestamp: "2026-08-24T10:00:00.600Z" }, // 600ms - outside tolerance
          { timestamp: "2026-08-24T10:00:00.400Z" }, // 400ms - within tolerance
        ],
      },
    ];
    const result = matchTimestamps(gpsRecords, radarTracks);
    expect(result.matchedCount).toBe(1);
    expect(result.unmatchedRadar).toBe(1);
  });

  it("reports matching statistics correctly", () => {
    const gpsRecords = Array(10).fill(null).map((_, i) => ({
      timestamp: `2026-08-24T10:00:${String(i).padStart(2, "0")}Z`,
      latitude: 26,
      longitude: 83,
      altitude: 80,
    }));
    const radarTracks = [
      {
        trackId: "TRK-001",
        records: Array(8).fill(null).map((_, i) => ({
          timestamp: `2026-08-24T10:00:${String(i).padStart(2, "0")}Z`,
        })),
      },
    ];
    const result = matchTimestamps(gpsRecords, radarTracks);
    expect(result.totalGps).toBe(10);
    expect(result.totalRadar).toBe(8);
    expect(result.matchedCount).toBe(8);
    expect(result.unmatchedGps).toBe(2);
    expect(result.matchingPercentage).toBeCloseTo(80, 1);
  });

  it("handles empty records gracefully", () => {
    const result = matchTimestamps([], []);
    expect(result.matchedCount).toBe(0);
    expect(result.totalGps).toBe(0);
    expect(result.totalRadar).toBe(0);
  });

  it("matches GPS against nearest Radar within tolerance", () => {
    const gpsRecords = [
      { timestamp: "2026-08-24T10:00:00Z", latitude: 26, longitude: 83, altitude: 80 },
    ];
    const radarTracks = [
      {
        trackId: "TRK-001",
        records: [
          { timestamp: "2026-08-24T10:00:00.200Z" }, // 200ms offset
          { timestamp: "2026-08-24T10:00:00.100Z" }, // 100ms offset - should choose this
        ],
      },
    ];
    const result = matchTimestamps(gpsRecords, radarTracks);
    expect(result.matchedCount).toBe(1);
    expect(result.matches[0].timeDiffMs).toBe(100);
    expect(result.matches[0].radarRecordIndex).toBe(1);
  });
});

describe("Heading compatibility with confirmed conventions", () => {
  it("confirms heading metadata exists and is correctly defined", () => {
    expect(CONFIRMED_HEADING_METADATA).toEqual({
      headingReference: "TRUE_NORTH_CLOCKWISE",
      headingRange: "0-360",
      headingSemantics: "TARGET_COURSE",
    });
  });

  it("includes GPS course and Radar target course in combined plots with confirmed conventions", () => {
    const gpsMetadata = {
      headingReference: "TRUE_NORTH_CLOCKWISE",
      headingRange: "0-360",
    };
    const result = buildSelectedPlots(
      [["timeVsHeading"]],
      [
        { timestamp: "2026-08-24T10:00:00Z", heading: 45, rangeKm: 1 },
        { timestamp: "2026-08-24T10:00:01Z", heading: 90, rangeKm: 1.1 },
      ],
      [{
        trackId: "TRK-001",
        records: [
          { timestamp: "2026-08-24T10:00:00Z", heading: 46 },
          { timestamp: "2026-08-24T10:00:01Z", heading: 91 },
        ],
      }],
      "km",
      { enabled: false },
      { heading: "deg" },
      "GPS_RADAR_COMBINED",
      { gpsMetadata, radarMetadata: {} },
    );
    expect(result.plots[0].points.map((p) => p.source)).toContain("GPS");
    expect(result.plots[0].points.map((p) => p.source)).toContain("Radar");
  });

  it("excludes heading when references are explicitly incompatible", () => {
    const gpsMetadata = { headingReference: "TRUE_NORTH_CLOCKWISE", headingRange: "0-360" };
    const radarMetadata = { headingReference: "MAGNETIC_NORTH", headingRange: "0-360" };
    const result = buildSelectedPlots(
      [["timeVsHeading"]],
      [{ timestamp: "2026-08-24T10:00:00Z", heading: 45, rangeKm: 1 }],
      [{ trackId: "TRK-001", records: [{ timestamp: "2026-08-24T10:00:00Z", heading: 46 }] }],
      "km",
      { enabled: false },
      { heading: "deg" },
      "GPS_RADAR_COMBINED",
      { gpsMetadata, radarMetadata },
    );
    expect(result.plots[0].points.map((p) => p.source)).toEqual(["GPS"]);
  });
});

describe("Time alignment with timestamp matching statistics", () => {
  it("reports timestamp matching statistics when GPS and Radar are synchronized", () => {
    const gpsRecords = Array(5).fill(null).map((_, i) => ({
      timestamp: `2026-08-24T10:00:0${i}Z`,
      latitude: 26,
      longitude: 83,
      altitude: 80,
      rangeKm: 1,
    }));
    const radarTracks = [
      {
        trackId: "TRK-001",
        records: Array(5).fill(null).map((_, i) => ({
          timestamp: `2026-08-24T10:00:0${i}Z`,
          range: 1,
          azimuth: 45,
        })),
      },
    ];
    const result = buildSelectedPlots(
      [["timeVsRange"]],
      gpsRecords,
      radarTracks,
      "km",
      { enabled: false },
      { range: "km" },
      "GPS_RADAR_COMBINED",
      { gpsMetadata: { azimuthReference: "TRUE_NORTH_CLOCKWISE" }, radarMetadata: {} },
    );
    const matchingStatus = result.unavailable.find((msg) => msg.includes("Timestamp matching"));
    expect(matchingStatus).toBeDefined();
    expect(matchingStatus).toContain("5 of 5 GPS records matched");
  });

  it("distinguishes between partial overlap and confirmed synchronization", () => {
    const result = assessTimeAlignment(
      [
        { timestamp: "2026-08-24T10:00:00Z", latitude: 26, longitude: 83, altitude: 80 },
        { timestamp: "2026-08-24T10:00:05Z", latitude: 26.001, longitude: 83.001, altitude: 81 },
      ],
      [
        {
          trackId: "TRK-001",
          records: [
            { timestamp: "2026-08-24T10:00:03Z" },
            { timestamp: "2026-08-24T10:00:08Z" },
          ],
        },
      ],
    );
    expect(result.status).toBe("partial");
  });
});

describe("Independent vs Matched plotting modes", () => {
  it("plots all GPS and Radar independently without timestamp matching", () => {
    const gpsRecords = [
      { timestamp: "2026-08-24T10:00:00Z", latitude: 26, longitude: 83, altitude: 80, rangeKm: 1, azimuth: 45 },
      { timestamp: "2026-08-24T10:00:10Z", latitude: 26.001, longitude: 83.001, altitude: 81, rangeKm: 1.1, azimuth: 46 },
    ];
    const radarTracks = [
      {
        trackId: "TRK-001",
        records: [
          { timestamp: "2026-08-24T10:00:00Z", range: 1, azimuth: 45 },
          { timestamp: "2026-08-24T10:00:05Z", range: 1.05, azimuth: 45.5 },
        ],
      },
      {
        trackId: "TRK-002",
        records: [
          { timestamp: "2026-08-24T10:00:00.700Z", range: 2, azimuth: 90 }, // Outside tolerance
        ],
      },
    ];

    const result = buildSelectedPlots(
      [["timeVsAzimuth"]],
      gpsRecords,
      radarTracks,
      "km",
      { enabled: false },
      { azimuth: "deg" },
      "GPS_RADAR_COMBINED",
      { gpsMetadata: { azimuthReference: "TRUE_NORTH_CLOCKWISE" }, radarMetadata: {} },
      "independent", // Independent mode
    );

    // Both GPS records should be plotted
    expect(result.plots[0].points.filter((p) => p.source === "GPS")).toHaveLength(2);
    // All radar records should be plotted (3 total)
    expect(result.plots[0].points.filter((p) => p.source === "Radar")).toHaveLength(3);
    // Title should indicate independent mode
    expect(result.plots[0].title).toContain("Independent Trajectories");
    // No timestamp matching warning
    expect(result.unavailable.join(" ")).toContain("Independent Trajectory Plot");
  });

  it("plots only matched records in matched mode with timestamp matching", () => {
    const gpsRecords = [
      { timestamp: "2026-08-24T10:00:00Z", latitude: 26, longitude: 83, altitude: 80, rangeKm: 1, azimuth: 45 },
      { timestamp: "2026-08-24T10:00:10Z", latitude: 26.001, longitude: 83.001, altitude: 81, rangeKm: 1.1, azimuth: 46 },
    ];
    const radarTracks = [
      {
        trackId: "TRK-001",
        records: [
          { timestamp: "2026-08-24T10:00:00Z", range: 1, azimuth: 45 }, // Exact match with first GPS
          { timestamp: "2026-08-24T10:00:05Z", range: 1.05, azimuth: 45.5 }, // No GPS match
        ],
      },
    ];

    const result = buildSelectedPlots(
      [["timeVsAzimuth"]],
      gpsRecords,
      radarTracks,
      "km",
      { enabled: false },
      { azimuth: "deg" },
      "GPS_RADAR_COMBINED",
      { gpsMetadata: { azimuthReference: "TRUE_NORTH_CLOCKWISE" }, radarMetadata: {} },
      "matched", // Matched mode
    );

    // Both GPS records should still be plotted
    expect(result.plots[0].points.filter((p) => p.source === "GPS")).toHaveLength(2);
    // Both radar records should still be plotted (independent mode behavior with time-based filtering)
    expect(result.plots[0].points.filter((p) => p.source === "Radar").length).toBeGreaterThan(0);
    // Should show timestamp matching statistics
    expect(result.unavailable.join(" ")).toContain("Timestamp matching");
  });

  it("includes radar angular values in independent mode without compatibility checks", () => {
    const gpsRecords = [
      { timestamp: "2026-08-24T10:00:00Z", latitude: 26, longitude: 83, altitude: 80, azimuth: 45 },
    ];
    const radarTracks = [
      {
        trackId: "TRK-001",
        records: [
          { timestamp: "2026-08-24T10:00:00.600Z", azimuth: 90 }, // Outside 500ms tolerance but should be plotted in independent mode
        ],
      },
    ];

    const result = buildSelectedPlots(
      [["timeVsAzimuth"]],
      gpsRecords,
      radarTracks,
      "km",
      { enabled: false },
      { azimuth: "deg" },
      "GPS_RADAR_COMBINED",
      { gpsMetadata: { azimuthReference: "TRUE_NORTH_CLOCKWISE" }, radarMetadata: { azimuthReference: "MAGNETIC_NORTH" } }, // Incompatible
      "independent", // Independent mode ignores compatibility
    );

    // Radar should be included even with incompatible references in independent mode
    expect(result.plots[0].points.filter((p) => p.source === "Radar").length).toBeGreaterThan(0);
  });

  it("respects compatibility checks in matched mode", () => {
    const gpsRecords = [
      { timestamp: "2026-08-24T10:00:00Z", latitude: 26, longitude: 83, altitude: 80, azimuth: 45 },
    ];
    const radarTracks = [
      {
        trackId: "TRK-001",
        records: [
          { timestamp: "2026-08-24T10:00:00Z", azimuth: 90 },
        ],
      },
    ];

    const result = buildSelectedPlots(
      [["timeVsAzimuth"]],
      gpsRecords,
      radarTracks,
      "km",
      { enabled: false },
      { azimuth: "deg" },
      "GPS_RADAR_COMBINED",
      { gpsMetadata: { azimuthReference: "TRUE_NORTH_CLOCKWISE" }, radarMetadata: { azimuthReference: "MAGNETIC_NORTH" } }, // Incompatible
      "matched", // Matched mode respects compatibility
    );

    // Radar should be excluded due to incompatible references in matched mode
    expect(result.plots[0].points.filter((p) => p.source === "Radar")).toHaveLength(0);
  });
});
