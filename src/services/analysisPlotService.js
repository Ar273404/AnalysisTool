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
  const gpsReference = normalizedConvention(gpsMetadata?.[referenceField]);
  const radarReference = normalizedConvention(radarMetadata?.[referenceField]);
  // Azimuth only depends on the North reference and rotation direction;
  // negative Radar values are wrapped for display, so ranges are not compared.
  if (field === "azimuth")
    return Boolean(
      gpsReference && radarReference && gpsReference === radarReference,
    );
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
      (field === "azimuth"
        ? gpsRange !== "unknown" && radarRange !== "unknown"
        : gpsRange === radarRange),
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
    timeVsEast: {
      title: "Time vs East",
      xLabel: "Elapsed Time (s)",
      yLabel: "East (m)",
      yParameter: "East",
      timeBased: true,
      gpsValue: (record) => finiteValue(record.east),
    },
    timeVsNorth: {
      title: "Time vs North",
      xLabel: "Elapsed Time (s)",
      yLabel: "North (m)",
      yParameter: "North",
      timeBased: true,
      gpsValue: (record) => finiteValue(record.north),
    },
    timeVsUp: {
      title: "Time vs Up",
      xLabel: "Elapsed Time (s)",
      yLabel: "Up (m)",
      yParameter: "Up",
      timeBased: true,
      gpsValue: (record) => finiteValue(record.up),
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
    rangeVsRcs: {
      title: "Range vs RCS",
      xLabel: "Range (km)",
      yLabel: "RCS (dBsm)",
      xParameter: "Range",
      xUnitField: "range",
      yParameter: "RCS",
      yUnitField: "rcs",
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "rcs", units, hasGpsData),
      gpsValue: (record) => finiteValue(record.rcs),
      gpsX: (record) => finiteValue(record.rangeKm),
      radarX: (record, unit, hasGpsData) =>
        radarDisplayValue(record, "range", { range: unit }, hasGpsData),
      offsetX: "range",
    },
    pri: {
      title: "PRI",
      xLabel: "Elapsed Time (s)",
      yLabel: "PRI (µs)",
      yParameter: "PRI",
      yUnitField: "pri",
      timeBased: true,
      gpsValue: (record) => finiteValue(record.pri),
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "pri", units, hasGpsData),
    },
    timeVsPrf: {
      title: "Time vs PRF",
      xLabel: "Elapsed Time (s)",
      yLabel: "PRF (Hz)",
      yParameter: "PRF",
      yUnitField: "prf",
      timeBased: true,
      radarValue: (record, units, hasGpsData) =>
        radarDisplayValue(record, "prf", units, hasGpsData),
    },
  };
  return definitions[id] || null;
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
) {
  const points = [];
  const hasGpsData = gpsRecords.length > 0;
  const includeRadarAngularValues =
    !hasGpsData ||
    areAngularReferencesCompatible(
      definition.yUnitField,
      metadata.gpsMetadata,
      metadata.radarMetadata,
    );
  const append = (record, series, source, yValue, xValue) => {
    if (yValue === null || xValue === null || !Number.isFinite(xValue)) return;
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
      utcTimestamp: (() => {
        const timestamp = timestampMilliseconds(record);
        return timestamp === null ? null : new Date(timestamp).toISOString();
      })(),
      source,
      series,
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
      normalizedAzimuth:
        definition.yUnitField === "azimuth" ? yValue : null,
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
  };

  if (definition.gpsValue) {
    gpsRecords.forEach((record) => {
      const time = timestampMilliseconds(record);
      const xValue = definition.timeBased
        ? time === null
          ? null
          : (time - timeOrigin) / 1000
        : definition.gpsX?.(record) ?? null;
      append(record, "GPS", "GPS", definition.gpsValue(record), xValue);
    });
  }

  if (definition.radarValue && includeRadarAngularValues) {
    radarTracks.forEach((track) => {
      track.records.forEach((record) => {
        const time = timestampMilliseconds(record);
        const xValue = definition.timeBased
          ? time === null
            ? null
            : (time - timeOrigin) / 1000
          : definition.radarX?.(record, radarRangeUnit, hasGpsData) ?? null;
        const value = definition.radarValue(
          record,
          radarUnits,
          hasGpsData,
          radarRangeUnit,
        );
        const plottedValue =
          definition.yUnitField === "azimuth"
            ? value === null
              ? null
              : toUnsignedAzimuth(value)
            : value;
        append(
          record,
          `Radar ${track.trackId}`,
          "Radar",
            plottedValue,
          xValue,
        );
      });
    });
  }
  return points;
}

