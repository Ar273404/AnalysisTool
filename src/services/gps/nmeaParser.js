import { createGpsRecord } from "../../models/GpsRecord";

const SENTENCE_START = /\$[A-Z]{2}[A-Z]{3},/g;
const HALF_DAY_SECONDS = 12 * 3600;

const isBlank = (value) => value === undefined || value.trim() === "";

function optionalNumber(value) {
  if (isBlank(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function parseTime(value) {
  const match = /^(\d{2})(\d{2})(\d{2})(\.\d+)?$/.exec((value || "").trim());
  if (!match) return null;
  const [, hours, minutes, seconds, fraction = ""] = match;
  if (Number(hours) > 23 || Number(minutes) > 59 || Number(seconds) > 59) return null;
  return {
    text: `${hours}:${minutes}:${seconds}${fraction}`,
    seconds:
      Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(`0${fraction}`),
  };
}

function parseDate(value) {
  const match = /^(\d{2})(\d{2})(\d{2})$/.exec((value || "").trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]) + (Number(match[3]) >= 80 ? 1900 : 2000);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
}

function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

function parseCoordinate(value, hemisphere, degreeDigits, name) {
  if (isBlank(value) || isBlank(hemisphere)) return { error: `missing ${name}` };
  const format = degreeDigits === 2 ? "DDMM.MMMM" : "DDDMM.MMMM";
  if (!new RegExp(`^\\d{${degreeDigits + 2}}(\\.\\d+)?$`).test(value.trim()))
    return { error: `${name} "${value}" is not in ${format} format` };
  const letters = degreeDigits === 2 ? /^[NS]$/i : /^[EW]$/i;
  if (!letters.test(hemisphere.trim()))
    return { error: `invalid ${name} hemisphere "${hemisphere}"` };
  const degrees = Number(value.slice(0, degreeDigits));
  const minutes = Number(value.trim().slice(degreeDigits));
  if (minutes >= 60) return { error: `${name} minutes must be below 60` };
  const result = degrees + minutes / 60;
  if (result > (degreeDigits === 2 ? 90 : 180))
    return { error: `${name} ${result.toFixed(6)} is out of range` };
  return { value: /[SW]/i.test(hemisphere) ? -result : result };
}

function parsePosition(fields, start) {
  const latitude = parseCoordinate(fields[start], fields[start + 1], 2, "latitude");
  if (latitude.error) return latitude;
  const longitude = parseCoordinate(fields[start + 2], fields[start + 3], 3, "longitude");
  if (longitude.error) return longitude;
  return { latitude: latitude.value, longitude: longitude.value };
}

function courseDegrees(value) {
  const course = optionalNumber(value);
  return course === null || course < 0 || course > 360 ? null : course % 360;
}

function speedValue(value) {
  const speed = optionalNumber(value);
  return speed === null || speed < 0 ? null : speed;
}

const sentenceParsers = {
  GGA(fields) {
    if (isBlank(fields[6])) return { error: "missing fix quality" };
    const fixQuality = Number(fields[6]);
    if (!Number.isInteger(fixQuality) || fixQuality <= 0)
      return { error: `no GPS fix (fix quality ${fields[6]})` };
    const position = parsePosition(fields, 2);
    if (position.error) return position;
    const unit = (fields[10] || "").trim().toUpperCase();
    let altitude = optionalNumber(fields[9]);
    if (altitude !== null && unit === "F") altitude *= 0.3048;
    else if (unit !== "M") altitude = null;
    return {
      time: fields[1],
      ...position,
      fixQuality,
      satellites: optionalNumber(fields[7]),
      hdop: optionalNumber(fields[8]),
      altitude,
      geoidSeparation:
        (fields[12] || "").trim().toUpperCase() === "M" ? optionalNumber(fields[11]) : null,
    };
  },
  RMC(fields) {
    if (fields[2] !== "A")
      return { error: `RMC status is "${fields[2] || "empty"}", not A (valid)` };
    if (fields[12] === "N") return { error: "RMC mode indicator is N (no fix)" };
    const position = parsePosition(fields, 3);
    if (position.error) return position;
    return {
      time: fields[1],
      ...position,
      date: parseDate(fields[9]),
      speedKnots: speedValue(fields[7]),
      course: courseDegrees(fields[8]),
    };
  },
  GLL(fields) {
    if (!isBlank(fields[6]) && fields[6] !== "A")
      return { error: `GLL status is "${fields[6]}", not A (valid)` };
    const position = parsePosition(fields, 1);
    if (position.error) return position;
    return { time: fields[5], ...position };
  },
  VTG(fields) {
    if (fields[9] === "N") return { error: "VTG mode indicator is N (no fix)" };
    const knots = speedValue(fields[5]);
    const kmh = speedValue(fields[7]);
    return {
      speedKnots: knots ?? (kmh === null ? null : kmh / 1.852),
      course: courseDegrees(fields[1]),
    };
  },
};

function readChecksum(sentence) {
  const star = sentence.indexOf("*");
  if (star < 0) return { body: sentence.slice(1), present: false };
  const body = sentence.slice(1, star);
  const match = /^([0-9A-Fa-f]{2})(?![0-9A-Za-z])(.*)$/.exec(sentence.slice(star + 1));
  if (!match) return { body, present: true, error: "malformed checksum" };
  let checksum = 0;
  for (let index = 0; index < body.length; index++) checksum ^= body.charCodeAt(index);
  const expected = checksum.toString(16).toUpperCase().padStart(2, "0");
  if (expected !== match[1].toUpperCase())
    return {
      body,
      present: true,
      error: `checksum mismatch (found *${match[1].toUpperCase()}, expected *${expected})`,
    };
  return { body, present: true, trailing: match[2].trim() };
}

export function parseNmea(content) {
  const lines = content.replace(/^FEFF/, "").split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  const errors = [];
  const warnings = [];
  const stats = {
    totalLines: lines.length,
    sentences: 0,
    validGga: 0,
    validRmc: 0,
    validGll: 0,
    validVtg: 0,
    matched: 0,
    nonNmeaLines: 0,
    unsupportedSentences: 0,
    sentencesWithoutChecksum: 0,
  };
  const epochs = [];
  const epochsByKey = new Map();
  let lastEpoch = null;
  let dayIndex = 0;
  let previousSeconds = null;
  let totalCount = 0;
  let duplicateCount = 0;

  function epochFor(time, date) {
    if (previousSeconds !== null) {
      if (previousSeconds - time.seconds > HALF_DAY_SECONDS) dayIndex++;
      else if (time.seconds - previousSeconds > HALF_DAY_SECONDS) dayIndex--;
    }
    previousSeconds = time.seconds;
    const key = `${dayIndex}|${time.seconds}`;
    let epoch = epochsByKey.get(key);
    if (!epoch || (date && epoch.date && epoch.date !== date)) {
      epoch = { dayIndex, time, date: null, data: {} };
      epochsByKey.set(key, epoch);
      epochs.push(epoch);
    }
    return epoch;
  }

  lines.forEach((line, lineIndex) => {
    const lineNumber = lineIndex + 1;
    const starts = [...line.matchAll(SENTENCE_START)].map((match) => match.index);
    if (!starts.length) {
      if (line.trim()) stats.nonNmeaLines++;
      return;
    }
    starts.forEach((start, position) => {
      const sentence = line.slice(start, starts[position + 1] ?? line.length).trim();
      const afterText = position === 0 && line.slice(0, start).trim() !== "";
      const checksum = readChecksum(sentence);
      // Text before a sentence is only trusted (log prefixes) when a checksum backs it.
      if (afterText && !checksum.present) {
        warnings.push({
          line: lineNumber,
          reason: "sentence follows other text and has no checksum; ignored",
        });
        return;
      }
      stats.sentences++;
      const fields = checksum.body.split(",");
      const type = fields[0].slice(-3);
      const parser = sentenceParsers[type];
      if (!parser) {
        stats.unsupportedSentences++;
        return;
      }
      totalCount++;
      const reject = (reason) => {
        errors.push({ line: lineNumber, reason: `${fields[0]}: ${reason}` });
        if (type !== "VTG" && lastEpoch && parseTime(fields[type === "GLL" ? 5 : 1])?.seconds !== lastEpoch.time.seconds)
          lastEpoch = null;
      };
      if (checksum.error) return reject(checksum.error);
      if (!checksum.present) stats.sentencesWithoutChecksum++;
      if (checksum.trailing)
        warnings.push({ line: lineNumber, reason: "text after the checksum was ignored" });

      const data = parser(fields);
      if (data.error) return reject(data.error);

      let epoch = lastEpoch;
      if (type === "VTG") {
        if (!epoch) return reject("no preceding timed sentence to attach speed and course to");
      } else {
        const time = parseTime(data.time);
        if (!time) return reject(`invalid UTC time "${data.time || ""}"`);
        epoch = epochFor(time, data.date);
      }
      lastEpoch = epoch;

      if (epoch.data[type]) {
        duplicateCount++;
        if (epoch.data[type].body !== checksum.body)
          warnings.push({
            line: lineNumber,
            reason: `second ${type} for ${epoch.time.text} has different values; first one kept`,
          });
        return;
      }
      epoch.data[type] = { ...data, body: checksum.body, raw: sentence };
      if (data.date) epoch.date = data.date;
      stats[`valid${type[0]}${type.slice(1).toLowerCase()}`]++;
    });
  });

  // Sentences without a date take it from the nearest dated epoch.
  let anchor = epochs.find((epoch) => epoch.date) || null;
  const records = [];
  for (const epoch of epochs) {
    if (epoch.date) anchor = epoch;
    const { GGA: gga, RMC: rmc, GLL: gll, VTG: vtg } = epoch.data;
    if (gga && rmc) stats.matched++;
    const position = gga || rmc || gll;
    if (!position) continue;
    const date = epoch.date ?? (anchor ? addDays(anchor.date, epoch.dayIndex - anchor.dayIndex) : null);
    records.push(
      createGpsRecord({
        timestamp: date ? `${date}T${epoch.time.text}Z` : epoch.time.text,
        time: epoch.time.text,
        latitude: position.latitude,
        longitude: position.longitude,
        altitude: gga?.altitude,
        geoidSeparation: gga?.geoidSeparation,
        fixQuality: gga?.fixQuality,
        satellites: gga?.satellites,
        hdop: gga?.hdop,
        speedKnots: rmc?.speedKnots ?? vtg?.speedKnots,
        course: rmc?.course ?? vtg?.course,
        sourceFormat: "NMEA",
        rawData: [gga, rmc, gll, vtg].filter(Boolean).map((item) => item.raw).join("\n"),
      }),
    );
  }

  return {
    records,
    totalCount,
    invalidCount: errors.length,
    duplicateCount,
    errors,
    warnings,
    stats,
  };
}
