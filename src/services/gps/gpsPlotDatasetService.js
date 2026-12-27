import { getSessionDataset, setSessionDataset } from "../applicationSession";

export const GPS_PLOT_DATASET_METADATA = {
  coordinateSystem: "WGS84",
  conversionMethod: "ECEF_TO_ENU",
  rangeType: "3D_SLANT_RANGE",
  azimuthReference: "TRUE_NORTH_CLOCKWISE",
  azimuthRange: "0-360",
  elevationReference: "LOCAL_HORIZONTAL",
  elevationRange: "-90..90",
  distanceUnit: "meters",
  angleUnit: "degrees",
};

export function createGpsPlotDataset(records) {
  return {
    metadata: { ...GPS_PLOT_DATASET_METADATA },
    records: records.map((record, index) => ({
      recordNumber: index + 1,
      timestamp: record.timestamp,
      timestampIsAbsolute: record.timestampIsAbsolute !== false,
      relativeMilliseconds: record.relativeMilliseconds,
      time: record.time,
      sourceFormat: record.sourceFormat,
      rawData: record.rawData,
      elapsedTime: record.elapsedSeconds,
      latitude: record.latitude,
      longitude: record.longitude,
      altitude: record.altitude,
      geoidSeparation: record.geoidSeparation,
      ellipsoidalHeight: record.ellipsoidalHeight,
      speed: record.speed,
      speedKnots: record.speedKnots,
      heading: record.heading,
      headingSource: record.headingSource,
      direction: record.direction,
      satellites: record.satellites,
      hdop: record.hdop,
      fixQuality: record.fixQuality,
      trackId: record.trackId,
      east: record.east,
      north: record.north,
      up: record.up,
      range: record.range,
      rangeKm: record.rangeKm,
      azimuth: record.azimuth,
      elevation: record.elevation,
    })),
  };
}

export function saveGpsPlotDataset(dataset) {
  setSessionDataset("gps", dataset);
}

export function readGpsPlotDataset() {
  const dataset = getSessionDataset("gps");
  if (dataset === null) return null;
  if (!dataset || !Array.isArray(dataset.records))
    throw new Error("The stored GPS plot dataset is invalid.");
  return dataset;
}

export function clearGpsPlotDataset() {
  setSessionDataset("gps", null);
}

export function saveRadarPlotDataset(
  tracks,
  selectedTrackIds,
  rangeUnit,
  units = {},
  metadata = {},
) {
  const sourceUnits = units || {};
  const dataset = {
    metadata: {
      source: "EXTRACTED_RADAR_TRACKS",
      rangeUnit: rangeUnit || null,
      ...metadata,
      units: {
        ...sourceUnits,
        ...(sourceUnits.range || !rangeUnit ? {} : { range: rangeUnit }),
      },
    },
    selectedTrackIds,
    tracks: tracks.map((track) => ({
      trackId: track.trackId,
      records: track.records.map((record) => ({
        recordNumber: record.recordNumber,
        timestamp: record.timestamp,
        time: record.time,
        range: record.range,
        azimuth: record.azimuth,
        elevation: record.elevation,
        height: record.height,
        snr: record.snr,
        rcs: record.rcs,
        speed: record.speed,
        heading: record.heading,
        pri: record.pri,
        prf: record.prf,
        rawData: record.rawData,
      })),
    })),
  };
  setSessionDataset("radar", dataset);
}

export function readRadarPlotDataset() {
  const dataset = getSessionDataset("radar");
  if (dataset === null) return null;
  if (!dataset || !Array.isArray(dataset.tracks))
    throw new Error("The stored Radar plot dataset is invalid.");
  return dataset;
}

export function clearRadarPlotDataset() {
  setSessionDataset("radar", null);
}
