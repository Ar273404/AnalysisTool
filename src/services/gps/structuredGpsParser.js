import { createGpsRecord } from "../../models/GpsRecord";

const MISSING_VALUES = new Set(["", "n/a", "na", "null", "nan", "-", "--", "—"]);
const UNIT_WORDS = new Set([
  "m", "s", "ms", "mps", "ft", "feet", "km", "h", "kmh", "kmph", "kph",
  "kt", "kts", "kn", "knot", "knots", "deg", "degree", "degrees", "sec",
]);
// Order matters: the first alias present in the header wins.
const FIELD_ALIASES = {
  timestamp: ["timestamp", "utctimestamp", "timestamputc", "datetime", "dateandtime", "utctime", "timeutc", "utc", "time"],
  date: ["date", "utcdate"],
  latitude: ["latitude", "lat"],
  longitude: ["longitude", "lon", "long", "lng"],
  altitude: ["altitude", "gpsaltitude", "altitudemsl", "alt", "height", "heightmsl", "elevation", "altitudem", "altitudeft"],
  speed: ["speed", "groundspeed", "velocity", "speedknots", "speedkts", "speedmps", "speedms", "speedkmh"],
  heading: ["heading", "trackheading", "courseoverground", "course", "cog", "headingdeg", "coursedeg", "cogdeg"],
  satellites: ["satellites", "satellitesused", "numsatellites", "sats"],
  hdop: ["hdop"],
  fixQuality: ["fixquality", "fix"],
  trackId: ["trackid", "track"],
};
const DELIMITERS = [
  { name: "tab", split: (line) => line.split("\t") },
  { name: "comma", split: null },
  { name: "semicolon", split: (line) => line.split(";") },
  { name: "pipe", split: (line) => line.replace(/^\s*\||\|\s*$/g, "").split("|") },
  { name: "aligned columns", split: (line) => line.trim().split(/\s{2,}/) },
  { name: "whitespace", split: (line) => line.trim().split(/\s+/) },
];
export const EXPECTED_COLUMNS =
  "a header row with Timestamp/UTC/Time, Latitude/Lat and Longitude/Lon columns (Altitude, Speed, Heading/Course/COG are optional), separated by commas, tabs, semicolons or spaces";

function speedUnit(name) {
  if (/m\s*\/\s*s|mps$|(speed|velocity)[\s_]*ms$|[\s_([]ms[\])]?$/.test(name)) return "mps";
  if (/km\s*\/?\s*h|kmph|kph/.test(name)) return "kmh";
  if (/knot|kts?\b|_kts?|speedkts|\bkn\b|_kn\b/.test(name)) return "knots";
  return null;
}

function analyzeHeader(cells) {
  const columns = cells.map((cell, index) => {
    const raw = String(cell).replace(/^﻿/, "").trim().toLowerCase();
    const name = raw
      .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
      .split(/[^a-z0-9]+/)
      .filter((word) => word && !UNIT_WORDS.has(word))
      .join("");
    return { index, raw, name };
  });
  const fields = {};
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    let matches = aliases.flatMap((alias) => columns.filter((column) => column.name === alias));
    if (field === "altitude") {
      matches = matches.filter((column) => !/deg|°/.test(column.raw));
      const isFeet = (column) => /(ft|feet)\b|_ft|ft$|feet/.test(column.raw);
      const column = matches.find((item) => !isFeet(item)) || matches[0];
      if (column) fields.altitude = { index: column.index, unit: isFeet(column) ? "ft" : "m" };
    } else if (field === "speed") {
      const column = matches.find((item) => speedUnit(item.raw) === "knots") || matches[0];
      if (column) fields.speed = { index: column.index, unit: speedUnit(column.raw) };
    } else if (matches[0]) {
      fields[field] = { index: matches[0].index };
    }
  }
  return fields;
}

const hasRequiredFields = (fields) =>
  Boolean(fields.timestamp && fields.latitude && fields.longitude);

function parseCsvRows(content) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const endRow = () => {
    row.push(field.trim());
    if (row.some((cell) => cell !== "")) rows.push({ cells: row, line: rowLine });
    row = [];
    field = "";
  };
  for (let index = 0; index < content.length; index++) {
    const character = content[index];
    const newline =
      character === "\n" || (character === "\r" && content[index + 1] !== "\n");
    if (character === '"' && quoted && content[index + 1] === '"') {
      field += '"';
      index++;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(field.trim());
      field = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && content[index + 1] === "\n") index++;
      endRow();
      line++;
      rowLine = line;
      continue;
    } else {
      field += character;
    }
    if (newline) line++;
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  endRow();
  return rows;
}

