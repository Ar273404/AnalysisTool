import {
  detectRadarUnitsFromCsvHeaders,
  normalizeRadarUnit,
} from "../radarUnitRegistry";

function normalizeRecord(row, trackId) {
  const normalizedRow = Object.fromEntries(
    Object.entries(row).map(([key, value]) => [normalizeKey(key), value]),
  );
  const value = (key) => {
    const aliases = {
      timestamp: ["timestamp", "datetime", "datetimestamp", "date"],
      time: ["time", "utctime", "utc", "timeutc"],
      recordNumber: ["recordnumber", "recordno", "recordnum", "sequencenumber", "sequence", "seq"],
      range: ["range", "distance", "rangevalue"],
      latitude: ["latitude", "lat"],
      longitude: ["longitude", "lon", "long"],
      height: ["height", "radarheight", "altitude", "alt"],
      azimuth: ["azimuth", "az"],
      elevation: ["elevation", "el"],
      snr: ["snr", "signaltonoise", "signalnoise"],
      rcs: ["rcs", "radarcrosssection"],
      speed: ["speed", "velocity"],
      heading: ["heading", "course"],
      pri: ["pri", "pulserepetitioninterval"],
      prf: ["prf", "pulserepetitionfrequency", "pulsefrequency"],
    };
    const candidates = (aliases[key] || [normalizeKey(key)]).map(normalizeKey);
    const exact = candidates.find(
      (candidate) => normalizedRow[candidate] != null,
    );
    if (exact) return normalizedRow[exact];
    const matchingKey = Object.keys(normalizedRow).find((rowKey) =>
      candidates.some((candidate) => rowKey.startsWith(candidate)),
    );
    return matchingKey ? normalizedRow[matchingKey] : null;
  };
  const number = (key) => {
    const raw = value(key);
    if (
      raw == null ||
      typeof raw === "boolean" ||
      String(raw).trim() === ""
    )
      return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  };
  return {
    trackId,
    recordNumber: value("recordNumber"),
    timestamp: value("timestamp"),
    time: value("time"),
    latitude: number("latitude"),
    longitude: number("longitude"),
    range: number("range"),
    azimuth: number("azimuth"),
    elevation: number("elevation"),
    height: number("height"),
    snr: number("snr"),
    rcs: number("rcs"),
    speed: number("speed"),
    heading: number("heading"),
    pri: number("pri"),
    prf: number("prf"),
    rawData: row,
  };
}

function declaredMetadata(source, rows = []) {
  const keys = [
    "azimuthReference",
    "azimuthRange",
    "azimuthConvention",
    "elevationReference",
    "elevationRange",
    "headingReference",
    "headingRange",
    "coordinateSystem",
  ];
  const metadata = {};
  keys.forEach((key) => {
    const rootEntries = [
      ...Object.entries(source?.metadata || {}),
      ...Object.entries(source || {}),
    ];
    const rootValue = rootEntries.find(
      ([field]) => normalizeKey(field) === normalizeKey(key),
    )?.[1];
    if (rootValue != null && String(rootValue).trim()) {
      metadata[key] = String(rootValue).trim();
      return;
    }
    const normalizedKey = normalizeKey(key);
    const rowValues = rows
      .map((row) => {
        if (!row || typeof row !== "object" || Array.isArray(row)) return "";
        const foundKey = Object.keys(row).find(
          (field) => normalizeKey(field) === normalizedKey,
        );
        return foundKey ? String(row[foundKey]).trim() : "";
      })
      .filter(Boolean);
    if (rowValues.length && rowValues.every((value) => value === rowValues[0]))
      metadata[key] = rowValues[0];
  });
  return metadata;
}

export async function parseRadarTrackFile(file) {
  const text = await file.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    if (/^\s*[{[]/.test(text)) throw new Error(`Radar JSON could not be parsed: ${error.message}`);
  }
  if (parsed !== undefined) {
    const rows = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.records)
        ? parsed.records
        : Array.isArray(parsed?.tracks)
          ? parsed.tracks.flatMap((track) =>
              (track.records || []).map((record) => ({
                ...record,
                trackId: record.trackId ?? track.trackId ?? track.id,
              })),
            )
          : null;
    if (!Array.isArray(rows))
      throw new Error("JSON must contain an array of records");
    const declaredUnits = {
      ...(parsed?.metadata?.units || {}),
      ...(parsed?.units || {}),
    };
    if (!declaredUnits.range && (parsed?.rangeUnit || parsed?.metadata?.rangeUnit))
      declaredUnits.range = parsed.rangeUnit || parsed.metadata.rangeUnit;
    const units = normalizeUnits(declaredUnits, []);
    return {
      ...normalizeRows(rows),
      units,
      rangeUnit: units.range || null,
      metadata: declaredMetadata(parsed, rows),
    };
  } else {
    const lines = text.split(/\r?\n/).filter(Boolean);
    if (lines.length < 2)
      throw new Error("Unsupported radar format. Supply CSV or JSON records.");
    const delimiter = detectDelimiter(lines[0]);
    const headers = parseDelimitedLine(lines[0], delimiter).map((header) =>
      header.trim().replace(/^\uFEFF/, ""),
    );
    const units = normalizeUnits(null, headers);
    const rows = lines
      .slice(1)
      .map((line) =>
        Object.fromEntries(
          parseDelimitedLine(line, delimiter).map((value, index) => [
            headers[index],
            value.trim(),
          ]),
        ),
      );
    return {
      ...normalizeRows(rows),
      units,
      rangeUnit: units.range || null,
      metadata: declaredMetadata(null, rows),
    };
  }
}

