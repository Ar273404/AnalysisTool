export const GPS_PLOT_DATASET_KEY = "analysis-tool.gps-extracted-dataset";
export const RADAR_PLOT_DATASET_KEY = "analysis-tool.radar-extracted-dataset";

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
      elapsedTime: record.elapsedSeconds,
      latitude: record.latitude,
      longitude: record.longitude,
      altitude: record.altitude,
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
  if (typeof window === "undefined")
    throw new Error("GPS plot transfer is unavailable outside the browser.");
  window.sessionStorage.setItem(GPS_PLOT_DATASET_KEY, JSON.stringify(dataset));
}

export function readGpsPlotDataset() {
  if (typeof window === "undefined")
    throw new Error("GPS plot transfer is unavailable outside the browser.");
  const stored = window.sessionStorage.getItem(GPS_PLOT_DATASET_KEY);
  if (stored === null) return null;
  const dataset = JSON.parse(stored);
  if (!dataset || !Array.isArray(dataset.records))
    throw new Error("The stored GPS plot dataset is invalid.");
  return dataset;
}

export function saveRadarPlotDataset(
  tracks,
  selectedTrackIds,
  rangeUnit,
  units = {},
  metadata = {},
) {
  if (typeof window === "undefined")
    throw new Error("Radar plot transfer is unavailable outside the browser.");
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
  window.sessionStorage.setItem(
    RADAR_PLOT_DATASET_KEY,
    JSON.stringify(dataset),
  );
}

export function readRadarPlotDataset() {
  if (typeof window === "undefined")
    throw new Error("Radar plot transfer is unavailable outside the browser.");
  const stored = window.sessionStorage.getItem(RADAR_PLOT_DATASET_KEY);
  if (stored === null) return null;
  const dataset = JSON.parse(stored);
  if (!dataset || !Array.isArray(dataset.tracks))
    throw new Error("The stored Radar plot dataset is invalid.");
  return dataset;
}

export function clearRadarPlotDataset() {
  if (typeof window === "undefined")
    throw new Error("Radar plot transfer is unavailable outside the browser.");
  window.sessionStorage.removeItem(RADAR_PLOT_DATASET_KEY);
}
