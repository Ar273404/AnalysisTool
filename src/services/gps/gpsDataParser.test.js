import { describe, expect, it } from "vitest";
import { parseGpsContent } from "./gpsDataParser";
import { buildSelectedPlots } from "../analysisPlotService";

describe("GPS timestamp absolute-time tracking", () => {
  it("keeps time-only records out of absolute-time synchronization", () => {
    const parsed = parseGpsContent(
      "records.csv",
      [
        "Timestamp,Latitude,Longitude,Altitude",
        "10:30:00.250,26.5,83.3,80",
      ].join("\n"),
    );

    expect(parsed.records[0].timestamp).toBe("1970-01-01T10:30:00.250Z");
    expect(parsed.records[0].timestampIsAbsolute).toBe(false);
  });

  it("preserves absolute timestamps after UTC normalization", () => {
    const parsed = parseGpsContent(
      "records.csv",
      [
        "Timestamp,Latitude,Longitude,Altitude",
        "2026-08-24T16:00:00.250+05:30,26.5,83.3,80",
      ].join("\n"),
    );

    expect(parsed.records[0]).toMatchObject({
      timestamp: "2026-08-24T10:30:00.250Z",
      timestampIsAbsolute: true,
    });
  });

  it("keeps relative GPS-only plotting available for time-only source records", () => {
    const parsed = parseGpsContent(
      "records.csv",
      [
        "Timestamp,Latitude,Longitude,Altitude",
        "10:30:00.250,26.5,83.3,80",
      ].join("\n"),
    );
    const plot = buildSelectedPlots(
      [["timeVsAltitude"]],
      parsed.records.map((record) => ({
        ...record,
        altitude: 80,
        elapsedSeconds: 0,
      })),
      [],
      null,
      { enabled: false },
      {},
      "GPS_ONLY",
    ).plots[0];

    expect(plot.points).toHaveLength(1);
    expect(plot.points[0].y).toBe(80);
  });
});
