import { describe, expect, it } from "vitest";
import { getElapsedSeconds, getGpsTimestampMilliseconds, parseGpsContent } from "./gpsDataParser";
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

    expect(parsed.records[0].timestamp).toBe("10:30:00.250");
    expect(parsed.records[0].timestampIsAbsolute).toBe(false);
    expect(parsed.records[0].relativeMilliseconds).toBe(37800250);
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
    expect(plot.points[0].utcTimestamp).toBeNull();
    expect(plot.points[0].timestamp).toBe("10:30:00.250");
  });

  it("handles midnight rollover without fabricating calendar dates", () => {
    const parsed = parseGpsContent("records.csv", [
      "Timestamp,Latitude,Longitude,Altitude",
      "23:59:59,26.5,83.3,80",
      "00:00:01,26.6,83.4,81",
    ].join("\n"));
    expect(parsed.records.map((record) => record.timestamp)).toEqual(["23:59:59", "00:00:01"]);
    expect(getElapsedSeconds(parsed.records[1], getGpsTimestampMilliseconds(parsed.records[0]))).toBe(2);
  });

  it("does not align undated GPS time with dated radar records", () => {
    const gps = parseGpsContent("records.csv", [
      "Timestamp,Latitude,Longitude,Altitude",
      "10:30:00,26.5,83.3,80",
    ].join("\n")).records.map((record) => ({ ...record, rangeKm: 1 }));
    const result = buildSelectedPlots(
      [["timeVsRange"]], gps,
      [{ trackId: "A", records: [{ timestamp: "2026-08-24T10:30:00Z", range: 2 }] }],
      "km", { enabled: false }, { range: "km" }, "GPS_RADAR_COMBINED",
    );
    expect(result.plots[0].points.map((point) => [point.source, point.x, point.y])).toEqual([["Radar", 0, 2]]);
    expect(result.unavailable.join(" ")).toContain("cannot be aligned");
  });

  it("retains duplicate source records while reporting their count", () => {
    const parsed = parseGpsContent("records.csv", [
      "Timestamp,Latitude,Longitude,Altitude",
      "2026-08-24T10:30:00Z,26.5,83.3,80",
      "2026-08-24T10:30:00Z,26.5,83.3,80",
    ].join("\n"));
    expect(parsed.records).toHaveLength(2);
    expect(parsed.duplicateCount).toBe(1);
  });
});
