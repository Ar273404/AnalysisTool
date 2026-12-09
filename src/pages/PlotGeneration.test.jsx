import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PlotGeneration from "./PlotGeneration";

describe("Plot Generation controls", () => {
  it("removes table export and reset controls while keeping plot actions", () => {
    const markup = renderToStaticMarkup(createElement(PlotGeneration));

    expect(markup).not.toContain("Reset Zoom");
    expect(markup).not.toContain("Export CSV");
    expect(markup).not.toContain("Export JSON");
    expect(markup).toContain("Generate Plot");
    expect(markup).toContain("Clear Data");
    expect(markup).toContain("Save Plot as PNG");
    expect(markup).toContain("Save Plot as PDF");
  });
});
