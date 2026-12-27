import {
  geodeticToECEF,
  radarPolarToGeodetic,
} from "./gps/gpsCalculationService";
import {
  convertRadarValue,
  getRadarAxisLabel,
  getRadarUnitInfo,
} from "./radarUnitRegistry";
import { GPS_PLOT_DATASET_METADATA } from "./gps/gpsPlotDatasetService";

function timestampMilliseconds(record) {
  if (record?.timestampIsAbsolute === false)
    return Number.isFinite(record.relativeMilliseconds) ? record.relativeMilliseconds : null;
  const timestamp = record?.timestamp;
  if (typeof timestamp !== "string") return null;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/i.exec(
      timestamp.trim(),
    );
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , zone] =
    match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return null;
  if (zone.toUpperCase() !== "Z") {
    const [zoneHour, zoneMinute] = zone.slice(1).split(":").length === 2
      ? zone.slice(1).split(":").map(Number)
      : [Number(zone.slice(1, 3)), Number(zone.slice(3, 5))];
    if (zoneHour > 23 || zoneMinute > 59) return null;
  }
  const milliseconds = Date.parse(timestamp);
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

function comparableGpsTimestamp(record) {
  if (record?.timestampIsAbsolute === false) return null;
  if (["CSV", "JSON", "GPX"].includes(record?.sourceFormat) &&
      typeof record.time === "string" &&
      !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(record.time.trim()))
    return null;
  return timestampMilliseconds(record);
}

export function assessTimeAlignment(gpsRecords, radarTracks) {
  const bounds = (times) => times.reduce(
    (range, time) => time === null ? range : {
      start: Math.min(range.start, time),
      end: Math.max(range.end, time),
    },
    { start: Infinity, end: -Infinity },
  );
  const gps = bounds(gpsRecords.map(comparableGpsTimestamp));
  const radar = radarTracks.map((track) =>
    bounds(track.records.map((record) =>
      record?.timestampIsAbsolute === false ? null : timestampMilliseconds(record))),
  ).filter((range) => Number.isFinite(range.start));
  if (!Number.isFinite(gps.start) || !radar.length)
    return { status: "unavailable" };
  const overlaps = radar.filter((range) => range.start <= gps.end && gps.start <= range.end);
  if (!overlaps.length) return { status: "no-overlap" };
  const radarStart = radar.reduce((start, range) => Math.min(start, range.start), Infinity);
  const radarEnd = radar.reduce((end, range) => Math.max(end, range.end), -Infinity);
  return {
    status: gps.start === radarStart && gps.end === radarEnd &&
      overlaps.length === radar.length ? "overlap" : "partial",
  };
}

export function matchTimestamps(gpsRecords, radarTracks, toleranceMs = TIMESTAMP_MATCHING_TOLERANCE_MS) {
  const gpsTimestamps = gpsRecords
    .map((record, index) => ({
      index,
      ms: comparableGpsTimestamp(record),
      record,
    }))
    .filter((item) => item.ms !== null);

  const radarTimestamps = radarTracks.flatMap((track) =>
    track.records
      .map((record, recordIndex) => ({
        trackId: track.trackId,
        recordIndex,
        ms: timestampMilliseconds(record),
        record,
      }))
      .filter((item) => item.ms !== null),
  );

  if (!gpsTimestamps.length || !radarTimestamps.length) {
    return {
      matches: [],
      unmatchedGps: gpsRecords.length,
      unmatchedRadar: radarTimestamps.length,
      totalGps: gpsRecords.length,
      totalRadar: radarTimestamps.length,
      matchedCount: 0,
      matchingPercentage: 0,
    };
  }

  const matches = [];
  const matchedGpsIndices = new Set();
  const matchedRadarIndices = new Set();

  // For each GPS record, find radar records within tolerance
  gpsTimestamps.forEach((gps) => {
    const candidates = radarTimestamps.filter((radar) =>
      Math.abs(radar.ms - gps.ms) <= toleranceMs,
    );

    if (candidates.length > 0) {
      // Match with the closest radar record
      const closest = candidates.reduce((best, current) =>
        Math.abs(current.ms - gps.ms) < Math.abs(best.ms - gps.ms) ? current : best,
      );

      matches.push({
        gpsIndex: gps.index,
        gpsTimestamp: gps.ms,
        radarTrackId: closest.trackId,
        radarRecordIndex: closest.recordIndex,
        radarTimestamp: closest.ms,
        timeDiffMs: Math.abs(closest.ms - gps.ms),
      });

      matchedGpsIndices.add(gps.index);
      // Don't mark radar as matched yet - allow many-to-one for different GPS records
    }
  });

  // Count unique matched radar records
  const uniqueRadarMatches = new Set(matches.map((m) => `${m.radarTrackId}:${m.radarRecordIndex}`));
  const matchedCount = matches.length;

  return {
    matches,
    unmatchedGps: gpsRecords.length - matchedGpsIndices.size,
    unmatchedRadar: radarTimestamps.length - uniqueRadarMatches.size,
    totalGps: gpsRecords.length,
    totalRadar: radarTimestamps.length,
    matchedCount,
    matchingPercentage: gpsRecords.length > 0 ? (matchedGpsIndices.size / gpsRecords.length) * 100 : 0,
  };
}

function timeAlignmentWarning(alignment) {
  if (alignment.status === "unavailable")
    return "GPS/Radar time alignment is unavailable: a source lacks unambiguous dated timestamps with a time zone.";
  if (alignment.status === "no-overlap")
    return "GPS and Radar time ranges do not overlap; the sources are not temporally aligned.";
  if (alignment.status === "partial")
    return "GPS and Radar time ranges overlap only partially. Timestamps are within range but not necessarily synchronized.";
  // For "overlap" status, provide synchronization and matching statistics
  return null; // Will be replaced with actual matching statistics
}

function normalizedConvention(value) {
  const normalized = typeof value === "string"
    ? value.trim().toLowerCase().replace(/[^a-z0-9]/g, "")
    : "";
  if (["wgs84", "epsg4326"].includes(normalized)) return "wgs84";
  return normalized;
}

function areCoordinateSystemsCompatible(gpsMetadata, radarMetadata) {
  const gpsSystem = normalizedConvention(gpsMetadata?.coordinateSystem);
  const radarSystem = normalizedConvention(radarMetadata?.coordinateSystem);
  return Boolean(gpsSystem && radarSystem && gpsSystem === radarSystem);
}

