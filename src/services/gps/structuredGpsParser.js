import { createGpsRecord } from "../../models/GpsRecord";

function parseRecordTimestamp(value) {
  if (typeof value !== "string") return null;
  const timestamp = value.trim();
  const timeOnly = /^(\d{2}):(\d{2}):(\d{2})(\.\d+)?$/.exec(timestamp);
  if (timeOnly) {
    if (
      Number(timeOnly[1]) > 23 ||
      Number(timeOnly[2]) > 59 ||
      Number(timeOnly[3]) > 59
    )
      return null;
    return { milliseconds: null, timeOnly: timestamp };
  }

  const iso =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/i.exec(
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
    ? timezone
      ? timestamp
      : `${timestamp}Z`
    : `${timestamp}T00:00:00Z`;
  const milliseconds = Date.parse(normalized);
  return Number.isFinite(milliseconds) ? { milliseconds } : null;
}

function parseCsvRows(content) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < content.length; index++) {
    const character = content[index];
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
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

function headerIndexes(header) {
  const normalized = header.map((name) =>
    name.replace(/^\uFEFF/, "").toLowerCase().replace(/[\s_-]/g, ""),
  );
  const find = (...names) => normalized.findIndex((value) => names.includes(value));
  return {
    timestamp: find("timestamp", "datetime", "dateandtime", "time"),
    latitude: find("latitude", "lat"),
    longitude: find("longitude", "lon", "lng"),
    altitude: find("altitude", "alt", "elevation"),
  };
}

function recordFromValues(values, sourceFormat, rawData) {
  const timestamp = typeof values.timestamp === "string" ? values.timestamp.trim() : "";
  const parsedTimestamp = parseRecordTimestamp(timestamp);
  const latitude = Number(values.latitude);
  const longitude = Number(values.longitude);
  const altitude = Number(values.altitude);
  if (
    !timestamp ||
    !parsedTimestamp ||
    values.latitude == null ||
    String(values.latitude).trim() === "" ||
    values.longitude == null ||
    String(values.longitude).trim() === "" ||
    values.altitude == null ||
    String(values.altitude).trim() === "" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(altitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return null;
  return createGpsRecord({
    timestamp: Number.isFinite(parsedTimestamp.milliseconds)
      ? new Date(parsedTimestamp.milliseconds).toISOString()
      : parsedTimestamp.timeOnly,
    time: timestamp,
    latitude,
    longitude,
    altitude,
    sourceFormat,
    rawData,
  });
}

export function parseGpsCsv(content) {
  const rows = parseCsvRows(content);
  if (rows.length < 2)
    return { records: [], invalidCount: 0, totalCount: 0 };
  const indexes = headerIndexes(rows[0]);
  if (Object.values(indexes).some((index) => index < 0))
    throw new Error("CSV must include Timestamp, Latitude, Longitude, and Altitude columns.");
  let invalidCount = 0;
  const records = rows.slice(1).map((row) => {
    const record = recordFromValues(
      {
        timestamp: row[indexes.timestamp],
        latitude: row[indexes.latitude],
        longitude: row[indexes.longitude],
        altitude: row[indexes.altitude],
      },
      "CSV",
      row.join(","),
    );
    if (!record) invalidCount++;
    return record;
  });
  return {
    records: records.filter(Boolean),
    invalidCount,
    totalCount: rows.length - 1,
  };
}

export function parseGpsJson(content) {
  const data = JSON.parse(content);
  if (!data || !Array.isArray(data.records))
    throw new Error('JSON must contain a "records" array.');
  let invalidCount = 0;
  const records = data.records.map((item) => {
    const record = item && typeof item === "object"
      ? recordFromValues(
          {
            timestamp: item.timestamp,
            latitude: item.latitude,
            longitude: item.longitude,
            altitude: item.altitude,
          },
          "JSON",
          JSON.stringify(item),
        )
      : null;
    if (!record) invalidCount++;
    return record;
  });
  return {
    records: records.filter(Boolean),
    invalidCount,
    totalCount: data.records.length,
  };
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
  let invalidCount = 0;
  const records = points.map((point) => {
    const record = recordFromValues(
      {
        timestamp: childText(point, "time"),
        latitude: point.getAttribute("lat"),
        longitude: point.getAttribute("lon"),
        altitude: childText(point, "ele"),
      },
      "GPX",
      point.outerHTML,
    );
    if (!record) invalidCount++;
    return record;
  });
  return {
    records: records.filter(Boolean),
    invalidCount,
    totalCount: points.length,
  };
}
