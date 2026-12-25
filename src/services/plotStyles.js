const radarColors = [
  "#2563eb", "#e11d48", "#059669", "#d97706",
  "#7c3aed", "#65a30d", "#db2777", "#475569",
];

export function plotSeriesColor(series) {
  if (series === "GPS") return "#0891b2";
  let hash = 2166136261;
  for (const character of String(series)) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return radarColors[(hash >>> 0) % radarColors.length];
}
