import {
  getRadarUnitInfo,
  getRadarUnitWarning,
} from "./radarUnitRegistry";

const graphRequirements = {
  timeVsRange: { x: "Elapsed Time", gpsY: "Range", radarY: "Range" },
  timeVsAzimuth: { x: "Elapsed Time", gpsY: "Azimuth", radarY: "Azimuth" },
  timeVsElevation: {
    x: "Elapsed Time",
    gpsY: "Elevation",
    radarY: "Elevation",
  },
  timeVsHeight: {
    x: "Elapsed Time",
    radarY: "Radar Height",
    y: "Radar Height",
  },
  timeVsAltitude: {
    x: "Elapsed Time",
    gpsY: "Altitude",
    y: "Altitude",
  },
  timeVsAltitude: {
    x: "Elapsed Time",
    gpsY: "Altitude",
  },
  timeVsEast: { x: "Elapsed Time", gpsY: "East" },
  timeVsNorth: { x: "Elapsed Time", gpsY: "North" },
  timeVsUp: { x: "Elapsed Time", gpsY: "Up" },
  timeVsSnr: { x: "Elapsed Time", gpsY: "SNR", radarY: "SNR" },
  timeVsRcs: { x: "Elapsed Time", gpsY: "RCS", radarY: "RCS" },
  timeVsSpeed: { x: "Elapsed Time", gpsY: "Speed", radarY: "Speed" },
  timeVsHeading: { x: "Elapsed Time", gpsY: "Heading", radarY: "Heading" },
  rangeVsElevation: { x: "Range", gpsY: "Elevation", radarY: "Elevation" },
  rangeVsAzimuth: { x: "Range", gpsY: "Azimuth", radarY: "Azimuth" },
  rangeVsHeight: { x: "Range", radarY: "Radar Height" },
  rangeVsSnr: { x: "Range", gpsY: "SNR", radarY: "SNR" },
  rangeVsRcs: { x: "Range", gpsY: "RCS", radarY: "RCS" },
  pri: { x: "Elapsed Time", gpsY: "PRI", radarY: "PRI" },
  timeVsPrf: { x: "Elapsed Time", gpsY: "PRF", radarY: "PRF" },
};

const gpsFields = {
  Timestamp: ["timestamp"],
  "Elapsed Time": ["elapsedSeconds", "elapsedTime"],
  Latitude: ["latitude"],
  Longitude: ["longitude"],
  Altitude: ["altitude"],
  East: ["east"],
  North: ["north"],
  Up: ["up"],
  Range: ["rangeKm", "range"],
  Azimuth: ["azimuth"],
  Elevation: ["elevation"],
  SNR: ["snr"],
  RCS: ["rcs"],
  Speed: ["speed"],
  Heading: ["heading"],
  PRI: ["pri"],
  PRF: ["prf"],
};

const radarFields = {
  Timestamp: ["timestamp"],
  "Elapsed Time": ["time"],
  "Track ID": ["trackId"],
  Latitude: ["latitude"],
  Longitude: ["longitude"],
  Range: ["range"],
  Azimuth: ["azimuth"],
  Elevation: ["elevation"],
  "Radar Height": ["height"],
  SNR: ["snr"],
  RCS: ["rcs"],
  Speed: ["speed"],
  Heading: ["heading"],
  PRI: ["pri"],
  PRF: ["prf"],
};

function isValidValue(value) {
  return (
    value !== null &&
    value !== undefined &&
    String(value).trim() !== "" &&
    Number.isFinite(Number(value))
  );
}

function hasValue(records, fields) {
  return records.some((record) =>
    fields.some((field) => isValidValue(record[field])),
  );
}

function hasTimestamp(records) {
  return records.some(
    (record) =>
      typeof record.timestamp === "string" &&
      Number.isFinite(Date.parse(record.timestamp)),
  );
}

function recordsForSource(dataset, source) {
  if (source === "gps") return dataset.gpsRecords;
  return dataset.radarTracks.flatMap((track) =>
    track.records.map((record) => ({ ...record, trackId: track.trackId })),
  );
}

function parameterIsAvailable(dataset, source, parameter) {
  const records = recordsForSource(dataset, source);
  return getAvailableParameters(records, source).includes(parameter);
}

function recordHasParameter(record, source, parameter) {
  if (parameter === "Timestamp")
    return typeof record.timestamp === "string" &&
      Number.isFinite(Date.parse(record.timestamp));
  if (parameter === "Elapsed Time") {
    const timeFields = (source === "gps" ? gpsFields : radarFields)[parameter];
    return (
      Number.isFinite(Date.parse(record.timestamp)) ||
      hasValue([record], timeFields || [])
    );
  }
  const fields = (source === "gps" ? gpsFields : radarFields)[parameter];
  return fields ? hasValue([record], fields) : false;
}

