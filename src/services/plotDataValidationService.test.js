import { describe, expect, it } from "vitest";
import { buildSelectedPlots } from "./analysisPlotService";
import { getDatasetByMode, getUnknownUnitWarnings, validateGraphRequirements, validateSelectedParameters } from "./plotDataValidationService";

const options = [
  ["timeVsAzimuth"],
  ["timeVsElevation"],
];
const radarTracks = [
  {
    trackId: "TRK-1",
    records: [
      {
        timestamp: "2026-12-08T12:00:00Z",
        azimuth: 42,
        elevation: 5,
      },
    ],
  },
];

describe("Radar plot angle units", () => {
  it("does not validate or generate removed plots while retaining Time vs RCS", () => {
    const removed = ["rangeVsRcs", "timeVsEast", "timeVsNorth", "timeVsUp", "pri", "timeVsPrf"];
    const tracks = [{ trackId: "A", records: [{
      timestamp: "2026-12-08T12:00:00Z", range: 1, rcs: 5, pri: 6, prf: 7,
    }] }];
    const dataset = getDatasetByMode("RADAR_ONLY", [], tracks);
    for (const id of removed)
      expect(validateGraphRequirements(id, dataset).supported).toBe(false);
    const options = [...removed, "timeVsRcs"].map((id) => [id]);
    expect(buildSelectedPlots(options, [], tracks, "km", { enabled: false }, { rcs: "dbsm" }, "RADAR_ONLY")
      .plots.map((plot) => plot.id)).toEqual(["timeVsRcs"]);
    expect(getUnknownUnitWarnings(removed.map((id) => [id]), {}, null, tracks, "RADAR_ONLY")).toEqual([]);
  });
  it("accepts relative GPS time for elapsed-time plots", () => {
    const dataset = getDatasetByMode("GPS_ONLY", [{
      timestamp: "10:30:00",
      timestampIsAbsolute: false,
      relativeMilliseconds: 0,
      altitude: 100,
    }], []);
    expect(validateSelectedParameters([["timeVsAltitude"]], dataset).supportedOptions).toEqual(["timeVsAltitude"]);
  });
  it("keeps a combined graph available when only one source has its parameter", () => {
    const dataset = getDatasetByMode(
      "GPS_RADAR_COMBINED",
      [{ timestamp: "2026-12-08T12:00:00Z", altitude: 100 }],
      radarTracks,
    );
    const result = validateSelectedParameters([["timeVsAltitude"]], dataset);
    expect(result.supportedOptions).toEqual(["timeVsAltitude"]);
    expect(result.missing).toContainEqual({ source: "radar", parameter: "Altitude" });
  });
  it("keeps unconfigured Radar values raw and reports missing units", () => {
    const warnings = getUnknownUnitWarnings(
      options,
      {},
      null,
      radarTracks,
      "RADAR_ONLY",
    );
    const plots = buildSelectedPlots(
      options,
      [],
      radarTracks,
      null,
      { enabled: false },
      {},
      "RADAR_ONLY",
    ).plots;

    expect(warnings).toEqual([
      "Radar Azimuth: unit not configured; raw values are retained without conversion.",
      "Radar Elevation: unit not configured; raw values are retained without conversion.",
    ]);
    expect(plots.map((plot) => plot.yAxisLabel)).toEqual([
      "Azimuth",
      "Elevation",
    ]);
    expect(plots.map((plot) => plot.points[0].y)).toEqual([42, 5]);
  });

  it("warns when unknown Radar angle units cannot be compared with GPS", () => {
    expect(
      getUnknownUnitWarnings(
        options,
        {},
        null,
        radarTracks,
        "GPS_RADAR_COMBINED",
      ),
    ).toEqual([
      "Radar Azimuth: unit not configured; raw values are retained without conversion.",
      "Radar Elevation: unit not configured; raw values are retained without conversion.",
    ]);
  });

  it("does not warn for declared degree units in combined plots", () => {
    expect(
      getUnknownUnitWarnings(
        options,
        { azimuth: "deg", elevation: "deg" },
        null,
        radarTracks,
        "GPS_RADAR_COMBINED",
      ),
    ).toEqual([]);
  });
});
