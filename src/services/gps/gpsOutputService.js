export function gpsRecordsToTxt(records) {
  const header = [
    "Record",
    "Timestamp",
    "Elapsed Time (sec)",
    "Latitude",
    "Longitude",
    "Altitude (m)",
    "East (m)",
    "North (m)",
    "Up (m)",
    "Range (m)",
    "Range (km)",
    "Azimuth (deg)",
    "Elevation (deg)",
    "Sensor Reference",
  ];
  const rows = records.map((record) =>
    [
      record.recordNumber,
      record.timestamp,
      record.elapsedSeconds,
      record.latitude,
      record.longitude,
      record.altitude,
      record.east,
      record.north,
      record.up,
      record.range,
      record.rangeKm,
      record.azimuth,
      record.elevation,
      record.sensorReference,
    ].join("\t"),
  );
  return [header.join("\t"), ...rows].join("\n");
}

export function downloadText(content, fileName, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