export function areAzimuthReferencesCompatible(
  gpsMetadata,
  radarMetadata,
) {
  const gpsReference = normalizedConvention(gpsMetadata?.azimuthReference);
  const radarReference = normalizedConvention(radarMetadata?.azimuthReference);
  return Boolean(
    gpsReference &&
    radarReference &&
    gpsReference === radarReference &&
    areCoordinateSystemsCompatible(gpsMetadata, radarMetadata),
  );
}

function areAngularReferencesCompatible(field, gpsMetadata, radarMetadata) {
  const referenceFields = {
    azimuth: "azimuthReference",
    elevation: "elevationReference",
    heading: "headingReference",
  };
  const referenceField = referenceFields[field];
  if (!referenceField) return true;

  // For azimuth and elevation, use confirmed conventions as fallback
  if (field === "azimuth") {
    const confirmedNormalized = normalizedConvention(CONFIRMED_RADAR_AZIMUTH_METADATA.azimuthReference);
    const gpsReference = normalizedConvention(gpsMetadata?.[referenceField]);
    const radarReference = normalizedConvention(radarMetadata?.[referenceField]);

    // Use confirmed convention as fallback
    const effectiveGpsReference = gpsReference || confirmedNormalized;
    const effectiveRadarReference = radarReference || confirmedNormalized;

    if (
      !effectiveGpsReference ||
      !effectiveRadarReference ||
      effectiveGpsReference !== effectiveRadarReference
    )
      return false;

    // Check angular range compatibility
    const rangeField = `${field}Range`;
    const confirmedRange = normalizeAngularRange(CONFIRMED_RADAR_AZIMUTH_METADATA.azimuthRange);
    const gpsRange = normalizeAngularRange(gpsMetadata?.[rangeField]) || confirmedRange;
    const radarRange = normalizeAngularRange(radarMetadata?.[rangeField]) || confirmedRange;

    if (gpsRange !== "unknown" && radarRange !== "unknown")
      return gpsRange === radarRange;
    return true;
  }

  // For elevation, also use a permissive approach since GPS and Radar elevation are both relative to horizontal plane
  if (field === "elevation") {
    const gpsReference = normalizedConvention(gpsMetadata?.[referenceField]);
    const radarReference = normalizedConvention(radarMetadata?.[referenceField]);

    // Both GPS and Radar elevation are typically relative to horizontal plane
    // Allow compatibility if either has the reference or both are unspecified
    if (gpsReference && radarReference && gpsReference !== radarReference)
      return false;
    // If neither has an explicit reference, they're both implicitly compatible (both horizontal plane reference)
    return true;
  }

  // For heading, use confirmed conventions for target course compatibility
  if (field === "heading") {
    const confirmedNormalized = normalizedConvention(CONFIRMED_HEADING_METADATA.headingReference);
    const gpsReference = normalizedConvention(gpsMetadata?.[referenceField]);
    const radarReference = normalizedConvention(radarMetadata?.[referenceField]);

    // GPS: Course over ground (direction of motion)
    // Radar: Target course (direction of motion)
    // Both can use same reference (True North, clockwise, 0-360)
    const effectiveGpsReference = gpsReference || confirmedNormalized;
    const effectiveRadarReference = radarReference || confirmedNormalized;

    if (
      !effectiveGpsReference ||
      !effectiveRadarReference ||
      effectiveGpsReference !== effectiveRadarReference
    )
      return false;

    // Check angular range compatibility
    const rangeField = `${field}Range`;
    const confirmedRange = normalizeAngularRange(CONFIRMED_HEADING_METADATA.headingRange);
    const gpsRange = normalizeAngularRange(gpsMetadata?.[rangeField]) || confirmedRange;
    const radarRange = normalizeAngularRange(radarMetadata?.[rangeField]) || confirmedRange;

    if (gpsRange !== "unknown" && radarRange !== "unknown")
      return gpsRange === radarRange;
    return true;
  }

  // For any other angular fields, use the original logic
  const gpsReference = normalizedConvention(gpsMetadata?.[referenceField]);
  const radarReference = normalizedConvention(radarMetadata?.[referenceField]);
  if (
    !gpsReference ||
    !radarReference ||
    gpsReference !== radarReference ||
    !areCoordinateSystemsCompatible(gpsMetadata, radarMetadata)
  )
    return false;
  const rangeField = `${field}Range`;
  const gpsRange = normalizeAngularRange(gpsMetadata?.[rangeField]);
  const radarRange = normalizeAngularRange(radarMetadata?.[rangeField]);
  if (gpsRange || radarRange)
    return Boolean(
      gpsRange &&
      radarRange &&
      gpsRange !== "unknown" && gpsRange === radarRange,
    );
  return true;
}

function normalizeAngularRange(value) {
  const text = String(value ?? "").trim().toLowerCase().replace(/−/g, "-");
  if (!text) return null;
  if (/^0\s*-\s*360$/.test(text)) return "0to360";
  const values = text.match(/[+-]?\d+(?:\.\d+)?/g)?.map(Number) || [];
  if (values.length >= 2 && values[0] === 0 && values[1] === 360)
    return "0to360";
  if (values.length >= 2 && values[0] === -180 && values[1] === 180)
    return "minus180to180";
  return "unknown";
}

export const CONFIRMED_RADAR_AZIMUTH_METADATA = {
  azimuthReference: "TRUE_NORTH_CLOCKWISE",
  azimuthRange: "0-360",
};

export const CONFIRMED_HEADING_METADATA = {
  headingReference: "TRUE_NORTH_CLOCKWISE",
  headingRange: "0-360",
  headingSemantics: "TARGET_COURSE",
};

export const TIMESTAMP_MATCHING_TOLERANCE_MS = 500;

export function toUnsignedAzimuth(value) {
  return ((value % 360) + 360) % 360;
}

function finiteValue(value) {
  const number = Number(value);
  return value !== null &&
    value !== undefined &&
    String(value).trim() !== "" &&
    Number.isFinite(number)
    ? number
    : null;
}

