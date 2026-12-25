import { describe, expect, it } from "vitest";
import { parseRadarTrackFile } from "./radarTrackParser";
import { getUnknownUnitWarnings } from "../plotDataValidationService";

const fileWithText = (text) => ({ text: async () => text });

describe("Radar track parser unit metadata", () => {
  it("reports missing IDs and retains case-distinct tracks", async () => {
    const parsed = await parseRadarTrackFile(fileWithText(JSON.stringify([
      { trackId: "A", range: 1 },
      { trackId: "a", range: 2 },
      { range: 3 },
      null,
    ])));
    expect(parsed.tracks.map((track) => track.trackId)).toEqual(["A", "a"]);
    expect(parsed.missingTrackIdCount).toBe(1);
    expect(parsed.invalidRecordCount).toBe(1);
  });

  it("reports malformed JSON rather than treating it as CSV", async () => {
    await expect(parseRadarTrackFile(fileWithText('{"records":['))).rejects.toThrow("Radar JSON could not be parsed");
  });

  it("retains raw records and record numbers with declared JSON units", async () => {
    const parsed = await parseRadarTrackFile(
      fileWithText(
        JSON.stringify({
          metadata: {
            coordinateSystem: "WGS84",
            azimuthReference: "TRUE_NORTH_CLOCKWISE",
            azimuthRange: "0-360",
            units: {
              range: "m",
              azimuth: "deg",
              rcs: "dBsm",
              prf: "kHz",
            },
          },
          tracks: [
            {
              trackId: "TRK-046",
              records: [
                {
                  "Record Number": 23,
                  timestamp: "2026-08-24T10:30:50Z",
                  range: 255.577,
                  azimuth: 54.638,
                  rcs: -7.465,
                  prf: 2,
                },
              ],
            },
          ],
        }),
      ),
    );

    expect(parsed.units).toEqual({
      range: "m",
      azimuth: "deg",
      rcs: "dbsm",
      prf: "khz",
    });
    expect(parsed.metadata).toEqual({
      coordinateSystem: "WGS84",
      azimuthReference: "TRUE_NORTH_CLOCKWISE",
      azimuthRange: "0-360",
    });
    expect(parsed.tracks[0].records[0]).toMatchObject({
      recordNumber: 23,
      range: 255.577,
      prf: 2,
      rawData: {
        "Record Number": 23,
        range: 255.577,
      },
    });
  });

  it("reads units from unit-bearing CSV headers", async () => {
    const parsed = await parseRadarTrackFile(
      fileWithText(
        "Track ID,Record Number,Range (km),Azimuth (deg),PRI (µs)\nTRK-047,5,12.5,4.2,1200",
      ),
    );

    expect(parsed.units).toEqual({
      range: "km",
      azimuth: "deg",
      pri: "us",
    });
    expect(parsed.tracks[0].records[0]).toMatchObject({
      trackId: "TRK-047",
      recordNumber: "5",
      range: 12.5,
      azimuth: 4.2,
      pri: 1200,
    });
  });

  it("detects CSV units per upload and keeps them available for multiple tracks", async () => {
    const csv = [
      "Timestamp,Time,Track_ID,Range_km,Azimuth_deg,Elevation_deg,Height_m,SNR_dB,RCS_dBsm,Speed_mps,Heading_deg,PRI_us",
      "2026-08-24T10:30:50Z,10:30:50,TRK-046,1.234567890123,54.638,6.35,2731.297,11.779,-7.465,236.652,351.495,1266.976",
      "2026-08-24T10:30:51Z,10:30:51,TRK-047,2.345678901234,55.638,7.35,2732.297,12.779,-6.465,237.652,352.495,1267.976",
    ].join("\n");
    const parsed = await parseRadarTrackFile(fileWithText(csv));

    expect(parsed.units).toEqual({
      range: "km",
      azimuth: "deg",
      elevation: "deg",
      height: "m",
      snr: "db",
      rcs: "dbsm",
      speed: "m/s",
      heading: "deg",
      pri: "us",
    });
    expect(parsed.tracks.map((track) => track.trackId)).toEqual([
      "TRK-046",
      "TRK-047",
    ]);
    expect(parsed.tracks[0].records[0]).toMatchObject({
      range: 1.234567890123,
      timestamp: "2026-08-24T10:30:50Z",
      time: "10:30:50",
      rawData: { Range_km: "1.234567890123" },
    });
    expect(
      getUnknownUnitWarnings(
        [
          ["timeVsRange"],
          ["timeVsAzimuth"],
          ["timeVsElevation"],
          ["timeVsHeight"],
          ["timeVsSnr"],
          ["timeVsRcs"],
          ["timeVsSpeed"],
          ["timeVsHeading"],
        ],
        parsed.units,
        parsed.rangeUnit,
        parsed.tracks,
        "RADAR_ONLY",
      ),
    ).toEqual([]);

    const nextUpload = await parseRadarTrackFile(
      fileWithText("Track_ID,Range\nTRK-048,12.5"),
    );
    expect(nextUpload.units).toEqual({});
    expect(nextUpload.rangeUnit).toBeNull();
  });
});
