const WGS84_SEMI_MAJOR_AXIS = 6378137.0;
const WGS84_FLATTENING = 1 / 298.257223563;
const WGS84_ECCENTRICITY_SQUARED =
  WGS84_FLATTENING * (2 - WGS84_FLATTENING);
const RADIANS_PER_DEGREE = Math.PI / 180;
const DEGREES_PER_RADIAN = 180 / Math.PI;

function requireFinite(value, name) {
  if (
    value === null ||
    value === undefined ||
    String(value).trim() === "" ||
    !Number.isFinite(Number(value))
  )
    throw new TypeError(`${name} must be a finite number.`);
  return Number(value);
}

function geodeticRadians(latitude, longitude, altitude) {
  const latitudeDegrees = requireFinite(latitude, "Latitude");
  const longitudeDegrees = requireFinite(longitude, "Longitude");
  const altitudeMeters = requireFinite(altitude, "Altitude");
  if (latitudeDegrees < -90 || latitudeDegrees > 90)
    throw new RangeError("Latitude must be between -90 and 90 degrees.");
  if (longitudeDegrees < -180 || longitudeDegrees > 180)
    throw new RangeError("Longitude must be between -180 and 180 degrees.");
  return {
    latitude: latitudeDegrees * RADIANS_PER_DEGREE,
    longitude: longitudeDegrees * RADIANS_PER_DEGREE,
    altitude: altitudeMeters,
  };
}

function validateENU(enu) {
  if (!enu || typeof enu !== "object")
    throw new TypeError("ENU coordinates are required.");
  return {
    east: requireFinite(enu.east, "East"),
    north: requireFinite(enu.north, "North"),
    up: requireFinite(enu.up, "Up"),
  };
}

function requireFiniteResult(result, description) {
  if (Object.values(result).some((value) => !Number.isFinite(value)))
    throw new RangeError(`${description} produced a non-finite result.`);
  return result;
}

export function geodeticToECEF(latitude, longitude, altitude) {
  const geodetic = geodeticRadians(latitude, longitude, altitude);
  const sinLatitude = Math.sin(geodetic.latitude);
  const cosLatitude = Math.cos(geodetic.latitude);
  const primeVerticalRadius =
    WGS84_SEMI_MAJOR_AXIS /
    Math.sqrt(
      1 - WGS84_ECCENTRICITY_SQUARED * sinLatitude * sinLatitude,
    );
  return requireFiniteResult({
    x:
      (primeVerticalRadius + geodetic.altitude) *
      cosLatitude *
      Math.cos(geodetic.longitude),
    y:
      (primeVerticalRadius + geodetic.altitude) *
      cosLatitude *
      Math.sin(geodetic.longitude),
    z:
      (primeVerticalRadius * (1 - WGS84_ECCENTRICITY_SQUARED) +
        geodetic.altitude) *
      sinLatitude,
  }, "Geodetic to ECEF conversion");
}

export function calculateECEFDifference(target, observer) {
  if (!target || !observer)
    throw new TypeError("Target and observer ECEF positions are required.");
  const deltaX = requireFinite(target.x, "Target ECEF X") -
    requireFinite(observer.x, "Observer ECEF X");
  const deltaY = requireFinite(target.y, "Target ECEF Y") -
    requireFinite(observer.y, "Observer ECEF Y");
  const deltaZ = requireFinite(target.z, "Target ECEF Z") -
    requireFinite(observer.z, "Observer ECEF Z");
  return requireFiniteResult({ deltaX, deltaY, deltaZ }, "ECEF difference");
}

export function ecefToENU(difference, observerLatitude, observerLongitude) {
  if (!difference || typeof difference !== "object")
    throw new TypeError("ECEF difference coordinates are required.");
  const latitudeDegrees = requireFinite(observerLatitude, "Observer latitude");
  const longitudeDegrees = requireFinite(observerLongitude, "Observer longitude");
  if (latitudeDegrees < -90 || latitudeDegrees > 90)
    throw new RangeError("Observer latitude must be between -90 and 90 degrees.");
  if (longitudeDegrees < -180 || longitudeDegrees > 180)
    throw new RangeError("Observer longitude must be between -180 and 180 degrees.");

  const latitude = latitudeDegrees * RADIANS_PER_DEGREE;
  const longitude = longitudeDegrees * RADIANS_PER_DEGREE;
  const deltaX = requireFinite(difference.deltaX, "ECEF delta X");
  const deltaY = requireFinite(difference.deltaY, "ECEF delta Y");
  const deltaZ = requireFinite(difference.deltaZ, "ECEF delta Z");
  return requireFiniteResult({
    east: -Math.sin(longitude) * deltaX + Math.cos(longitude) * deltaY,
    north:
      -Math.sin(latitude) * Math.cos(longitude) * deltaX -
      Math.sin(latitude) * Math.sin(longitude) * deltaY +
      Math.cos(latitude) * deltaZ,
    up:
      Math.cos(latitude) * Math.cos(longitude) * deltaX +
      Math.cos(latitude) * Math.sin(longitude) * deltaY +
      Math.sin(latitude) * deltaZ,
  }, "ECEF to ENU conversion");
}

