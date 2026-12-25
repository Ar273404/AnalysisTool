export function getChartHoverGeometry(container, marker, barValue) {
  const chart = container.getBoundingClientRect();
  const point = marker.getBoundingClientRect();
  const xAxis = container.querySelector(".recharts-xAxis .recharts-cartesian-axis-line")?.getBoundingClientRect();
  const yAxis = container.querySelector(".recharts-yAxis .recharts-cartesian-axis-line")?.getBoundingClientRect();
  const originX = chart.left + container.clientLeft;
  const originY = chart.top + container.clientTop;
  return {
    coordinate: {
      x: (point.left + point.right) / 2 - originX,
      y: (barValue == null ? (point.top + point.bottom) / 2 : barValue < 0 ? point.bottom : point.top) - originY,
    },
    axes: xAxis && yAxis ? {
      x: (yAxis.left + yAxis.right) / 2 - originX,
      y: (xAxis.top + xAxis.bottom) / 2 - originY,
    } : null,
    viewBox: { width: chart.width },
  };
}

export default function ChartHoverIndicators({ coordinate, axes, color }) {
  if (!axes) return null;
  return (
    <div data-plot-export-exclude="true" aria-hidden="true" className="pointer-events-none absolute inset-0 z-10">
      <span data-hover-axis="x" className="absolute"
        style={{ left: coordinate.x - 1, top: axes.y, width: 2, height: 14, backgroundColor: color }} />
      <span data-hover-axis="y" className="absolute"
        style={{ left: axes.x - 14, top: coordinate.y - 1, width: 14, height: 2, backgroundColor: color }} />
      <span data-hover-marker="true" className="absolute rounded-full border-2 bg-white"
        style={{ left: coordinate.x - 4, top: coordinate.y - 4, width: 8, height: 8, borderColor: color }} />
    </div>
  );
}