function normalizeUnits(declaredUnits, headers) {
  const fieldAliases = {
    range: ["range", "distance"],
    latitude: ["latitude", "lat"],
    longitude: ["longitude", "lon", "long"],
    azimuth: ["azimuth"],
    elevation: ["elevation"],
    height: ["height", "altitude", "radar height"],
    snr: ["snr", "signal to noise"],
    rcs: ["rcs", "radar cross section"],
    speed: ["speed", "velocity", "radial velocity"],
    heading: ["heading"],
    pri: ["pri", "pulse repetition interval"],
    prf: ["prf", "pulse repetition frequency", "pulse frequency"],
  };
  const units = {};
  const declared = Object.fromEntries(
    Object.entries(declaredUnits || {}).map(([field, unit]) => [
      normalizeKey(field),
      unit,
    ]),
  );
  const headerUnits = detectRadarUnitsFromCsvHeaders(headers);
  Object.entries(fieldAliases).forEach(([field, aliases]) => {
    const declaredUnitKeys = [
      field,
      `${field} unit`,
      ...aliases,
      ...aliases.map((alias) => `${alias} unit`),
    ].map(normalizeKey);
    let rawUnit = declaredUnitKeys
      .map((key) => declared[key])
      .find((unit) => unit != null && String(unit).trim() !== "");
    if (!rawUnit) rawUnit = headerUnits[field];
    if (!rawUnit) return;
    units[field] = normalizeRadarUnit(field, rawUnit);
  });
  return units;
}

function normalizeRows(rows) {
  const groups = new Map();
  let missingTrackIdCount = 0;
  let invalidRecordCount = 0;
  rows.forEach((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      invalidRecordCount++;
      return;
    }
    const normalizedRow = Object.fromEntries(
      Object.entries(row).map(([key, value]) => [normalizeKey(key), value]),
    );
    const rawTrackId = String(
      normalizedRow.trackid ??
        normalizedRow.track ??
        normalizedRow.tracknumber ??
        normalizedRow.trackno ??
        normalizedRow.id ??
        "",
    ).trim();
    if (!rawTrackId) {
      missingTrackIdCount++;
      return;
    }
    const groupKey = rawTrackId;
    const trackId = rawTrackId;
    if (!groups.has(groupKey)) groups.set(groupKey, { trackId, records: [] });
    groups.get(groupKey).records.push(normalizeRecord(row, trackId));
  });
  return { tracks: [...groups.values()], missingTrackIdCount, invalidRecordCount };
}

function normalizeKey(key) {
  return String(key)
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function detectDelimiter(line) {
  const candidates = [",", "\t", ";"];
  return candidates.reduce(
    (best, candidate) =>
      line.split(candidate).length > line.split(best).length ? candidate : best,
    ",",
  );
}

function parseDelimitedLine(line, delimiter) {
  const values = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && line[index + 1] === '"' && quoted) {
      value += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === delimiter && !quoted) {
      values.push(value);
      value = "";
    } else {
      value += character;
    }
  }
  values.push(value);
  return values;
}

export function createDemoRadarTracks() {
  return [
    {
      trackId: "DEMO-001",
      records: Array.from({ length: 12 }, (_, index) => ({
        trackId: "DEMO-001",
        timestamp: `2026-08-24T10:00:${String(index).padStart(2, "0")}Z`,
        time: `10:00:${String(index).padStart(2, "0")}`,
        range: 4 + index * 0.2,
        azimuth: 12 + index,
        elevation: 3 + index * 0.1,
        height: 80 + index,
        snr: 20 + index * 0.4,
        rcs: 5 + index * 0.1,
        speed: 100 + index,
        heading: 90 + index,
        pri: 1.2,
      })),
    },
  ];
}