function radarDisplayValue(record, field, units, hasGpsData, sourceUnit) {
  const rawValue = finiteValue(record[field]);
  if (rawValue === null) return null;
  const unit = sourceUnit || units[field];
  const converted = convertRadarValue(field, rawValue, unit);
  if (converted !== null) return converted;
  return hasGpsData ? null : rawValue;
}

function getPlotDefinition(id) {
  const definitions = {
    timeVsRange: {
      title: "Time vs Range",
      xLabel: "Elapsed Time (s)",
      yLabel: "Range (km)",
      yParameter: "Range",
      yUnitField: "range",
      timeBased: true,
      angle: false,
      offsetY: "range",
      gpsValue: (record) => finiteValue(record.rangeKm),
      radarValue: (record, units, hasGpsData, unit) =>
        radarDisplayValue(record, "range", units, hasGpsData, unit),
    },
    timeVsAzimuth: {
      title: "Time vs Azimuth",
      xLabel: "Elapsed Time (s)",
      yLabel: "Azimuth (deg)",
      yParameter: "Azimuth",
      yUnitField: "azimuth",
      timeBased: true,
      angle: true,
      offsetY: "azimuth",
      gpsValue: (record) => finiteValue(record.azimuth),
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "azimuth", units, hasGpsData),
    },
    timeVsElevation: {
      title: "Time vs Elevation",
      xLabel: "Elapsed Time (s)",
      yLabel: "Elevation (deg)",
      yParameter: "Elevation",
      yUnitField: "elevation",
      timeBased: true,
      angle: false,
      offsetY: "elevation",
      gpsValue: (record) => finiteValue(record.elevation),
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "elevation", units, hasGpsData),
    },
    timeVsHeight: {
      title: "Time vs Radar Height",
      xLabel: "Elapsed Time (s)",
      yLabel: "Radar Height (m)",
      yParameter: "Radar Height",
      yUnitField: "height",
      timeBased: true,
      angle: false,
      gpsTitle: "Time vs Height",
      gpsYLabel: "Height / Altitude MSL (m)",
      gpsValue: (record) => finiteValue(record.altitude),
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "height", units, hasGpsData),
    },
    timeVsAltitude: {
      title: "Time vs GPS Altitude",
      xLabel: "Elapsed Time (s)",
      yLabel: "GPS Altitude (m)",
      yParameter: "GPS Altitude",
      timeBased: true,
      gpsValue: (record) => finiteValue(record.altitude),
    },
    timeVsSnr: {
      title: "Time vs SNR",
      xLabel: "Elapsed Time (s)",
      yLabel: "SNR (dB)",
      yParameter: "SNR",
      yUnitField: "snr",
      timeBased: true,
      gpsValue: (record) => finiteValue(record.snr),
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "snr", units, hasGpsData),
    },
    timeVsRcs: {
      title: "Time vs RCS",
      xLabel: "Elapsed Time (s)",
      yLabel: "RCS (dBsm)",
      yParameter: "RCS",
      yUnitField: "rcs",
      timeBased: true,
      gpsValue: (record) => finiteValue(record.rcs),
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "rcs", units, hasGpsData),
    },
    timeVsSpeed: {
      title: "Time vs Speed",
      xLabel: "Elapsed Time (s)",
      yLabel: "Speed (m/s)",
      yParameter: "Speed",
      yUnitField: "speed",
      timeBased: true,
      gpsValue: (record) => finiteValue(record.speed),
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "speed", units, hasGpsData),
    },
    timeVsHeading: {
      title: "Time vs Heading",
      xLabel: "Elapsed Time (s)",
      yLabel: "Heading (deg)",
      yParameter: "Heading",
      yUnitField: "heading",
      timeBased: true,
      angle: true,
      gpsValue: (record) => finiteValue(record.heading),
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "heading", units, hasGpsData),
    },
    rangeVsElevation: {
      title: "Range vs Elevation",
      xLabel: "Range (km)",
      yLabel: "Elevation (deg)",
      xParameter: "Range",
      xUnitField: "range",
      yParameter: "Elevation",
      yUnitField: "elevation",
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "elevation", units, hasGpsData),
      gpsValue: (record) => finiteValue(record.elevation),
      gpsX: (record) => finiteValue(record.rangeKm),
      radarX: (record, unit, hasGpsData) =>
        radarDisplayValue(record, "range", { range: unit }, hasGpsData),
      offsetX: "range",
      offsetY: "elevation",
    },
    rangeVsAzimuth: {
      title: "Range vs Azimuth",
      xLabel: "Range (km)",
      yLabel: "Azimuth (deg)",
      xParameter: "Range",
      xUnitField: "range",
      yParameter: "Azimuth",
      yUnitField: "azimuth",
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "azimuth", units, hasGpsData),
      gpsValue: (record) => finiteValue(record.azimuth),
      gpsX: (record) => finiteValue(record.rangeKm),
      radarX: (record, unit, hasGpsData) =>
        radarDisplayValue(record, "range", { range: unit }, hasGpsData),
      offsetX: "range",
      offsetY: "azimuth",
    },
    rangeVsHeight: {
      title: "Range vs Height",
      xLabel: "Range (km)",
      yLabel: "Height (m)",
      xParameter: "Range",
      xUnitField: "range",
      yParameter: "Height",
      yUnitField: "height",
      gpsYLabel: "Height / Altitude MSL (m)",
      gpsValue: (record) => finiteValue(record.altitude),
      gpsX: (record) => finiteValue(record.rangeKm),
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "height", units, hasGpsData),
      radarX: (record, unit, hasGpsData) =>
        radarDisplayValue(record, "range", { range: unit }, hasGpsData),
      offsetX: "range",
    },
    rangeVsSnr: {
      title: "Range vs SNR",
      xLabel: "Range (km)",
      yLabel: "SNR (dB)",
      xParameter: "Range",
      xUnitField: "range",
      yParameter: "SNR",
      yUnitField: "snr",
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "snr", units, hasGpsData),
      gpsValue: (record) => finiteValue(record.snr),
      gpsX: (record) => finiteValue(record.rangeKm),
      radarX: (record, unit, hasGpsData) =>
        radarDisplayValue(record, "range", { range: unit }, hasGpsData),
      offsetX: "range",
    },
  };
  return definitions[id] || null;
}

const gpsSeriesName = (trackId) => (trackId ? `GPS ${trackId}` : "GPS");

