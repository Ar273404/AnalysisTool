import { createGpsRecord } from "../../models/GpsRecord";

function igcDate(value) {
  const match = /^HFDTE(\d{2})(\d{2})(\d{2})/i.exec(value || "");
  if (!match) return null;
  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const shortYear = Number(yearText);
  const year = shortYear >= 80 ? 1900 + shortYear : 2000 + shortYear;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    : null;
}

export function parseIgc(content) {
  const lines = content.split(/\r\n|\r|\n/);
  const date = lines.map(igcDate).find(Boolean) || null;
  const records = [];
  let totalCount = 0;
  let invalidCount = 0;
  let rolloverDays = 0;
  let previousSecondsOfDay = null;

  for (const rawData of lines) {
    const line = rawData.trim();
    if (!/^B/.test(line)) continue;
    totalCount++;
    if (!date) {
      invalidCount++;
      continue;
    }
    const match =
      /^B(\d{2})(\d{2})(\d{2})(\d{2})(\d{5})([NS])(\d{3})(\d{5})([EW])([AV])/.exec(line);
    if (!match || line.length < 35) {
      invalidCount++;
      continue;
    }
    const [, hh, mm, ss, latDeg, latMin, latHem, lonDeg, lonMin, lonHem] = match;
    const latitudeMagnitude = Number(latDeg) + Number(latMin) / 60000;
    const longitudeMagnitude = Number(lonDeg) + Number(lonMin) / 60000;
    const latitude = latHem === "S" ? -latitudeMagnitude : latitudeMagnitude;
    const longitude = lonHem === "W" ? -longitudeMagnitude : longitudeMagnitude;
    const pressureText = line.slice(25, 30).trim();
    const gpsText = line.slice(30, 35).trim();
    const pressure = /^[+-]?\d+$/.test(pressureText)
      ? Number(pressureText)
      : null;
    const gps = /^[+-]?\d+$/.test(gpsText) ? Number(gpsText) : null;
    const altitude = gps !== null && gps !== -9999 ? gps : pressure;
    if (
      Number(latMin) >= 60000 ||
      Number(lonMin) >= 60000 ||
      Number(hh) > 23 ||
      Number(mm) > 59 ||
      Number(ss) > 59 ||
      match[10] !== "A" ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      altitude === null ||
      !Number.isFinite(altitude) ||
      altitude === -9999
    ) {
      invalidCount++;
      continue;
    }
    const time = `${hh}:${mm}:${ss}`;
    const secondsOfDay = Number(hh) * 3600 + Number(mm) * 60 + Number(ss);
    if (
      previousSecondsOfDay !== null &&
      previousSecondsOfDay - secondsOfDay > 12 * 3600
    )
      rolloverDays++;
    previousSecondsOfDay = secondsOfDay;
    const recordDate = date
      ? new Date(
          Date.parse(`${date}T00:00:00Z`) + rolloverDays * 86400000,
        )
          .toISOString()
          .slice(0, 10)
      : null;
    records.push(
      createGpsRecord({
        timestamp: recordDate ? `${recordDate}T${time}Z` : time,
        time,
        latitude,
        longitude,
        altitude,
        sourceFormat: "IGC",
        rawData: line,
      }),
    );
  }
  return { records, invalidCount, totalCount };
}
