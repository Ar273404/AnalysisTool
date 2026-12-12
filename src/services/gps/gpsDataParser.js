import { detectGpsFormat } from "../gpsFormatDetector";
import { parseIgc } from "./igcParser";
import { parseNmea } from "./nmeaParser";
import {
  parseGpsCsv,
  parseGpsGpx,
  parseGpsJson,
} from "./structuredGpsParser";

function normalizeChronology(records) {
  let rolloverDays = 0;
  let previousTimeSeconds = null;
  const normalized = records.map((record) => {
    const match = /^(\d{2}):(\d{2}):(\d{2})(\.\d+)?$/.exec(record.timestamp || "");
    let timestamp = record.timestamp;
    let timestampIsAbsolute = record.timestampIsAbsolute !== false;
    if (match) {
      timestampIsAbsolute = false;
      const [, hoursText, minutesText, secondsText, fraction = ""] = match;
      const secondsOfDay =
        Number(hoursText) * 3600 + Number(minutesText) * 60 + Number(secondsText);
      if (
        previousTimeSeconds !== null &&
        previousTimeSeconds - secondsOfDay > 12 * 3600
      )
        rolloverDays++;
      previousTimeSeconds = secondsOfDay;
      const date = new Date(Date.UTC(1970, 0, 1 + rolloverDays));
      timestamp = `${date.toISOString().slice(0, 10)}T${hoursText}:${minutesText}:${secondsText}${fraction}Z`;
    }
    const milliseconds = Date.parse(timestamp);
    return Number.isFinite(milliseconds)
      ? {
          ...record,
          timestamp: new Date(milliseconds).toISOString(),
          timestampIsAbsolute,
        }
      : null;
  });
  return normalized.filter(Boolean).sort(
    (first, second) => Date.parse(first.timestamp) - Date.parse(second.timestamp),
  );
}

function removeDuplicates(records) {
  const seen = new Set();
  const unique = [];
  let duplicates = 0;
  for (const record of records) {
    const key = [
      record.timestamp,
      record.latitude,
      record.longitude,
      record.altitude,
    ].join("|");
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    unique.push(record);
  }
  return { records: unique, duplicates };
}

export function parseGpsContent(fileName, content) {
  if (!content.trim()) throw new Error("The selected GPS file is empty.");
  const format = detectGpsFormat(fileName, content);
  if (format === "UNKNOWN")
    throw new Error("Unsupported GPS format. Use valid NMEA, IGC, CSV, JSON, or GPX content.");

  let parsed;
  try {
    parsed =
      format === "NMEA"
        ? parseNmea(content)
        : format === "IGC"
          ? parseIgc(content)
          : format === "CSV"
            ? parseGpsCsv(content)
            : format === "JSON"
              ? parseGpsJson(content)
              : parseGpsGpx(content);
  } catch (error) {
    throw new Error(error.message || `The ${format} file could not be parsed.`);
  }

  const chronological = normalizeChronology(parsed.records);
  const { records, duplicates } = removeDuplicates(chronological);
  const invalidCount = parsed.invalidCount + duplicates;
  if (!parsed.totalCount && !records.length)
    throw new Error(`The ${format} file contains no GPS records.`);
  return {
    format,
    records,
    totalCount: parsed.totalCount,
    invalidCount,
  };
}

export function getElapsedSeconds(record, datasetStart) {
  return (Date.parse(record.timestamp) - datasetStart) / 1000;
}