function groupByTrack(records) {
  const groups = new Map();
  records.forEach((record) => {
    const name = gpsSeriesName(record.trackId);
    groups.set(name, [...(groups.get(name) || []), record]);
  });
  return groups;
}

function makeSeriesPoints(
  definition,
  gpsRecords,
  radarTracks,
  radarRangeUnit,
  timeOrigin,
  offset,
  radarUnits,
  metadata,
  mode,
  plotMode = "matched",
) {
  const points = [];
  const diagnostics = { sourceRecords: 0, excludedRecords: 0, duplicateTimestamps: 0 };
  const hasGpsData = gpsRecords.length > 0;

  // In independent mode, always include radar angular values
  // In matched mode, check compatibility as before
  const includeRadarAngularValues =
    plotMode === "independent" ||
    !hasGpsData ||
    areAngularReferencesCompatible(
      definition.yUnitField,
      metadata.gpsMetadata,
      metadata.radarMetadata,
    );
  const append = (record, series, source, yValue, xValue, sourceRecordIndex, segment) => {
    if (yValue === null || xValue === null || !Number.isFinite(xValue) || !Number.isFinite(yValue)) return false;
    const timeOffset =
      offset?.enabled && definition.timeBased
        ? finiteValue(offset.time) / 1000
        : 0;
    const xOffset =
      offset?.enabled && definition.offsetX
        ? finiteValue(offset[definition.offsetX])
        : 0;
    const yOffset =
      offset?.enabled && definition.offsetY
        ? finiteValue(offset[definition.offsetY])
        : 0;
    points.push({
      x: xValue + (timeOffset || 0) + (xOffset || 0),
      y: yValue + (yOffset || 0),
      timestamp: record.timestamp || null,
      originalTimestamp: record.rawData?.timestamp ??
        (source === "GPS" ? record.time : null) ?? record.timestamp ?? null,
      utcTimestamp: (() => {
        if (record.timestampIsAbsolute === false) return null;
        const timestamp = timestampMilliseconds(record);
        return timestamp === null ? null : new Date(timestamp).toISOString();
      })(),
      source,
      sourceFile: source === "GPS" ? metadata.gpsFileName || null : metadata.radarFileName || null,
      sourceRecordIndex,
      series,
      segment,
      trackId: record.trackId || null,
      elapsedTime: definition.timeBased ? xValue : null,
      latitude: record.latitude ?? null,
      longitude: record.longitude ?? null,
      altitude: record.altitude ?? null,
      east: record.east ?? null,
      north: record.north ?? null,
      up: record.up ?? null,
      range: record.range ?? null,
      rangeKm: record.rangeKm ?? null,
      azimuth: record.azimuth ?? null,
      elevation: record.elevation ?? null,
      height: record.height ?? null,
      snr: record.snr ?? null,
      rcs: record.rcs ?? null,
      speed: record.speed ?? null,
      heading: record.heading ?? null,
      pri: record.pri ?? null,
      prf: record.prf ?? null,
      recordNumber: record.recordNumber ?? null,
      rawData: record.rawData ?? record,
      units:
        source === "Radar"
          ? {
              ...radarUnits,
              range: radarUnits.range || radarRangeUnit,
            }
          : {},
    });
    return true;
  };

  const addRecords = (records, series, source, getX, getY) => {
    diagnostics.sourceRecords += records.length;
    const ordered = records.map((record, index) => ({ record, index, time: timestampMilliseconds(record) }))
      .sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || a.index - b.index);
    const unknownOrder = ordered.some((item) => item.time === null);
    const seenTimes = new Set();
    let segment = 1;
    let previousValue = null;
    let gap = false;
    for (const { record, index, time } of ordered) {
      if (time !== null) {
        if (seenTimes.has(time)) diagnostics.duplicateTimestamps++;
        seenTimes.add(time);
      }
      const xValue = getX(record, time);
      const yValue = getY(record);
      if (yValue === null || xValue === null || !Number.isFinite(xValue) || !Number.isFinite(yValue)) {
        diagnostics.excludedRecords++;
        gap = true;
        continue;
      }
      if (previousValue !== null && (gap || unknownOrder ||
          (definition.angle && Math.abs(yValue - previousValue) > 180))) segment++;
      append(record, series, source, yValue, xValue, index, segment);
      previousValue = yValue;
      gap = false;
    }
  };

  if (definition.gpsValue) {
    groupByTrack(gpsRecords).forEach((records, series) => {
      addRecords(records, series, "GPS",
        (record, time) => definition.timeBased
          ? time === null
            ? null
            : (time - timeOrigin) / 1000
          : definition.gpsX?.(record) ?? null,
        (record) => definition.gpsValue(record));
    });
  }

  if (definition.radarValue && includeRadarAngularValues) {
    radarTracks.forEach((track) => {
      addRecords(track.records.map((record) => ({ ...record, trackId: track.trackId })), `Radar ${track.trackId}`, "Radar",
        (record, time) => definition.timeBased
          ? time === null
            ? null
            : (time - timeOrigin) / 1000
          : definition.radarX?.(record, radarRangeUnit, hasGpsData) ?? null,
        (record) => definition.radarValue(
          record,
          radarUnits,
          hasGpsData,
          radarRangeUnit,
        ));
    });
  }
  return { points, diagnostics };
}

function makeLineChartData(points) {
  const pointsBySeries = new Map();
  points.forEach((point) => {
    const values = pointsBySeries.get(point.series) || [];
    values.push(point);
    pointsBySeries.set(point.series, values);
  });
  const chartRows = [];
  const seriesNames = [];
  const seriesGroups = {};
  const reservedNames = new Set(pointsBySeries.keys());

  pointsBySeries.forEach((seriesPoints, baseName) => {
    seriesPoints.sort(
      (first, second) =>
        (timestampMilliseconds({ timestamp: first.timestamp }) ?? first.x) -
        (timestampMilliseconds({ timestamp: second.timestamp }) ?? second.x),
    );
    seriesPoints.forEach((point) => {
      let name = point.segment === 1 ? baseName : `${baseName} segment ${point.segment}`;
      if (point.segment !== 1) {
        while (reservedNames.has(name) || (seriesGroups[name] && seriesGroups[name] !== baseName))
          name += " (continued)";
      }
      if (!seriesNames.includes(name)) seriesNames.push(name);
      seriesGroups[name] = baseName;
      chartRows.push({
        x: point.x,
        timestamp: point.timestamp,
        seriesName: name,
        [name]: point.y,
        details: { [name]: point },
      });
    });
  });
  return {
    series: seriesNames,
    seriesGroups,
    data: chartRows.sort((first, second) => first.x - second.x),
  };
}

