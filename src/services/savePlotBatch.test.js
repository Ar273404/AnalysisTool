import { expect, it, vi } from "vitest";
import { savePlotBatch } from "./savePlotBatch";

it("continues after an individual capture failure and reports each result", async () => {
  const plots = [{ id: "one" }, { id: "two" }, { id: "three" }];
  const save = vi.fn(async (plot) => {
    if (plot.id === "two") throw new Error("chart is hidden");
  });
  const result = await savePlotBatch(plots, save);
  expect(save.mock.calls.map(([plot]) => plot.id)).toEqual(["one", "two", "three"]);
  expect(result.saved.map((plot) => plot.id)).toEqual(["one", "three"]);
  expect(result.failed).toEqual([{ plot: plots[1], error: "chart is hidden" }]);
});