function findHeader(content) {
  const lines = content.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  const headerIndex = lines.findIndex((line) => line.trim() && !line.trim().startsWith("#"));
  if (headerIndex < 0) return null;
  const headerLine = lines[headerIndex];
  for (const delimiter of DELIMITERS) {
    let cells;
    try {
      cells = delimiter.split
        ? delimiter.split(headerLine)
        : parseCsvRows(headerLine)[0]?.cells;
    } catch {
      continue;
    }
    if (!cells || cells.length < 3) continue;
    const fields = analyzeHeader(cells);
    if (hasRequiredFields(fields))
      return { delimiter, fields, headerIndex, lines, columnCount: cells.length };
  }
  return null;
}

export const hasDelimitedGpsHeader = (content) => Boolean(findHeader(content));

function parseRecordTimestamp(value) {
  if (typeof value !== "string") return null;
  const timestamp = value.trim();
  const timeOnly = /^(\d{2}):(\d{2}):(\d{2})(\.\d+)?Z?$/i.exec(timestamp);
  if (timeOnly) {
    if (
      Number(timeOnly[1]) > 23 ||
      Number(timeOnly[2]) > 59 ||
      Number(timeOnly[3]) > 59
    )
      return null;
    return { milliseconds: null, timeOnly: timestamp.replace(/Z$/i, "") };
  }

  const iso =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/i.exec(
      timestamp,
    );
  if (!iso) return null;
  const [, yearText, monthText, dayText, hoursText, minutesText, secondsText] = iso;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  )
    return null;
  if (
    hoursText !== undefined &&
    (Number(hoursText) > 23 ||
      Number(minutesText) > 59 ||
      Number(secondsText) > 59)
  )
    return null;
  const timezone = iso[8];
  const normalized = hoursText !== undefined
    ? `${timestamp.replace(" ", "T")}${timezone ? "" : "Z"}`
    : `${timestamp}T00:00:00Z`;
  const milliseconds = Date.parse(normalized);
  return Number.isFinite(milliseconds) ? { milliseconds } : null;
}

const isMissing = (value) =>
  value === null || value === undefined || MISSING_VALUES.has(String(value).trim().toLowerCase());

/** `values` holds raw source values; `units` gives the altitude and speed units. */
function recordFromValues(values, units, sourceFormat, rawData, reject, warn) {
  const timestamp = typeof values.timestamp === "string" ? values.timestamp.trim() : "";
  const parsedTimestamp = parseRecordTimestamp(
    !isMissing(values.date) && /^\d{2}:/.test(timestamp)
      ? `${String(values.date).trim()}T${timestamp}`
      : timestamp,
  );
  if (!parsedTimestamp)
    return reject(timestamp ? `invalid timestamp "${timestamp}"` : "missing timestamp");

  const coordinates = {};
  for (const [name, limit] of [["latitude", 90], ["longitude", 180]]) {
    if (isMissing(values[name])) return reject(`missing ${name}`);
    const number = Number(values[name]);
    if (!Number.isFinite(number) || Math.abs(number) > limit)
      return reject(`${name} "${values[name]}" is not a number between -${limit} and ${limit}`);
    coordinates[name] = number;
  }

  const optional = (name, isValid = () => true) => {
    if (isMissing(values[name])) return null;
    const number = Number(values[name]);
    if (Number.isFinite(number) && isValid(number)) return number;
    warn(`${name} "${values[name]}" is invalid and was left empty`);
    return null;
  };
  let altitude = optional("altitude");
  if (altitude !== null && units.altitude === "ft") altitude *= 0.3048;
  let speed = optional("speed", (number) => number >= 0);
  if (speed !== null && units.speed === "kmh") speed /= 3.6;
  const course = optional("heading", (number) => number >= 0 && number <= 360);
  const inMetresPerSecond = units.speed === "mps" || units.speed === "kmh";

  return createGpsRecord({
    timestamp: Number.isFinite(parsedTimestamp.milliseconds)
      ? new Date(parsedTimestamp.milliseconds).toISOString()
      : parsedTimestamp.timeOnly,
    time: timestamp,
    ...coordinates,
    altitude,
    ...(inMetresPerSecond ? { speedMps: speed } : { speedKnots: speed }),
    course: course === null ? null : course % 360,
    satellites: optional("satellites", (number) => number >= 0),
    hdop: optional("hdop", (number) => number >= 0),
    fixQuality: isMissing(values.fixQuality) ? null : values.fixQuality,
    trackId: isMissing(values.trackId) ? null : String(values.trackId).trim(),
    sourceFormat,
    rawData,
  });
}

