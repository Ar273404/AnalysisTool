import { getRadarUnitInfo } from "../radarUnitRegistry";

const recordFields = [
  {
    key: "recordNumber",
    label: "Record Number",
    aliases: ["recordno", "recordnum", "sequencenumber", "sequence", "seq"],
  },
  { key: "timestamp", label: "Timestamp", aliases: ["datetime", "datetimestamp", "date"] },
  { key: "time", label: "Time", aliases: ["utctime", "utc", "timeutc"] },
  { key: "range", label: "Range", aliases: ["distance", "rangevalue"] },
  { key: "azimuth", label: "Azimuth", aliases: ["az"] },
  { key: "elevation", label: "Elevation", aliases: ["el"] },
  { key: "height", label: "Height", aliases: ["radarheight", "altitude", "alt"] },
  { key: "snr", label: "SNR", aliases: ["signaltonoise", "signalnoise"] },
  { key: "speed", label: "Speed", aliases: ["velocity"] },
  { key: "heading", label: "Heading", aliases: ["course"] },
  { key: "rcs", label: "RCS", aliases: ["radarcrosssection"] },
  { key: "pri", label: "PRI", aliases: ["pulserepetitioninterval"] },
  { key: "prf", label: "PRF", aliases: ["pulserepetitionfrequency", "pulsefrequency"] },
  { key: "latitude", label: "Latitude", aliases: ["lat"] },
  { key: "longitude", label: "Longitude", aliases: ["lon", "long"] },
];

const fieldByAlias = new Map(
  recordFields.flatMap((field) =>
    [field.key, ...field.aliases].map((alias) => [
      normalizeKey(alias),
      field,
    ]),
  ),
);
["trackid", "track", "tracknumber", "trackno", "id", "rawdata"].forEach(
  (key) => fieldByAlias.set(normalizeKey(key), null),
);

function normalizeKey(value) {
  return String(value)
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function textValue(value) {
  if (value == null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function csvCell(value) {
  return `"${textValue(value).replace(/"/g, '""')}"`;
}

function availableFields(tracks, units) {
  const records = tracks.flatMap((track) => track.records || []);
  const standardFields = recordFields.filter((field) =>
    field.key === "timestamp" ||
    records.some((record) => record[field.key] != null),
  );
  const extraFields = [];
  const seenExtraFields = new Set();
  records.forEach((record) => {
    const recordKeys = [
      ...Object.keys(record),
      ...Object.keys(record.rawData || {}),
    ];
    recordKeys.forEach((key) => {
      const normalized = normalizeKey(key);
      if (fieldByAlias.has(normalized) || seenExtraFields.has(normalized))
        return;
      seenExtraFields.add(normalized);
      extraFields.push({ key, normalized });
    });
  });
  const headers = [
    { key: "trackId", label: "Track ID" },
    ...standardFields.map((field) => {
      const unit = getRadarUnitInfo(field.key, units[field.key]).sourceLabel;
      return {
        key: field.key,
        label: unit ? `${field.label} (${unit})` : field.label,
      };
    }),
    ...extraFields.map((field) => ({
      key: `raw:${field.normalized}`,
      label: field.key,
    })),
  ];
  return { headers, extraFields };
}

function getRecordValue(record, header, extraFields) {
  if (!header.key.startsWith("raw:")) return record[header.key];
  const normalized = header.key.slice("raw:".length);
  const field = extraFields.find((entry) => entry.normalized === normalized);
  if (!field) return "";
  const sourceKey = Object.keys(record.rawData || {}).find(
    (key) => normalizeKey(key) === field.normalized,
  );
  if (sourceKey) return record.rawData[sourceKey];
  const recordKey = Object.keys(record).find(
    (key) => normalizeKey(key) === field.normalized,
  );
  return recordKey ? record[recordKey] : "";
}

export function radarTracksToCsv(tracks, units = {}) {
  if (!Array.isArray(tracks) || tracks.length === 0)
    throw new Error("Select at least one Radar track to export.");
  if (tracks.some((track) => !Array.isArray(track.records)))
    throw new Error("A selected Radar track has invalid records.");

  const { headers, extraFields } = availableFields(tracks, units);
  const rows = [headers.map((header) => csvCell(header.label)).join(",")];
  tracks.forEach((track) => {
    track.records.forEach((record) => {
      rows.push(
        headers
          .map((header) =>
            csvCell(
              header.key === "trackId"
                ? track.trackId
                : getRecordValue(record, header, extraFields),
            ),
          )
          .join(","),
      );
    });
  });

  return rows.join("\r\n");
}
