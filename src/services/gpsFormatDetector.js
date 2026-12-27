import { hasDelimitedGpsHeader } from "./gps/structuredGpsParser";

export function isBinaryContent(content) {
  const sample = content.slice(0, 20000);
  if (sample.includes("\u0000") || /^(%PDF|PK\u0003\u0004|\u0089PNG|�)/.test(sample))
    return true;
  const unreadable = sample.match(/[\u0001-\u0008\u000E-\u001A\u001C-\u001F�]/g);
  return Boolean(unreadable && unreadable.length > sample.length * 0.05);
}

export function detectGpsFormat(fileName, content) {
  const sample = content.replace(/^﻿/, "").trim().slice(0, 20000);
  if (!sample) return "UNKNOWN";
  if (/^B\d{6}\d{7}[NS]\d{8}[EW][AV]/m.test(sample) && /^HFDTE\d{6}/m.test(sample))
    return "IGC";
  if (/^</.test(sample) && /<gpx\b/i.test(sample)) return "GPX";
  if (/^[\[{]/.test(sample)) return "JSON";
  // A column header wins over NMEA, because tables may quote raw sentences in a column.
  if (hasDelimitedGpsHeader(content)) return "CSV";
  if (
    /^[ \t]*\$[A-Z]{2}(?:GGA|RMC|GLL|VTG),/m.test(content.replace(/^﻿/, "")) ||
    /\$[A-Z]{2}(?:GGA|RMC|GLL|VTG),[^\r\n$]*\*[0-9A-Fa-f]{2}/.test(content)
  )
    return "NMEA";
  return "UNKNOWN";
}