export function enuToGeodetic(enu, observer) {
  const { east, north, up } = validateENU(enu);
  const observerECEF = geodeticToECEF(
    observer.latitude,
    observer.longitude,
    observer.altitude,
  );
  const latitude = Number(observer.latitude) * RADIANS_PER_DEGREE;
  const longitude = Number(observer.longitude) * RADIANS_PER_DEGREE;
  const deltaX =
    -Math.sin(longitude) * east -
    Math.sin(latitude) * Math.cos(longitude) * north +
    Math.cos(latitude) * Math.cos(longitude) * up;
  const deltaY =
    Math.cos(longitude) * east -
    Math.sin(latitude) * Math.sin(longitude) * north +
    Math.cos(latitude) * Math.sin(longitude) * up;
  const deltaZ = Math.cos(latitude) * north + Math.sin(latitude) * up;
  const x = observerECEF.x + deltaX;
  const y = observerECEF.y + deltaY;
  const z = observerECEF.z + deltaZ;
  requireFiniteResult({ x, y, z }, "ENU to ECEF conversion");

  const longitudeRadians = Math.atan2(y, x);
  const horizontalDistance = Math.hypot(x, y);
  if (horizontalDistance < 1e-8) {
    if (Math.abs(z) < 1e-8)
      throw new RangeError("ECEF position is too close to the Earth center.");
    return {
      latitude: Math.sign(z) * 90,
      longitude: longitudeRadians * DEGREES_PER_RADIAN,
      altitude:
        Math.abs(z) -
        WGS84_SEMI_MAJOR_AXIS *
          Math.sqrt(1 - WGS84_ECCENTRICITY_SQUARED),
    };
  }
  let latitudeRadians = Math.atan2(
    z,
    horizontalDistance * (1 - WGS84_ECCENTRICITY_SQUARED),
  );
  let altitude = 0;
  for (let iteration = 0; iteration < 15; iteration++) {
    const sinLatitude = Math.sin(latitudeRadians);
    const primeVerticalRadius =
      WGS84_SEMI_MAJOR_AXIS /
      Math.sqrt(
        1 - WGS84_ECCENTRICITY_SQUARED * sinLatitude * sinLatitude,
      );
    altitude =
      horizontalDistance / Math.cos(latitudeRadians) - primeVerticalRadius;
    const nextLatitude = Math.atan2(
      z,
      horizontalDistance *
        (1 -
          (WGS84_ECCENTRICITY_SQUARED * primeVerticalRadius) /
            (primeVerticalRadius + altitude)),
    );
    if (Math.abs(nextLatitude - latitudeRadians) < 1e-13) {
      latitudeRadians = nextLatitude;
      break;
    }
    latitudeRadians = nextLatitude;
  }
  const sinLatitude = Math.sin(latitudeRadians);
  const primeVerticalRadius =
    WGS84_SEMI_MAJOR_AXIS /
    Math.sqrt(
      1 - WGS84_ECCENTRICITY_SQUARED * sinLatitude * sinLatitude,
    );
  altitude =
    Math.abs(Math.cos(latitudeRadians)) > 1e-8
      ? horizontalDistance / Math.cos(latitudeRadians) - primeVerticalRadius
      : z / sinLatitude -
        primeVerticalRadius * (1 - WGS84_ECCENTRICITY_SQUARED);
  const result = {
    latitude: latitudeRadians * DEGREES_PER_RADIAN,
    longitude: longitudeRadians * DEGREES_PER_RADIAN,
    altitude,
  };
  return requireFiniteResult(result, "ECEF to geodetic conversion");
}

export function radarPolarToGeodetic(
  rangeMeters,
  azimuthDegrees,
  elevationDegrees,
  observer,
) {
  const range = requireFinite(rangeMeters, "Radar range");
  if (range < 0) throw new RangeError("Radar range cannot be negative.");
  const azimuth = requireFinite(azimuthDegrees, "Radar azimuth") * RADIANS_PER_DEGREE;
  const elevation =
    requireFinite(elevationDegrees, "Radar elevation") * RADIANS_PER_DEGREE;
  const horizontalDistance = range * Math.cos(elevation);
  return enuToGeodetic(
    {
      east: horizontalDistance * Math.sin(azimuth),
      north: horizontalDistance * Math.cos(azimuth),
      up: range * Math.sin(elevation),
    },
    observer,
  );
}

export function calculateRange(enu) {
  const { east, north, up } = validateENU(enu);
  const range = Math.hypot(east, north, up);
  if (!Number.isFinite(range))
    throw new RangeError("Range calculation produced a non-finite result.");
  return range;
}

export function calculateAzimuth(enu) {
  const { east, north } = validateENU(enu);
  if (east === 0 && north === 0) return 0;
  const azimuthDegrees =
    (Math.atan2(east, north) * DEGREES_PER_RADIAN + 360) % 360;
  return azimuthDegrees >= 360 - 1e-9 ? 0 : azimuthDegrees;
}

export function calculateElevation(enu) {
  const { east, north, up } = validateENU(enu);
  if (east === 0 && north === 0 && up === 0) return 0;
  const horizontalDistance = Math.hypot(east, north);
  return Math.atan2(up, horizontalDistance) * DEGREES_PER_RADIAN;
}

export function calculateRadarParameters(target, observer) {
  if (!target || !observer)
    throw new TypeError("Target and observer geodetic positions are required.");
  const observerECEF = geodeticToECEF(
    observer.latitude,
    observer.longitude,
    observer.altitude,
  );
  const targetECEF = geodeticToECEF(
    target.latitude,
    target.longitude,
    target.altitude,
  );
  const difference = calculateECEFDifference(targetECEF, observerECEF);
  const enu = ecefToENU(
    difference,
    observer.latitude,
    observer.longitude,
  );
  const range = calculateRange(enu);
  return {
    ...enu,
    range,
    rangeKm: range / 1000,
    azimuth: calculateAzimuth(enu),
    elevation: calculateElevation(enu),
  };
}

export function calculateGpsParameters(gpsRecord, referenceData) {
  const parameters = calculateRadarParameters(gpsRecord, referenceData);
  return {
    ...gpsRecord,
    ...parameters,
    sensorReference: referenceData.sensorReference,
  };
}