function createCollector(speedUnitUnknown) {
  const errors = [];
  const warnings = speedUnitUnknown
    ? [{ line: null, reason: "Speed column has no unit; values were read as knots." }]
    : [];
  return { errors, warnings };
}

export function parseGpsCsv(content) {
  const header = findHeader(content);
  if (!header) {
    const lines = content.split(/\r\n|\r|\n/).filter((line) => line.trim());
    if (lines.length < 2) return { records: [], invalidCount: 0, totalCount: 0 };
    throw new Error(`Could not identify GPS columns. Expected ${EXPECTED_COLUMNS}.`);
  }
  const { delimiter, fields, headerIndex, lines, columnCount } = header;
  const rows = delimiter.split
    ? lines
        .map((text, index) => ({ cells: delimiter.split(text).map((cell) => cell.trim()), line: index + 1, text }))
        .slice(headerIndex + 1)
        .filter((row) => row.text.trim() && !row.text.trim().startsWith("#"))
    : parseCsvRows(lines.slice(headerIndex).join("\n"))
        .slice(1)
        .map((row) => ({ cells: row.cells, line: row.line + headerIndex }));

  const units = { altitude: fields.altitude?.unit, speed: fields.speed?.unit };
  const { errors, warnings } = createCollector(Boolean(fields.speed) && !fields.speed.unit);
  const records = rows.map(({ cells, line }) => {
    const reject = (reason) => {
      errors.push({ line, reason });
      return null;
    };
    if (delimiter.split && delimiter.name !== "tab" && cells.length !== columnCount)
      return reject(`expected ${columnCount} columns, found ${cells.length}`);
    const values = Object.fromEntries(
      Object.entries(fields).map(([name, column]) => [name, cells[column.index]]),
    );
    return recordFromValues(values, units, "CSV", cells.join(","), reject, (reason) =>
      warnings.push({ line, reason }),
    );
  });
  return {
    records: records.filter(Boolean),
    invalidCount: errors.length,
    totalCount: rows.length,
    errors,
    warnings,
    stats: {
      totalLines: lines[lines.length - 1] === "" ? lines.length - 1 : lines.length,
      delimiter: delimiter.name,
    },
  };
}

function parseObjects(items, sourceFormat, rawDataFor) {
  const errors = [];
  const warnings = [];
  let speedUnitUnknown = false;
  const records = items.map((item, index) => {
    const label = `record ${index + 1}`;
    const reject = (reason) => {
      errors.push({ line: null, reason: `${label}: ${reason}` });
      return null;
    };
    if (!item || typeof item !== "object") return reject("not an object");
    const keys = Object.keys(item);
    // camelCase keys such as speedKnots are matched through their lower-case aliases.
    const fields = analyzeHeader(keys);
    const values = Object.fromEntries(
      Object.entries(fields).map(([name, column]) => [name, item[keys[column.index]]]),
    );
    if (fields.speed && !fields.speed.unit) speedUnitUnknown = true;
    return recordFromValues(
      values,
      { altitude: fields.altitude?.unit, speed: fields.speed?.unit },
      sourceFormat,
      rawDataFor(item, index),
      reject,
      (reason) => warnings.push({ line: null, reason: `${label}: ${reason}` }),
    );
  });
  if (speedUnitUnknown)
    warnings.unshift({ line: null, reason: "Speed field has no unit; values were read as knots." });
  return {
    records: records.filter(Boolean),
    invalidCount: errors.length,
    totalCount: items.length,
    errors,
    warnings,
  };
}

export function parseGpsJson(content) {
  const data = JSON.parse(content.replace(/^﻿/, ""));
  if (!data || !Array.isArray(data.records))
    throw new Error('JSON must contain a "records" array.');
  return parseObjects(data.records, "JSON", (item) => JSON.stringify(item));
}

export function parseGpsGpx(content) {
  const document = new DOMParser().parseFromString(content, "application/xml");
  if (document.querySelector("parsererror"))
    throw new Error("GPX is corrupted or is not well-formed XML.");
  const points = [
    ...new Set(
      ["trkpt", "rtept", "wpt"].flatMap((name) => [
        ...document.getElementsByTagNameNS("*", name),
        ...document.getElementsByTagName(name),
      ]),
    ),
  ];
  const childText = (point, name) =>
    [...point.getElementsByTagNameNS("*", name), ...point.getElementsByTagName(name)]
      .find((element) => element.parentElement === point)
      ?.textContent?.trim();
  return parseObjects(
    points.map((point) => ({
      timestamp: childText(point, "time"),
      latitude: point.getAttribute("lat"),
      longitude: point.getAttribute("lon"),
      altitude: childText(point, "ele"),
    })),
    "GPX",
    (_, index) => points[index].outerHTML,
  );
}
