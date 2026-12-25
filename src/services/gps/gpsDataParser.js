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
    const timestamp = record.timestamp;
    if (match) {
      const [, hoursText, minutesText, secondsText, fraction = ""] = match;
      const secondsOfDay =
        Number(hoursText) * 3600 + Number(minutesText) * 60 + Number(secondsText) + Number(`0${fraction}`);
      if (
        previousTimeSeconds !== null &&
        previousTimeSeconds - secondsOfDay > 12 * 3600
      )
        rolloverDays++;
      previousTimeSeconds = secondsOfDay;
      return {
        ...record,
        timestamp,
        timestampIsAbsolute: false,
        relativeMilliseconds: (rolloverDays * 86400 + secondsOfDay) * 1000,
      };
    }
    const milliseconds = Date.parse(timestamp);
    return Number.isFinite(milliseconds)
      ? {
          ...record,
          timestamp: new Date(milliseconds).toISOString(),
          timestampIsAbsolute: record.timestampIsAbsolute !== false,
        }
      : null;
  });
  const valid = normalized.filter(Boolean);
  if (valid.some((record) => record.timestampIsAbsolute === false) &&
      valid.some((record) => record.timestampIsAbsolute !== false)) {
    throw new Error("GPS records mix time-only and dated timestamps; their chronological relationship cannot be established.");
  }
  return valid.sort((first, second) => getGpsTimestampMilliseconds(first) - getGpsTimestampMilliseconds(second));
}

function removeDuplicates(records) {
  const seen = new Set();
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
    }
    seen.add(key);
  }
  return { records, duplicates };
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
  const invalidCount = parsed.invalidCount + parsed.records.length - chronological.length;
  if (!parsed.totalCount && !records.length)
    throw new Error(`The ${format} file contains no GPS records.`);
  return {
    format,
    records,
    totalCount: parsed.totalCount,
    invalidCount,
    duplicateCount: duplicates,
  };
}

export function getElapsedSeconds(record, datasetStart) {
  return (getGpsTimestampMilliseconds(record) - datasetStart) / 1000;
}

export function getGpsTimestampMilliseconds(record) {
  return record.timestampIsAbsolute === false
    ? record.relativeMilliseconds
    : Date.parse(record.timestamp);
}