export function calculatePaddedDomain(values) {
  let min = Infinity;
  let max = -Infinity;
  values.forEach((value) => {
    if (!Number.isFinite(value)) return;
    min = Math.min(min, value);
    max = Math.max(max, value);
  });
  if (min === Infinity) return undefined;
  const span = max - min;
  const scale = Math.max(Math.abs(min), Math.abs(max));
  const padding = span === 0
    ? scale === 0
      ? 1
      : scale * 0.05
    : Number.isFinite(span)
      ? span * 0.04
      : scale * 0.04;
  const safePadding = padding || Number.MIN_VALUE;
  return [
    Number.isFinite(min - safePadding) ? min - safePadding : min,
    Number.isFinite(max + safePadding) ? max + safePadding : max,
  ];
}

export function getBrushXRange(data, selection) {
  if (
    !Array.isArray(data) ||
    !data.length ||
    selection?.startIndex == null ||
    selection?.endIndex == null
  )
    return null;
  const firstIndex = Math.max(
    0,
    Math.min(data.length - 1, Math.floor(selection.startIndex)),
  );
  const lastIndex = Math.max(
    0,
    Math.min(data.length - 1, Math.floor(selection.endIndex)),
  );
  const startIndex = Math.min(firstIndex, lastIndex);
  const endIndex = Math.max(firstIndex, lastIndex);
  const firstX = finiteValue(data[startIndex]?.x);
  const lastX = finiteValue(data[endIndex]?.x);
  if (firstX === null || lastX === null) return null;
  return {
    startIndex,
    endIndex,
    startX: Math.min(firstX, lastX),
    endX: Math.max(firstX, lastX),
  };
}

export function getBrushSelectionForXRange(data, range) {
  if (!Array.isArray(data) || !data.length || !range) return null;
  const points = data
    .map((point, index) => ({ index, x: finiteValue(point?.x) }))
    .filter((point) => point.x !== null)
    .sort((first, second) => first.x - second.x);
  if (!points.length) return null;

  const minX = points[0].x;
  const maxX = points[points.length - 1].x;
  const requestedStart = finiteValue(range.startX);
  const requestedEnd = finiteValue(range.endX);
  if (requestedStart === null || requestedEnd === null) return null;
  let startX = Math.max(minX, Math.min(maxX, Math.min(requestedStart, requestedEnd)));
  let endX = Math.max(minX, Math.min(maxX, Math.max(requestedStart, requestedEnd)));

  let startPoint = points.find((point) => point.x >= startX);
  let endPoint = [...points].reverse().find((point) => point.x <= endX);
  if (!startPoint || !endPoint || startPoint.index > endPoint.index) {
    const midpoint = startX + (endX - startX) / 2;
    const nearest = points.reduce((best, point) =>
      Math.abs(point.x - midpoint) < Math.abs(best.x - midpoint) ? point : best,
    );
    startPoint = nearest;
    endPoint = nearest;
    startX = nearest.x;
    endX = nearest.x;
  }

  return {
    startIndex: Math.min(startPoint.index, endPoint.index),
    endIndex: Math.max(startPoint.index, endPoint.index),
    startX,
    endX,
  };
}

export function isPointInXRange(point, range) {
  const x = finiteValue(point?.x);
  return (
    x !== null &&
    (!range || (x >= range.startX && x <= range.endX))
  );
}

export function findNearestPlotPoint(
  points,
  click,
  plotBounds,
  xDomain,
  yDomain,
) {
  if (
    !Array.isArray(points) ||
    !click ||
    !plotBounds ||
    !Array.isArray(xDomain) ||
    !Array.isArray(yDomain)
  )
    return null;
  const [xStart, xEnd] = xDomain;
  const [yStart, yEnd] = yDomain;
  if (
    ![click.x, click.y, plotBounds.x, plotBounds.y, plotBounds.width, plotBounds.height, xStart, xEnd, yStart, yEnd].every(Number.isFinite) ||
    plotBounds.width <= 0 ||
    plotBounds.height <= 0 ||
    xStart === xEnd ||
    yStart === yEnd
  )
    return null;

  let nearestPoint = null;
  let nearestDistance = Infinity;
  points.forEach((point) => {
    const x = finiteValue(point?.x);
    const y = finiteValue(point?.y);
    if (x === null || y === null) return;
    const pixelX =
      plotBounds.x + ((x - xStart) / (xEnd - xStart)) * plotBounds.width;
    const pixelY =
      plotBounds.y +
      (1 - (y - yStart) / (yEnd - yStart)) * plotBounds.height;
    const distance = (pixelX - click.x) ** 2 + (pixelY - click.y) ** 2;
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestPoint = point;
    }
  });
  return nearestPoint;
}

