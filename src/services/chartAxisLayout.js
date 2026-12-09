export function calculateYAxisLayout(
  tickValues,
  tickFormatter = String,
  { tickFontSize = 10, titleFontSize = 12, tickMargin = 8 } = {},
) {
  const validValues = tickValues
    .map(Number)
    .filter((value) => Number.isFinite(value));
  const { minimum, maximum } = validValues.reduce(
    (range, value) => ({
      minimum: Math.min(range.minimum, value),
      maximum: Math.max(range.maximum, value),
    }),
    { minimum: Infinity, maximum: -Infinity },
  );
  const safeMinimum = Number.isFinite(minimum) ? minimum : 0;
  const safeMaximum = Number.isFinite(maximum) ? maximum : 0;
  const formattedTicks = Array.from({ length: 6 }, (_, index) => {
    const value = safeMinimum + ((safeMaximum - safeMinimum) * index) / 5;
    return String(tickFormatter(value));
  });
  const context =
    typeof document !== "undefined"
      ? document.createElement("canvas").getContext("2d")
      : null;
  if (context) context.font = `${tickFontSize}px Arial`;
  const widestTick = formattedTicks.reduce(
    (width, tick) => {
      if (context) return Math.max(width, context.measureText(tick).width);
      const estimate = [...tick].reduce((textWidth, character) => {
        if (/[0-9]/.test(character)) return textWidth + tickFontSize * 0.56;
        if (/[.,:]/.test(character)) return textWidth + tickFontSize * 0.28;
        if (character === "-") return textWidth + tickFontSize * 0.34;
        return textWidth + tickFontSize * 0.62;
      }, 0);
      return Math.max(width, estimate);
    },
    0,
  );
  const labelOffset = 14;

  return {
    width: Math.max(48, Math.ceil(widestTick + tickMargin + 12)),
    tickMargin,
    labelOffset,
    leftMargin: Math.ceil(labelOffset + titleFontSize + 16),
  };
}