function makeLineChartData(points, splitAngleWrap) {
  const pointsBySeries = new Map();
  points.forEach((point) => {
    const values = pointsBySeries.get(point.series) || [];
    values.push(point);
    pointsBySeries.set(point.series, values);
  });
  const chartRows = [];
  const seriesNames = [];

  pointsBySeries.forEach((seriesPoints, baseName) => {
    seriesPoints.sort(
      (first, second) =>
        (timestampMilliseconds({ timestamp: first.timestamp }) ?? first.x) -
        (timestampMilliseconds({ timestamp: second.timestamp }) ?? second.x),
    );
    let segment = 1;
    let previousValue = null;
    seriesPoints.forEach((point) => {
      if (
        splitAngleWrap &&
        previousValue !== null &&
        Math.abs(point.y - previousValue) > 180
      )
        segment++;
      const name = segment === 1 ? baseName : `${baseName} segment ${segment}`;
      if (!seriesNames.includes(name)) seriesNames.push(name);
      chartRows.push({
        x: point.x,
        timestamp: point.timestamp,
        seriesName: name,
        [name]: point.y,
        details: { [name]: point },
      });
      previousValue = point.y;
    });
  });
  return {
    series: seriesNames,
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
) {
  const allTimestamps = [
    ...gpsRecords.map((record) => timestampMilliseconds(record)),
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

  selectedOptions.forEach(([id]) => {
    const definition = getPlotDefinition(id);
    if (!definition) return;
    let points = makeSeriesPoints(
      definition,
      gpsRecords,
      radarTracks,
      radarRangeUnit,
      timeOrigin,
      offset,
      radarUnits,
      metadata,
      mode,
    );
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
    const yAxisLabel =
      definition.yUnitField && hasRadarPoints
        ? getRadarAxisLabel(
            definition.yUnitField,
            radarUnits[definition.yUnitField],
            definition.yParameter,
          )
        : definition.yLabel;
    const sourceNames = [...new Set(points.map((point) => point.source))];
    const lineData = definition.timeBased
      ? makeLineChartData(points, definition.angle)
      : { series: [...new Set(points.map((point) => point.series))], data: [] };
    plots.push({
      id,
      title: definition.title,
      source: sourceNames.join(" + "),
      xAxisLabel,
      yAxisLabel,
      isAzimuth: definition.yUnitField === "azimuth",
      kind: definition.timeBased ? "line" : "scatter",
      points,
      chartData: lineData.data,
      series: lineData.series,
      tracks: [
        ...new Set(
          points
            .map((point) => point.trackId)
            .filter(Boolean),
        ),
      ],
    });
  });
  return { plots, unavailable };
}

export function calculateTrajectoryDistance(records) {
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
      continue;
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
  const orderedRecords = [...records].sort(
    (first, second) =>
      timestampMilliseconds(first) - timestampMilliseconds(second),
  );
  if (orderedRecords.some((record) => timestampMilliseconds(record) === null))
    throw new Error("GPS trajectory requires valid timestamps for every record.");
  const altitudes = orderedRecords.map((record) =>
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
  const points = orderedRecords.map((record) => ({
    x: finiteValue(record.longitude),
    y: finiteValue(record.latitude),
    timestamp: record.timestamp,
    utcTimestamp: record.utcTimestamp ?? record.timestamp ?? null,
    source: "GPS",
    series: "GPS",
    trackId: null,
    elapsedTime: record.elapsedSeconds ?? record.elapsedTime ?? null,
    latitude: record.latitude,
    longitude: record.longitude,
    altitude: record.altitude,
    elapsedTime: record.elapsedSeconds ?? record.elapsedTime ?? null,
    east: record.east,
    north: record.north,
    up: record.up,
    rangeKm: record.rangeKm,
    azimuth: record.azimuth,
    elevation: record.elevation,
    rawData: record.rawData ?? record,
  }));
  if (points.some((point) => point.x === null || point.y === null))
    throw new Error("GPS trajectory contains invalid coordinates.");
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
      GPS: point.y,
      ...point,
    })),
    series: ["GPS"],
    tracks: [],
    statistics: {
      recordCount: orderedRecords.length,
      trajectoryDistanceMeters: calculateTrajectoryDistance(orderedRecords),
      minimumAltitude: altitudes.length ? minimumAltitude : null,
      maximumAltitude: altitudes.length ? maximumAltitude : null,
      startPosition: {
        latitude: orderedRecords[0].latitude,
        longitude: orderedRecords[0].longitude,
        timestamp: orderedRecords[0].timestamp,
      },
      endPosition: {
        latitude: orderedRecords[orderedRecords.length - 1].latitude,
        longitude: orderedRecords[orderedRecords.length - 1].longitude,
        timestamp: orderedRecords[orderedRecords.length - 1].timestamp,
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
      utcTimestamp: time === null ? null : new Date(time).toISOString(),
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
  const rangePlot = includeRange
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
      ).plots[0]
    : null;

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