export function buildSelectedPlots(
  selectedOptions,
  gpsRecords,
  radarTracks,
  radarRangeUnit,
  offset = { enabled: false },
  radarUnits = {},
  mode = "RADAR_ONLY",
  metadata = {},
  plotMode = "matched", // "independent" or "matched"
) {
  const comparingSources = mode === "GPS_RADAR_COMBINED" && gpsRecords.length && radarTracks.some((track) => track.records.length);

  // For independent mode, skip timestamp alignment checks
  const alignment = comparingSources && plotMode === "matched" ? assessTimeAlignment(gpsRecords, radarTracks) : null;
  const timestampMatching = comparingSources && plotMode === "matched" ? matchTimestamps(gpsRecords, radarTracks) : null;

  const relativeGps = comparingSources && plotMode === "matched"
    ? gpsRecords.filter((record) => comparableGpsTimestamp(record) === null)
    : [];
  const timeAlignedGps = relativeGps.length
    ? gpsRecords.filter((record) => comparableGpsTimestamp(record) !== null)
    : gpsRecords;
  const allTimestamps = [
    ...timeAlignedGps.map((record) => timestampMilliseconds(record)),
    ...radarTracks.flatMap((track) =>
      track.records.map((record) => timestampMilliseconds(record)),
    ),
  ].filter((timestamp) => timestamp !== null);
  const timeOrigin = allTimestamps.length
    ? allTimestamps.reduce((earliest, timestamp) =>
        Math.min(earliest, timestamp),
      )
    : 0;
  const plots = [];
  const unavailable = [];

  // Add time alignment warning only in matched mode
  if (plotMode === "matched") {
    const baseWarning = alignment ? timeAlignmentWarning(alignment) : null;
    if (baseWarning) unavailable.push(baseWarning);

    // Add timestamp matching status for overlap/partial cases
    if (comparingSources && alignment && ["overlap", "partial"].includes(alignment.status) && timestampMatching) {
      const { matchedCount, totalGps, totalRadar, unmatchedGps, unmatchedRadar } = timestampMatching;
      unavailable.push(
        `Timestamp matching (500 ms tolerance): ${matchedCount} of ${totalGps} GPS records matched with Radar. ` +
        `Total: ${totalGps} GPS, ${totalRadar} Radar. Unmatched: ${unmatchedGps} GPS, ${unmatchedRadar} Radar.`,
      );
    }
  } else {
    // In independent mode, show that no timestamp matching is being performed
    if (comparingSources) {
      unavailable.push(
        `Independent Trajectory Plot – No Timestamp Matching. GPS records: ${gpsRecords.length}, Radar tracks: ${radarTracks.length}. ` +
        `All records plotted independently without time synchronization.`,
      );
    }
  }

  selectedOptions.forEach(([id]) => {
    const definition = getPlotDefinition(id);
    if (!definition) return;
    const applicableGps = definition.timeBased && plotMode === "matched" ? timeAlignedGps : gpsRecords;
    const { points, diagnostics } = makeSeriesPoints(
      definition,
      applicableGps,
      radarTracks,
      radarRangeUnit,
      timeOrigin,
      offset,
      radarUnits,
      metadata,
      mode,
      plotMode, // Pass the plot mode to makeSeriesPoints
    );
    if (relativeGps.length && definition.timeBased && definition.gpsValue && plotMode === "matched") {
      unavailable.push(`${definition.title}: ${relativeGps.length} GPS record(s) have an invalid, undated, or ambiguous timestamp and cannot be aligned with Radar timestamps.`);
    }
    if (diagnostics.excludedRecords && plotMode === "matched") {
      unavailable.push(`${definition.title}: ${diagnostics.excludedRecords} of ${diagnostics.sourceRecords} source record(s) were excluded because required coordinates or timestamps are missing or invalid.`);
    }
    if (diagnostics.duplicateTimestamps) {
      unavailable.push(`${definition.title}: ${diagnostics.duplicateTimestamps} duplicate timestamp(s) were retained.`);
    }
    if (
      mode === "GPS_RADAR_COMBINED" &&
      gpsRecords.length &&
      radarTracks.length &&
      definition.yUnitField &&
      ["azimuth", "elevation", "heading"].includes(definition.yUnitField) &&
      !areAngularReferencesCompatible(
        definition.yUnitField,
        metadata.gpsMetadata,
        metadata.radarMetadata,
      )
    )
      unavailable.push(
        `${definition.title}: Radar values were excluded because their angular reference is not declared compatible with GPS.`,
      );
    if (!points.length) {
      unavailable.push(`${definition.title}: required fields are unavailable.`);
      return;
    }
    points.sort((first, second) => first.x - second.x);
    const hasRadarPoints = points.some((point) => point.source === "Radar");
    const xAxisLabel =
      definition.xUnitField && hasRadarPoints
        ? getRadarAxisLabel(
            definition.xUnitField,
            radarUnits[definition.xUnitField],
            definition.xParameter,
          )
        : definition.xLabel;
    const sourceNames = [...new Set(points.map((point) => point.source))];
    const hasGpsPoints = sourceNames.includes("GPS");
    let yAxisLabel =
      definition.yUnitField && hasRadarPoints
        ? getRadarAxisLabel(
            definition.yUnitField,
            radarUnits[definition.yUnitField],
            definition.yParameter,
          )
        : definition.yLabel;
    // GPS height is altitude above MSL; a combined plot cannot claim that for radar heights.
    if (hasGpsPoints && definition.gpsYLabel)
      yAxisLabel = hasRadarPoints ? "Height (m)" : definition.gpsYLabel;
    const lineData = definition.timeBased
      ? makeLineChartData(points)
      : { series: [...new Set(points.map((point) => point.series))], data: [] };

    const plotTitle = plotMode === "independent"
      ? `${(hasGpsPoints && definition.gpsTitle) || definition.title} (Independent Trajectories)`
      : (hasGpsPoints && definition.gpsTitle) || definition.title;

    plots.push({
      id,
      title: plotTitle,
      source: sourceNames.join(" + "),
      xAxisLabel,
      yAxisLabel,
      isAzimuth: definition.yUnitField === "azimuth",
      kind: definition.timeBased ? "line" : "scatter",
      points,
      chartData: lineData.data,
      series: lineData.series,
      seriesGroups: lineData.seriesGroups || {},
      diagnostics: { ...diagnostics, plottedPoints: points.length },
      tracks: [
        ...new Set(
          points
            .map((point) => point.trackId)
            .filter(Boolean),
        ),
      ],
    });
  });
  return { plots, unavailable, alignment, timestampMatching, plotMode };
}

export function calculateTrajectoryDistance(records) {
  if (records.length < 2) return null;
  let distance = 0;
  for (let index = 1; index < records.length; index++) {
    const first = records[index - 1];
    const second = records[index];
    const latitudeOne = finiteValue(first.latitude);
    const longitudeOne = finiteValue(first.longitude);
    const altitudeOne = finiteValue(first.altitude);
    const latitudeTwo = finiteValue(second.latitude);
    const longitudeTwo = finiteValue(second.longitude);
    const altitudeTwo = finiteValue(second.altitude);
    if (
      [latitudeOne, longitudeOne, altitudeOne, latitudeTwo, longitudeTwo, altitudeTwo].some(
        (value) => value === null,
      )
    )
      return null;
    const firstPosition = geodeticToECEF(
      latitudeOne,
      longitudeOne,
      altitudeOne,
    );
    const secondPosition = geodeticToECEF(
      latitudeTwo,
      longitudeTwo,
      altitudeTwo,
    );
    distance += Math.hypot(
      secondPosition.x - firstPosition.x,
      secondPosition.y - firstPosition.y,
      secondPosition.z - firstPosition.z,
    );
  }
  return distance;
}

