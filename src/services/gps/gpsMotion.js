export const KNOTS_TO_MPS = 0.514444;
export const MIN_HEADING_DISTANCE_METERS = 5;

const EARTH_RADIUS_METERS = 6371008.8;
const RADIANS = Math.PI / 180;
const DIRECTIONS = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
];

export function compassDirection(degrees) {
  if (!Number.isFinite(degrees)) return null;
  const normalized = ((degrees % 360) + 360) % 360;
  return DIRECTIONS[Math.floor((normalized + 11.25) / 22.5) % 16];
}

export function surfaceDistanceMeters(from, to) {
  const latitudeDelta = (to.latitude - from.latitude) * RADIANS;
  const longitudeDelta = (to.longitude - from.longitude) * RADIANS;
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(from.latitude * RADIANS) *
      Math.cos(to.latitude * RADIANS) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(value)));
}

export function initialBearing(from, to) {
  const fromLatitude = from.latitude * RADIANS;
  const toLatitude = to.latitude * RADIANS;
  const longitudeDelta = (to.longitude - from.longitude) * RADIANS;
  const y = Math.sin(longitudeDelta) * Math.cos(toLatitude);
  const x =
    Math.cos(fromLatitude) * Math.sin(toLatitude) -
    Math.sin(fromLatitude) * Math.cos(toLatitude) * Math.cos(longitudeDelta);
  return (Math.atan2(y, x) / RADIANS + 360) % 360;
}

/** Fills headings the source did not report, from consecutive positions of the same track. */
export function addCalculatedHeadings(records) {
  const previousByTrack = new Map();
  return records.map((record) => {
    const previous = previousByTrack.get(record.trackId);
    previousByTrack.set(record.trackId, record);
    if (
      record.heading !== null ||
      !previous ||
      record.speedKnots === 0 ||
      surfaceDistanceMeters(previous, record) < MIN_HEADING_DISTANCE_METERS
    )
      return record;
    const heading = initialBearing(previous, record);
    return {
      ...record,
      heading,
      headingSource: "CALCULATED",
      direction: compassDirection(heading),
    };
  });
}
