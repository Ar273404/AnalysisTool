import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AnalysisTools, { getLinePoint, PlotTooltip } from "./AnalysisTools";
import { buildSelectedPlots } from "../services/analysisPlotService";

describe("Analysis plot options", () => {
  it("shows all remaining plot options without the removed six", () => {
    const markup = renderToStaticMarkup(createElement(AnalysisTools));
    const plotSection = markup.split("Select all plot types")[1].split("Plot Radar Track")[0];
    for (const label of ["Range Vs RCS", "Time Vs East (ENU)", "Time Vs North (ENU)", "Time Vs Up (ENU)", "PRI", "Time Vs PRF"])
      expect(plotSection).not.toContain(label);
    for (const label of ["Time Vs Range", "Time Vs Azimuth", "Time Vs Elevation", "Time Vs Height",
      "Time Vs GPS Altitude", "Time Vs SNR", "Time Vs RCS", "Time Vs Speed", "Time Vs Heading",
      "Range Vs Elevation", "Range Vs Azimuth", "Range Vs Height", "Range Vs SNR",
      "Latitude vs Longitude (GPS Trajectory)"])
      expect(plotSection).toContain(label);
    expect(plotSection.match(/type="checkbox"/g)).toHaveLength(14);
  });
});

describe("Plot point identity", () => {
  it("uses each marker's series and source record when timestamps coincide", () => {
    const records = ["A", "B"].map((trackId, index) => ({
      trackId,
      records: [{
        timestamp: "2026-08-24T10:30:00Z",
        range: 10 + index,
        azimuth: 20 + index,
        elevation: 30 + index,
      }],
    }));
    const options = ["timeVsRange", "timeVsAzimuth", "timeVsElevation", "rangeVsElevation", "rangeVsAzimuth"];
    const plots = buildSelectedPlots(options.map((id) => [id]), [], records, "km",
      { enabled: false }, { range: "km", azimuth: "deg", elevation: "deg" }, "RADAR_ONLY").plots;
    expect(plots).toHaveLength(5);
    for (const plot of plots) {
      for (const id of ["A", "B"]) {
        const point = plot.kind === "line"
          ? getLinePoint(plot.chartData.find((row) => row.seriesName === `Radar ${id}`), `Radar ${id}`)
          : plot.points.find((entry) => entry.trackId === id);
        const tooltip = renderToStaticMarkup(createElement(PlotTooltip, { point }));
        expect(point.trackId).toBe(id);
        expect(tooltip).toContain(`Track ID: ${id}`);
        expect(tooltip).not.toContain(`Track ID: ${id === "A" ? "B" : "A"}`);
      }
    }
  });

  it("renders a GPS marker's own measurement", () => {
    const point = { series: "GPS", source: "GPS", x: 1, y: 82, timestamp: "2026-08-24T10:30:01Z" };
    const tooltip = renderToStaticMarkup(createElement(PlotTooltip, { point }));
    expect(tooltip).toContain("2026-08-24T10:30:01Z");
    expect(tooltip).toContain("82");
    expect(tooltip).toContain("Track ID: Unavailable");
  });

  it("shows only the requested hover fields", () => {
    const point = { series: "Radar A", source: "Radar", trackId: "A", timestamp: "2026-08-24T10:30:01Z", x: 1, y: 82, snr: 12 };
    const tooltip = renderToStaticMarkup(createElement(PlotTooltip, {
      point, xAxisLabel: "Time (s)", yAxisLabel: "Range (km)",
    }));
    expect(tooltip.match(/<p\b/g)).toHaveLength(4);
    expect(tooltip).toContain("Track ID: A");
    expect(tooltip).toContain("Time (s): 1");
    expect(tooltip).toContain("Range (km): 82");
    expect(tooltip).not.toContain("Source:");
    expect(tooltip).not.toContain("SNR");
  });
});