export function buildGpsTrajectoryPlot(records) {
  if (!records.length) throw new Error("No extracted GPS records are available.");
  if (records.some((record) => timestampMilliseconds(record) === null))
    throw new Error("GPS trajectory requires valid timestamps for every record.");
  if (records.some((record) => record.timestampIsAbsolute === false) &&
      records.some((record) => record.timestampIsAbsolute !== false))
    throw new Error("GPS trajectory cannot combine dated and time-only records.");
  const orderedRecords = records.map((record, index) => ({ record, index }))
    .sort((first, second) => timestampMilliseconds(first.record) - timestampMilliseconds(second.record) || first.index - second.index);
  const altitudes = orderedRecords.map(({ record }) =>
    finiteValue(record.altitude),
  ).filter((altitude) => altitude !== null);
  const minimumAltitude = altitudes.reduce(
    (minimum, altitude) => Math.min(minimum, altitude),
    Infinity,
  );
  const maximumAltitude = altitudes.reduce(
    (maximum, altitude) => Math.max(maximum, altitude),
    -Infinity,
  );
  const points = orderedRecords.map(({ record, index }) => ({
    x: finiteValue(record.longitude),
    y: finiteValue(record.latitude),
    timestamp: record.timestamp,
    utcTimestamp: record.timestampIsAbsolute === false ? null : record.utcTimestamp ?? record.timestamp ?? null,
    source: "GPS",
    sourceRecordIndex: index,
    originalTimestamp: record.time ?? record.timestamp,
    series: gpsSeriesName(record.trackId),
    trackId: record.trackId || null,
    elapsedTime: record.elapsedSeconds ?? record.elapsedTime ?? null,
    latitude: record.latitude,
    longitude: record.longitude,
    altitude: record.altitude,
    speed: record.speed ?? null,
    heading: record.heading ?? null,
    east: record.east,
    north: record.north,
    up: record.up,
    rangeKm: record.rangeKm,
    azimuth: record.azimuth,
    elevation: record.elevation,
    rawData: record.rawData ?? record,
  }));
  if (points.some((point) => point.x === null || point.y === null ||
      Math.abs(point.x) > 180 || Math.abs(point.y) > 90))
    throw new Error("GPS trajectory contains invalid coordinates.");
  const sortedRecords = orderedRecords.map(({ record }) => record);
  return {
    id: "gpsTrajectory",
    title: "GPS Trajectory",
    source: "GPS",
    xAxisLabel: "Longitude (deg)",
    yAxisLabel: "Latitude (deg)",
    kind: "trajectory",
    points,
    chartData: points.map((point) => ({
      x: point.x,
      [point.series]: point.y,
      ...point,
    })),
    series: [...new Set(points.map((point) => point.series))],
    tracks: [...new Set(points.map((point) => point.trackId).filter(Boolean))],
    statistics: {
      recordCount: orderedRecords.length,
      trajectoryDistanceMeters: [...groupByTrack(sortedRecords).values()].reduce(
        (total, records) => {
          if (records.length < 2) return total;
          const distance = calculateTrajectoryDistance(records);
          return distance === null || total === null ? null : total + distance;
        },
        sortedRecords.length < 2 ? null : 0,
      ),
      minimumAltitude: altitudes.length ? minimumAltitude : null,
      maximumAltitude: altitudes.length ? maximumAltitude : null,
      startPosition: {
        latitude: sortedRecords[0].latitude,
        longitude: sortedRecords[0].longitude,
        timestamp: sortedRecords[0].timestamp,
      },
      endPosition: {
        latitude: sortedRecords[sortedRecords.length - 1].latitude,
        longitude: sortedRecords[sortedRecords.length - 1].longitude,
        timestamp: sortedRecords[sortedRecords.length - 1].timestamp,
      },
    },
  };
}

