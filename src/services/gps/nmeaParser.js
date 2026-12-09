import { createGpsRecord } from "../../models/GpsRecord";

function coordinate(value, hemisphere, degreeDigits) {
  if (!value || !value.trim() || !hemisphere) return null;
  const validHemisphere =
    degreeDigits === 2 ? /^[NS]$/i.test(hemisphere) : /^[EW]$/i.test(hemisphere);
  if (!validHemisphere) return null;
  const degrees = Number(value.slice(0, degreeDigits));
  const minutes = Number(value.slice(degreeDigits));
  if (
    !Number.isFinite(degrees) ||
    !Number.isFinite(minutes) ||
    minutes < 0 ||
    minutes >= 60
  )
    return null;
  const result = degrees + minutes / 60;
  return /[SW]/i.test(hemisphere) ? -result : result;
}

function validChecksum(sentence) {
  const separator = sentence.lastIndexOf("*");
  if (separator < 0) return true;
  const checksumText = sentence.slice(separator + 1).trim();
  if (!/^[0-9A-F]{2}$/i.test(checksumText)) return false;
  let checksum = 0;
  for (let index = 1; index < separator; index++)
    checksum ^= sentence.charCodeAt(index);
  return checksum === parseInt(checksumText, 16);
}

function timeParts(value) {
  const match = /^(\d{2})(\d{2})(\d{2})(?:\.(\d+))?$/.exec(value || "");
  if (!match) return null;
  const [hours, minutes, seconds] = match.slice(1, 4).map(Number);
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return `${match[1]}:${match[2]}:${match[3]}${match[4] ? `.${match[4]}` : ""}`;
}

function rmcDate(value) {
  if (!/^\d{6}$/.test(value || "")) return null;
  const day = Number(value.slice(0, 2));
  const month = Number(value.slice(2, 4));
  const shortYear = Number(value.slice(4, 6));
  const year = shortYear >= 80 ? 1900 + shortYear : 2000 + shortYear;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    : null;
}

function nextUtcDate(value) {
  return new Date(Date.parse(`${value}T00:00:00Z`) + 86400000)
    .toISOString()
    .slice(0, 10);
}

export function parseNmea(content) {
  const ggaRecords = [];
  const datesByTime = new Map();
  let lastKnownDate = null;
  let invalidCount = 0;
  let totalCount = 0;

  for (const rawData of content.split(/\r?\n/)) {
    const clean = rawData.trim();
    if (!/^\$[A-Z]{2}(?:GGA|RMC),/.test(clean)) continue;
    const fields = clean.slice(1).split("*")[0].split(",");
    const type = fields[0].slice(-3);

    if (type === "RMC") {
      if (fields[2] === "A" && validChecksum(clean)) {
        const time = timeParts(fields[1]);
        const date = rmcDate(fields[9]);
        if (time && date) {
          lastKnownDate = date;
          const timeKey = time.slice(0, 8);
          datesByTime.set(
            timeKey,
            [...(datesByTime.get(timeKey) || []), date],
          );
        }
      }
      continue;
    }

    if (type !== "GGA") continue;
    totalCount++;
    const time = timeParts(fields[1]);
    const latitude = coordinate(fields[2], fields[3], 2);
    const longitude = coordinate(fields[4], fields[5], 3);
    const altitudeValue =
      !fields[9] || !fields[9].trim() ? null : Number(fields[9]);
    const altitude =
      Number.isFinite(altitudeValue) && fields[10] === "F"
        ? altitudeValue * 0.3048
        : altitudeValue;
    const fixQuality = Number(fields[6]);
    if (
      !validChecksum(clean) ||
      !time ||
      latitude === null ||
      longitude === null ||
      !Number.isFinite(altitude) ||
      !["M", "F"].includes(fields[10]) ||
      !Number.isFinite(fixQuality) ||
      fixQuality <= 0 ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      invalidCount++;
      continue;
    }

    ggaRecords.push({
      time,
      date: lastKnownDate,
      latitude,
      longitude,
      altitude,
      sourceFormat: "NMEA",
      rawData: clean,
    });
  }

  const occurrencesByRmcTime = new Map();
  let currentDate = null;
  let previousSecondsOfDay = null;
  const records = ggaRecords.map((record) => {
    const timeKey = record.time.slice(0, 8);
    const matchingDates = datesByTime.get(timeKey) || [];
    const rmcOccurrence = occurrencesByRmcTime.get(timeKey) || 0;
    occurrencesByRmcTime.set(timeKey, rmcOccurrence + 1);
    let date = matchingDates[rmcOccurrence] || record.date || currentDate;
    const [hours, minutes, seconds] = record.time.split(":").map(Number);
    const secondsOfDay = hours * 3600 + minutes * 60 + seconds;
    if (
      currentDate &&
      previousSecondsOfDay !== null &&
      previousSecondsOfDay - secondsOfDay > 12 * 3600 &&
      date === currentDate
    )
      date = nextUtcDate(currentDate);
    if (date) currentDate = date;
    previousSecondsOfDay = secondsOfDay;
    return createGpsRecord({
      ...record,
      timestamp: date ? `${date}T${record.time}Z` : record.time,
    });
  });
  return { records, invalidCount, totalCount };
}
