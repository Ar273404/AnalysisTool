export function detectGpsFormat(fileName, content) {
  const sample = content.trim().slice(0, 20000);
  if (!sample) return "UNKNOWN";
  if (/^\$[A-Z]{2}(?:GGA|RMC),/m.test(sample))
    return "NMEA";
  if (/^B\d{6}\d{7}[NS]\d{8}[EW][AV]/m.test(sample) && /^HFDTE\d{6}/m.test(sample))
    return "IGC";
  if (/^\s*</.test(sample) && /<gpx\b/i.test(sample)) return "GPX";
  try {
    const data = JSON.parse(content);
    if (Array.isArray(data?.records)) return "JSON";
  } catch {
    if (/^[\[{]/.test(sample)) return "JSON";
  }
  const firstLine = sample.split(/\r?\n/, 1)[0].replace(/^\uFEFF/, "");
  if (
    /^(?:"?timestamp"?|"?date"?\s*"?timestamp"?),/i.test(firstLine) ||
    /(?:^|,)\s*"?latitude"?\s*(?:,|$)/i.test(firstLine) &&
      /(?:^|,)\s*"?longitude"?\s*(?:,|$)/i.test(firstLine)
  )
    return "CSV";
  return "UNKNOWN";
}
