import { describe, expect, it } from "vitest";
import { calculateYAxisLayout } from "./chartAxisLayout";

describe("calculateYAxisLayout", () => {
  it("allocates more axis width for wider formatted tick values", () => {
    const shortLabels = calculateYAxisLayout([0, 10], String);
    const longLabels = calculateYAxisLayout(
      [-1234567.89, 2345678.91],
      (value) => Number(value).toLocaleString("en-US"),
    );

    expect(longLabels.width).toBeGreaterThan(shortLabels.width);
  });

  it("reserves space outside the tick band for a centered axis title", () => {
    const layout = calculateYAxisLayout([-1, 1], String);

    expect(layout.leftMargin).toBeGreaterThan(layout.labelOffset);
    expect(layout.width).toBeGreaterThanOrEqual(48);
  });
});