export function buildGpsRadarOverlay(
  gpsRecords,
  radarTracks,
  observer,
  radarRangeUnit,
  offset = { enabled: false },
  radarUnits = {},
  {
    includeGeographic = true,
    includeRange = true,
    gpsMetadata = GPS_PLOT_DATASET_METADATA,
    radarMetadata = {},
  } = {},
) {
  const gps = gpsRecords.map((record) => ({
    record,
    time: timestampMilliseconds(record),
  }));
  const radar = radarTracks.flatMap((track) =>
    track.records.map((record) => ({
      record: { ...record, trackId: track.trackId },
      time: timestampMilliseconds(record),
    })),
  );
  const warnings = [];
  if (!includeRange && gpsRecords.length && radarTracks.some((track) => track.records.length))
    warnings.push(timeAlignmentWarning(assessTimeAlignment(gpsRecords, radarTracks)));
  const geographicRadar = [];
  if (includeGeographic) {
    const rangeUnit = radarRangeUnit || radarUnits.range;
    const coordinateSystemCompatible = areCoordinateSystemsCompatible(
      gpsMetadata,
      radarMetadata,
    );
    const rangeConfigured = getRadarUnitInfo("range", rangeUnit).convertible;
    const azimuthReferenceCompatible = areAzimuthReferencesCompatible(
      gpsMetadata,
      radarMetadata,
    );
    const azimuthConfigured = getRadarUnitInfo(
      "azimuth",
      radarUnits.azimuth,
    ).convertible;
    const elevationConfigured = getRadarUnitInfo(
      "elevation",
      radarUnits.elevation,
    ).convertible;
    let validObserver = true;
    try {
      geodeticToECEF(observer?.latitude, observer?.longitude, observer?.altitude);
    } catch {
      validObserver = false;
    }
    let invalidPositionCount = 0;
    let conventionUnavailableCount = 0;
    radar.forEach(({ record, time }) => {
      const latitude = radarUnits.latitude
        ? convertRadarValue("latitude", record.latitude, radarUnits.latitude)
        : finiteValue(record.latitude);
      const longitude = radarUnits.longitude
        ? convertRadarValue("longitude", record.longitude, radarUnits.longitude)
        : finiteValue(record.longitude);
      if (
        latitude !== null &&
        longitude !== null &&
        latitude >= -90 &&
        latitude <= 90 &&
        longitude >= -180 &&
        longitude <= 180
      ) {
        if (coordinateSystemCompatible) {
          geographicRadar.push({
            ...record,
            latitude,
            longitude,
            time,
            units: radarUnits,
          });
        } else {
          conventionUnavailableCount += 1;
        }
        return;
      }
      if (!azimuthReferenceCompatible) {
        conventionUnavailableCount += 1;
        return;
      }
      if (!rangeConfigured || !azimuthConfigured || !elevationConfigured || !validObserver) {
        invalidPositionCount += 1;
        return;
      }
      const rangeKm = convertRadarValue("range", record.range, rangeUnit);
      const azimuthDegrees = convertRadarValue(
        "azimuth",
        record.azimuth,
        radarUnits.azimuth,
      );
      const elevationDegrees = convertRadarValue(
        "elevation",
        record.elevation,
        radarUnits.elevation,
      );
      if (rangeKm === null || azimuthDegrees === null || elevationDegrees === null) {
        invalidPositionCount += 1;
        return;
      }
      try {
        const position = radarPolarToGeodetic(
          rangeKm * 1000,
          (azimuthDegrees + 360) % 360,
          elevationDegrees,
          observer,
        );
        geographicRadar.push({
          ...record,
          ...position,
          rangeKm,
          time,
          units: radarUnits,
        });
      } catch {
        invalidPositionCount += 1;
      }
    });
    if (conventionUnavailableCount)
      warnings.push(
        `Radar geographic positions unavailable for ${conventionUnavailableCount} record(s): Radar coordinates or azimuth reference are not declared compatible with the GPS coordinate system.`,
      );
    if (invalidPositionCount) {
      const reason = !validObserver
        ? "sensor reference coordinates are invalid"
        : !rangeConfigured || !azimuthConfigured || !elevationConfigured
          ? "required range, azimuth, or elevation units are not configured"
          : "range, azimuth, or elevation values are invalid";
      warnings.push(
        `Radar geographic positions unavailable for ${invalidPositionCount} record(s): ${reason}.`,
      );
    }
    if (!geographicRadar.length && !conventionUnavailableCount && !invalidPositionCount)
      warnings.push("Radar geographic positions unavailable: no Radar records have valid coordinates.");
  }

  const gpsGeographic = gps.flatMap(({ record, time }) => {
    const latitude = finiteValue(record.latitude);
    const longitude = finiteValue(record.longitude);
    if (
      latitude === null ||
      longitude === null ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    )
      return [];
    return [{
      x: longitude,
      y: latitude,
      timestamp: record.timestamp,
      utcTimestamp: time === null || record.timestampIsAbsolute === false ? null : new Date(time).toISOString(),
      source: "GPS",
      series: "GPS",
      trackId: null,
      latitude: record.latitude,
      longitude: record.longitude,
      altitude: record.altitude,
      rawData: record.rawData ?? record,
      time,
    }];
  });
  const radarGeographicPoints = geographicRadar.map((record) => ({
    x: record.longitude,
    y: record.latitude,
    timestamp: record.timestamp,
    utcTimestamp: record.time === null ? null : new Date(record.time).toISOString(),
    source: "Radar",
    series: `Radar ${record.trackId}`,
    trackId: record.trackId,
    latitude: record.latitude,
    longitude: record.longitude,
    altitude: record.altitude,
    range: record.range,
    rangeKm: record.rangeKm,
    azimuth: record.azimuth,
    elevation: record.elevation,
    height: record.height,
    snr: record.snr,
    rcs: record.rcs,
    speed: record.speed,
    heading: record.heading,
    pri: record.pri,
    prf: record.prf,
    rawData: record.rawData ?? record,
    units: radarUnits,
    time: record.time,
  }));
  const allGeographicPoints = [...gpsGeographic, ...radarGeographicPoints];
  const chartData = [];
  const series = [];
  const points = [];
  const bySeries = new Map();
  allGeographicPoints.forEach((point) => {
    const seriesPoints = bySeries.get(point.series) || [];
    seriesPoints.push(point);
    bySeries.set(point.series, seriesPoints);
  });
  bySeries.forEach((seriesPoints, baseName) => {
    seriesPoints.sort((first, second) => (first.time ?? Infinity) - (second.time ?? Infinity));
    series.push(baseName);
    seriesPoints.forEach((point) => {
        const row = {
          ...point,
          series: baseName,
          seriesName: baseName,
          [baseName]: point.y,
          details: { [baseName]: { ...point, series: baseName } },
        };
        chartData.push(row);
        points.push({ ...point, series: baseName });
      });
  });
  chartData.sort((first, second) => (first.time ?? Infinity) - (second.time ?? Infinity));
  points.sort((first, second) => (first.time ?? Infinity) - (second.time ?? Infinity));
  const includedRadarTrackIds = [
    ...new Set(radarGeographicPoints.map((point) => point.trackId)),
  ];
  const rangeResult = includeRange
    ? buildSelectedPlots(
        [["timeVsRange"]],
        gpsRecords,
        radarTracks,
        radarRangeUnit,
        offset,
        radarUnits,
        "GPS_RADAR_COMBINED",
        {
          gpsMetadata,
          radarMetadata,
        },
      )
    : null;
  const rangePlot = rangeResult?.plots[0];
  if (rangeResult) warnings.push(...rangeResult.unavailable);

  const plots = [
    ...(includeGeographic && points.length
      ? [
          {
            id: "gpsRadarGeographic",
            title: "GPS + Radar Geographic Overlay",
            source: [...new Set(points.map((point) => point.source))].join(" + "),
            xAxisLabel: "Longitude (deg)",
            yAxisLabel: "Latitude (deg)",
            kind: "trajectory",
            chartData,
            points,
            series,
            tracks: includedRadarTrackIds,
          },
        ]
      : []),
    ...(rangePlot
      ? [
          {
            ...rangePlot,
            id: "gpsRadarTimeRange",
            title: "GPS + Radar Range",
          },
        ]
      : []),
  ];

  return {
    plots,
    warnings,
  };
}
