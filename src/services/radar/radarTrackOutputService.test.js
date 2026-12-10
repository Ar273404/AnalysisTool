import { describe, expect, it } from "vitest";
import { radarTracksToCsv } from "./radarTrackOutputService";

describe("Radar track export formatting", () => {
  it("exports every selected track record with original values and units", () => {
    const tracks = [
      {
        trackId: "TRK-046",
        records: [
          {
            recordNumber: 8,
            timestamp: "2026-08-24T10:30:50Z",
            range: 1500,
            azimuth: 4.2,
            elevation: 6.35,
            height: 2731.297,
            snr: 11.779,
            speed: 236.652,
            heading: 351.495,
            rcs: -7.465,
            pri: 1266.976,
            classConfidence: 0.98,
            rawData: {
              "Track ID": "TRK-046",
              "Range (m)": 1500,
              "Target Class": "aircraft",
            },
          },
          {
            recordNumber: 12,
            timestamp: "2026-08-24T10:30:54Z",
            range: 1520,
            rawData: { "Range (m)": 1520, "Target Class": "unknown" },
          },
        ],
      },
      {
        trackId: "TRK-047",
        records: [
          {
            recordNumber: 2,
            timestamp: "2026-08-24T10:30:52Z",
            range: 900,
            rawData: { "Range (m)": 900, "Target Class": "drone" },
          },
        ],
      },
    ];
    const original = JSON.stringify(tracks);

    const csv = radarTracksToCsv(tracks, {
      range: "m",
      azimuth: "deg",
      elevation: "deg",
      height: "m",
      snr: "dB",
      speed: "m/s",
      heading: "deg",
      rcs: "dBsm",
      pri: "us",
    });

    expect(csv).toContain('"Track ID","Record Number","Timestamp"');
    expect(csv).toContain('"Range (m)"');
    expect(csv).toContain('"Target Class"');
    expect(csv).toContain('"classConfidence"');
    expect(csv).toContain('"TRK-046","8","2026-08-24T10:30:50Z","1500"');
    expect(csv).toContain('"0.98"');
    expect(csv).toContain('"TRK-046","12","2026-08-24T10:30:54Z","1520"');
    expect(csv).toContain('"TRK-047","2","2026-08-24T10:30:52Z","900"');
    expect(csv).toContain('"SNR (dB)"');
    expect(csv).toContain('"Speed (m/s)"');
    expect(JSON.stringify(tracks)).toBe(original);
  });

  it("rejects an empty selection rather than creating an empty export", () => {
    expect(() => radarTracksToCsv([])).toThrow(
      "Select at least one Radar track to export.",
    );
  });
});
