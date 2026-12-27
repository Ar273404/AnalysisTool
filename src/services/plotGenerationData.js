export function preparePlotGenerationData(rows, xField, yField, xKind, source) {
  const tracked = rows.some((row) => row["Track ID"] != null && String(row["Track ID"]).trim());
  const seriesState = new Map();
  const groups = {};
  const data = [];
  let excluded = 0;
  let nextKey = 0;
  const chronologicalAxis = xKind === "date" || /^time\s*\(sec\)$/i.test(xField);
  for (const [index, row] of rows.entries()) {
    const trackId = row["Track ID"] == null ? "" : String(row["Track ID"]).trim();
    const series = trackId
      ? `${source === "gps" ? "GPS" : "Radar"} ${trackId}`
      : source === "gps" ? "GPS" : "Data";
    if (tracked && !trackId) {
      excluded++;
      seriesState.forEach((state) => { state.gap = true; });
      continue;
    }
    const state = seriesState.get(series) || { segment: 1, gap: false, previousY: null };
    const rawX = row[xField];
    const rawY = row[yField];
    const x = rawX == null || String(rawX).trim() === "" ? null
      : xKind === "number" ? Number(rawX)
        : xKind === "date" ? Date.parse(rawX) : String(rawX);
    const y = rawY == null || String(rawY).trim() === "" ? null : Number(rawY);
    if (x === null || (typeof x === "number" && !Number.isFinite(x)) || y === null || !Number.isFinite(y)) {
      state.gap = true;
      seriesState.set(series, state);
      excluded++;
      continue;
    }
    if (state.previousY !== null && (state.gap ||
        (/azimuth|heading/i.test(yField) && Math.abs(y - state.previousY) > 180))) state.segment++;
    if (chronologicalAxis && state.previousX != null && x < state.previousX) state.outOfOrder = true;
    if (!state.keys) state.keys = new Map();
    if (!state.keys.has(state.segment)) state.keys.set(state.segment, `series-${nextKey++}`);
    const key = state.keys.get(state.segment);
    groups[key] = series;
    data.push({
      x, y, rawX, rawY, timestamp: row.Timestamp || null, trackId: trackId || null,
      sourceRow: row, sourceRecordIndex: index, series, seriesKey: key, [key]: y,
    });
    state.previousY = y;
    state.previousX = x;
    state.gap = false;
    seriesState.set(series, state);
  }
  const outOfOrderSeries = [...seriesState.entries()]
    .filter(([, state]) => state.outOfOrder).map(([name]) => name);
  if (outOfOrderSeries.length) {
    const unordered = new Set(outOfOrderSeries);
    for (const point of data) {
      if (!unordered.has(point.series)) continue;
      const key = `series-${nextKey++}`;
      delete point[point.seriesKey];
      point.seriesKey = key;
      point[key] = point.y;
      groups[key] = point.series;
    }
    const used = new Set(data.map((point) => point.seriesKey));
    Object.keys(groups).forEach((key) => { if (!used.has(key)) delete groups[key]; });
  }
  if (xKind === "number" || xKind === "date")
    data.sort((first, second) => first.x - second.x || first.sourceRecordIndex - second.sourceRecordIndex);
  return { data, groups, excluded, tracked, outOfOrderSeries };
}
