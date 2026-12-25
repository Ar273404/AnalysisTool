import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ChartHoverIndicators, { getChartHoverGeometry } from "./ChartHoverIndicators";

describe("chart hover indicators", () => {
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left });
  const container = {
    clientLeft: 1,
    clientTop: 1,
    getBoundingClientRect: () => rect(10, 20, 410, 320),
    querySelector: (selector) => ({
      getBoundingClientRect: () => selector.includes("xAxis")
        ? rect(60, 270, 390, 270)
        : rect(60, 40, 60, 270),
    }),
  };
  const marker = { getBoundingClientRect: () => rect(198, 98, 202, 102) };

  it("aligns short axis ticks and marker with the point", () => {
    const geometry = getChartHoverGeometry(container, marker);
    expect(geometry.coordinate).toEqual({ x: 189, y: 79 });
    expect(geometry.axes).toEqual({ x: 49, y: 249 });
    const markup = renderToStaticMarkup(createElement(ChartHoverIndicators, { ...geometry, color: "#123456" }));
    expect(markup).toContain('data-hover-axis="x"');
    expect(markup).toContain("left:188px;top:249px;width:2px;height:14px;background-color:#123456");
    expect(markup).toContain("left:35px;top:78px;width:14px;height:2px;background-color:#123456");
    expect(markup).toContain('data-hover-marker="true"');
    expect(markup).toContain('data-plot-export-exclude="true"');
  });

  it("uses the current track color for both ticks", () => {
    const geometry = getChartHoverGeometry(container, marker);
    const markup = renderToStaticMarkup(createElement(ChartHoverIndicators, { ...geometry, color: "#db2777" }));
    expect(markup.match(/background-color:#db2777/g)).toHaveLength(2);
    const next = renderToStaticMarkup(createElement(ChartHoverIndicators, { ...geometry, color: "#d97706" }));
    expect(next.match(/background-color:#d97706/g)).toHaveLength(2);
    expect(next).not.toContain("#db2777");
  });

  it("places bar markers at the value endpoint for either sign", () => {
    expect(getChartHoverGeometry(container, marker, 1).coordinate.y).toBe(77);
    expect(getChartHoverGeometry(container, marker, -1).coordinate.y).toBe(81);
  });
});