function sourceLabel(source) {
  return source === "gps" ? "GPS" : "Radar";
}

export function getDatasetByMode(mode, gpsRecords, radarTracks) {
  const sources =
    mode === "GPS_ONLY"
      ? ["gps"]
      : mode === "RADAR_ONLY"
        ? ["radar"]
        : ["gps", "radar"];
  return {
    mode,
    sources,
    gpsRecords: sources.includes("gps") ? gpsRecords : [],
    radarTracks: sources.includes("radar") ? radarTracks : [],
  };
}

export function getAvailableParameters(records, source = "gps") {
  const fields = source === "gps" ? gpsFields : radarFields;
  const available = [];
  Object.entries(fields).forEach(([parameter, candidates]) => {
    if (
      parameter === "Timestamp"
        ? hasTimestamp(records)
        : parameter === "Elapsed Time" && hasTimestamp(records)
          ? true
          : hasValue(records, candidates)
    )
      available.push(parameter);
  });
  return available;
}

export function validateGraphRequirements(optionId, dataset) {
  const requirement = graphRequirements[optionId];
  if (!requirement)
    return {
      supported: false,
      missing: [{ parameter: "Graph", source: "selected" }],
    };

  const missing = [];
  let hasSupportedSource = false;
  let validSourceCount = 0;
  dataset.sources.forEach((source) => {
    const yParameter = requirement[`${source}Y`];
    if (!yParameter) {
      missing.push({
        parameter:
          requirement.y ||
          requirement.gpsY ||
          requirement.radarY ||
          "Required parameter",
        source,
      });
      return;
    }
    const xAvailable = parameterIsAvailable(dataset, source, requirement.x);
    const yAvailable = parameterIsAvailable(dataset, source, yParameter);
    const records = recordsForSource(dataset, source);
    const hasValidPair = records.some(
      (record) =>
        recordHasParameter(record, source, requirement.x) &&
        recordHasParameter(record, source, yParameter),
    );
    if (hasValidPair) {
      hasSupportedSource = true;
      validSourceCount += 1;
    }
    if (!xAvailable)
      missing.push({ parameter: requirement.x, source });
    if (!yAvailable)
      missing.push({ parameter: yParameter, source });
    if (xAvailable && yAvailable && !hasValidPair)
      missing.push({
        parameter: `valid ${requirement.x}/${yParameter} record pairs`,
        source,
      });
  });
  const supported =
    dataset.mode === "GPS_RADAR_COMBINED"
      ? dataset.sources.length > 0 &&
        validSourceCount === dataset.sources.length
      : hasSupportedSource;
  return { supported, missing };
}

export function validateSelectedParameters(selectedOptions, dataset) {
  const supportedOptions = [];
  const missing = [];
  selectedOptions.forEach(([optionId]) => {
    const validation = validateGraphRequirements(optionId, dataset);
    if (validation.supported) supportedOptions.push(optionId);
    validation.missing.forEach((item) => {
      const key = `${item.source}:${item.parameter}`;
      if (!missing.some((current) => `${current.source}:${current.parameter}` === key))
        missing.push(item);
    });
  });
  return { supportedOptions, missing };
}

export function generateMissingParameterWarnings(missing) {
  return missing.map(
    ({ parameter, source }) =>
      `${parameter}: Not available in extracted ${sourceLabel(source)} dataset.`,
  );
}

export function getUnknownUnitWarnings(
  options,
  units,
  rangeUnit,
  radarTracks,
  mode,
) {
  if (!radarTracks.length) return [];

  const selectedIds = new Set(options.map(([id]) => id));
  const requiredUnits = [
    ["range", ["timeVsRange", "rangeVsElevation", "rangeVsAzimuth", "rangeVsHeight", "rangeVsSnr", "rangeVsRcs"]],
    ["azimuth", ["timeVsAzimuth", "rangeVsAzimuth"]],
    ["elevation", ["timeVsElevation", "rangeVsElevation"]],
    ["height", ["timeVsHeight", "rangeVsHeight"]],
    ["snr", ["timeVsSnr", "rangeVsSnr"]],
    ["rcs", ["timeVsRcs", "rangeVsRcs"]],
    ["speed", ["timeVsSpeed"]],
    ["heading", ["timeVsHeading"]],
    ["pri", ["pri"]],
    ["prf", ["timeVsPrf"]],
  ];

  return requiredUnits.flatMap(([field, optionIds]) => {
    if (!optionIds.some((id) => selectedIds.has(id))) return [];
    const unit = field === "range" ? rangeUnit || units[field] : units[field];
    const warning = getRadarUnitWarning(field, unit);
    if (!warning) return [];
    const info = getRadarUnitInfo(field, unit);
    return [
      mode === "GPS_RADAR_COMBINED" && info.configured
        ? `${warning} Radar values are excluded from combined plots.`
        : warning,
    ];
  });
}

