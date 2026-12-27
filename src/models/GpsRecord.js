import { compassDirection, KNOTS_TO_MPS } from "../services/gps/gpsMotion";

/** `altitude` is metres above mean sea level and `speed` is metres per second. */
export function createGpsRecord(values = {}) {
  const speedKnots =
    values.speedKnots ??
    (values.speedMps != null ? values.speedMps / KNOTS_TO_MPS : null);
  const course = values.course ?? null;
  const altitude = values.altitude ?? null;
  const geoidSeparation = values.geoidSeparation ?? null;
  return {
    timestamp: values.timestamp || null,
    time: values.time || null,
    latitude: values.latitude ?? null,
    longitude: values.longitude ?? null,
    altitude,
    geoidSeparation,
    ellipsoidalHeight:
      altitude === null || geoidSeparation === null
        ? null
        : altitude + geoidSeparation,
    speedKnots,
    speed:
      values.speedMps ??
      (speedKnots === null ? null : speedKnots * KNOTS_TO_MPS),
    course,
    heading: course,
    headingSource: course === null ? null : "REPORTED",
    direction: compassDirection(course),
    fixQuality: values.fixQuality ?? null,
    satellites: values.satellites ?? null,
    hdop: values.hdop ?? null,
    trackId: values.trackId || null,
    sourceFormat: values.sourceFormat || "UNKNOWN",
    rawData: values.rawData || "",
  };
}
