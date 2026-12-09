export const GPS_SENSOR_REFERENCES = {
  LRDE: {
    altitude: 80,
    latitude: 26.7606,
    longitude: 83.3732,
  },
  Kolar: {
    altitude: 850,
    latitude: 13.1367,
    longitude: 78.1292,
  },
};

export function getGpsSensorReference(name) {
  return GPS_SENSOR_REFERENCES[name] || null;
}
