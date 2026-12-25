import { describe, expect, it } from "vitest";
import { preparePlotGenerationData } from "./plotGenerationData";
import { plotSeriesColor } from "./plotStyles";

describe("Plot Generation source association", () => {
  it("keeps tracks and paired measurements separate and splits missing values", () => {
    const rows = [
      { "Track ID": "A", t: 0, azimuth: 359 },
      { "Track ID": "B", t: 1, azimuth: 25 },
      { "Track ID": "A", t: 2, azimuth: 1 },
      { "Track ID": "A", t: 3, azimuth: null },
      { "Track ID": "A", t: 4, azimuth: 3 },
    ];
    const result = preparePlotGenerationData(rows, "t", "azimuth", "number", "radar");
    expect(result.excluded).toBe(1);
    expect(result.data.map((point) => [point.trackId, point.x, point.y, point.sourceRow])).toEqual([
      ["A", 0, 359, rows[0]], ["B", 1, 25, rows[1]],
      ["A", 2, 1, rows[2]], ["A", 4, 3, rows[4]],
    ]);
    expect(new Set(result.data.filter((point) => point.trackId === "A").map((point) => point.seriesKey)).size).toBe(3);
    expect(result.groups[result.data[1].seriesKey]).toBe("Radar B");
    expect(plotSeriesColor("Radar A")).toBe(plotSeriesColor(result.data[0].series));
    expect(plotSeriesColor("GPS")).not.toBe(plotSeriesColor("Radar A"));
  });

  it("breaks existing tracks after a row with an unknown track ID", () => {
    const result = preparePlotGenerationData([
      { "Track ID": "A", t: 0, value: 1 },
      { "Track ID": "B", t: 0, value: 2 },
      { "Track ID": "", t: 1, value: 3 },
      { "Track ID": "A", t: 2, value: 4 },
      { "Track ID": "B", t: 2, value: 5 },
    ], "t", "value", "number", "radar");
    expect(result.excluded).toBe(1);
    expect(result.data[0].seriesKey).not.toBe(result.data[2].seriesKey);
    expect(result.data[1].seriesKey).not.toBe(result.data[3].seriesKey);
  });

  it("does not reconnect out-of-order time records across invalid measurements", () => {
    const result = preparePlotGenerationData([
      { "Track ID": "A", "Time (sec)": 3, value: 3 },
      { "Track ID": "A", "Time (sec)": 2, value: null },
      { "Track ID": "A", "Time (sec)": 1, value: 1 },
      { "Track ID": "A", "Time (sec)": 4, value: 4 },
    ], "Time (sec)", "value", "number", "radar");
    expect(result.data.map((point) => point.x)).toEqual([1, 3, 4]);
    expect(new Set(result.data.map((point) => point.seriesKey)).size).toBe(3);
    expect(result.outOfOrderSeries).toEqual(["Radar A"]);
  });
});
