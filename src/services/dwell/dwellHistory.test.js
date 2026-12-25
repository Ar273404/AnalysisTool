import { expect, it } from "vitest";
import { historyCsv, historyRow, playStatus, selectHistory } from "./dwellHistory";

it("keeps status codes distinct and safely exports filtered, sorted records", () => {
  expect([playStatus(0), playStatus(1), playStatus(2)]).toEqual(["Played", "Abort", "Unknown"]);
  const row = historyRow({
    dwell: { id: 16, name: "Search, \"A\"" },
    decoded: { uDwellPlayedStatus: 9, uPositionNo: 2 },
    timestamp: "2026-01-01T00:00:00Z",
  });
  expect(row.playStatus).toBe("Unknown");
  expect(row.dwellRequestId).toBe("");
  const selected = selectHistory([{ ...row, positionNo: 10 }, row], "search", "positionNo");
  expect(selected.map((item) => item.positionNo)).toEqual([2, 10]);
  expect(historyCsv([{ name: '="test",value' }], [{ key: "name", label: "Name" }]))
    .toBe('"Name"\r\n"\'=""test"",value"');
});
