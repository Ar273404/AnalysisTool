import { detectGpsFormat, isBinaryContent } from "../gpsFormatDetector";
import { addCalculatedHeadings } from "./gpsMotion";
import { parseIgc } from "./igcParser";
import { parseNmea } from "./nmeaParser";
import {
  EXPECTED_COLUMNS,
  parseGpsCsv,
  parseGpsGpx,
  parseGpsJson,
} from "./structuredGpsParser";

export const GPS_FILE_EXTENSIONS = [
  ".nmea", ".nme", ".txt", ".log", ".gps", ".csv", ".igc", ".json", ".gpx",
];
const BINARY_MIME = /^(image|audio|video|font)\/|^application\/(pdf|zip)$/i;
const PARAMETERS = ["altitude", "speed", "heading", "satellites", "hdop", "fixQuality"];
const PARSERS = {
  NMEA: parseNmea,
  IGC: parseIgc,
  CSV: parseGpsCsv,
  JSON: parseGpsJson,
  GPX: parseGpsGpx,
};

/** The MIME type is often empty or generic, so it is only used to reject obvious non-text files. */
export function assertSupportedGpsFile(fileName, mimeType = "") {
  const extension = /\.[^./\\]+$/.exec(fileName)?.[0].toLowerCase() || "";
  if (!GPS_FILE_EXTENSIONS.includes(extension))
    throw new Error(
      `Unsupported file type "${extension || fileName}". Supported: ${GPS_FILE_EXTENSIONS.join(", ")}.`,
    );
  if (BINARY_MIME.test(mimeType))
    throw new Error(`Unsupported file content (${mimeType}); a text GPS log is required.`);
}

function normalizeChronology(records, errors) {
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
    if (!Number.isFinite(milliseconds)) {
      errors.push({ line: null, reason: `invalid timestamp "${timestamp}"` });
      return null;
    }
    return {
      ...record,
      timestamp: new Date(milliseconds).toISOString(),
      timestampIsAbsolute: record.timestampIsAbsolute !== false,
    };
  });
  const valid = normalized.filter(Boolean);
  if (valid.some((record) => record.timestampIsAbsolute === false) &&
      valid.some((record) => record.timestampIsAbsolute !== false)) {
    throw new Error("GPS records mix time-only and dated timestamps; their chronological relationship cannot be established.");
  }
  return valid.sort((first, second) => getGpsTimestampMilliseconds(first) - getGpsTimestampMilliseconds(second));
}

function countDuplicates(records) {
  const seen = new Set();
  let duplicates = 0;
  for (const record of records) {
    const key = [
      record.trackId,
      record.timestamp,
      record.latitude,
      record.longitude,
      record.altitude,
    ].join("|");
    if (seen.has(key)) duplicates++;
    seen.add(key);
  }
  return duplicates;
}

export function parseGpsContent(fileName, content) {
  assertSupportedGpsFile(fileName);
  const text = content.replace(/^﻿/, "");
  if (!text.trim()) throw new Error("The selected GPS file is empty.");
  if (isBinaryContent(text))
    throw new Error("The file is binary or not UTF-8 text; a text GPS log is required.");
  const format = detectGpsFormat(fileName, text);
  if (format === "UNKNOWN")
    throw new Error(
      `No GPS data was recognised. Expected NMEA sentences (GGA, RMC, GLL, VTG), IGC, GPX, JSON with a "records" array, or ${EXPECTED_COLUMNS}.`,
    );

  const parsed = PARSERS[format](text);
  const errors = [...(parsed.errors || [])];
  const chronological = normalizeChronology(parsed.records, errors);
  const records = addCalculatedHeadings(chronological);
  if (!parsed.totalCount && !records.length)
    throw new Error(`The ${format} file contains no GPS records.`);

  return {
    format,
    formatLabel:
      format === "CSV" && parsed.stats.delimiter !== "comma"
        ? `Delimited text (${parsed.stats.delimiter})`
        : format,
    records,
    totalCount: parsed.totalCount,
    invalidCount: parsed.invalidCount + parsed.records.length - chronological.length,
    duplicateCount: (parsed.duplicateCount || 0) + countDuplicates(records),
    missingParameterCount: records.reduce(
      (count, record) => count + PARAMETERS.filter((name) => record[name] === null).length,
      0,
    ),
    errors,
    warnings: parsed.warnings || [],
    stats: {
      totalLines: text.split(/\r\n|\r|\n/).length - (/[\r\n]$/.test(text) ? 1 : 0),
      ...parsed.stats,
    },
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
