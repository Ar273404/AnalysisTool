import { describe, expect, it } from "vitest";
import { buildSelectedPlots } from "./analysisPlotService";
import { getDatasetByMode, getUnknownUnitWarnings, validateSelectedParameters } from "./plotDataValidationService";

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
