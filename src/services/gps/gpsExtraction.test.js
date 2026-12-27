import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { assertSupportedGpsFile, parseGpsContent } from "./gpsDataParser";
import { compassDirection } from "./gpsMotion";
import { gpsRecordsToTxt } from "./gpsOutputService";
import { getDatasetByMode, validateSelectedParameters } from "../plotDataValidationService";
import { createGpsPlotDataset } from "./gpsPlotDatasetService";
import { buildGpsTrajectoryPlot, buildSelectedPlots } from "../analysisPlotService";

const sentence = (body) => {
  let sum = 0;
  for (const character of body) sum ^= character.charCodeAt(0);
  return `$${body}*${sum.toString(16).toUpperCase().padStart(2, "0")}`;
};
const gga = (time, { talker = "GP", lat = "1312.6000", fix = "1", altitude = "1250.0" } = {}) =>
  sentence(`${talker}GGA,${time},${lat},N,07741.4000,E,${fix},11,0.9,${altitude},M,-85.2,M,,`);
const rmc = (time, { talker = "GP", lat = "1312.6000", speed = "240.0", course = "315.0", date = "261226", status = "A" } = {}) =>
  sentence(`${talker}RMC,${time},${status},${lat},N,07741.4000,E,${speed},${course},${date},1.2,W`);
const parse = (lines, name = "log.nmea", newline = "\n") => parseGpsContent(name, lines.join(newline));

describe("NMEA extraction", () => {
  it("merges GGA and RMC into one record with every parameter", () => {
    const parsed = parse([gga("170500.00"), rmc("170500.00")]);
    expect(parsed.format).toBe("NMEA");
    expect(parsed.records).toHaveLength(1);
    const record = parsed.records[0];
    expect(record).toMatchObject({
      timestamp: "2026-12-26T17:05:00.000Z",
      altitude: 1250,
      geoidSeparation: -85.2,
      speedKnots: 240,
      course: 315,
      headingSource: "REPORTED",
      direction: "NW",
      fixQuality: 1,
      satellites: 11,
      hdop: 0.9,
    });
    expect(record.latitude).toBeCloseTo(13.21, 8);
    expect(record.longitude).toBeCloseTo(77.69, 8);
    expect(record.speed).toBeCloseTo(123.46656, 5);
    expect(record.ellipsoidalHeight).toBeCloseTo(1164.8, 6);
    expect(parsed.stats).toMatchObject({ sentences: 2, validGga: 1, validRmc: 1, matched: 1 });
  });

  it("accepts GN talkers, GLL and VTG", () => {
    const parsed = parse([
      gga("170500.00", { talker: "GN" }),
      rmc("170500.00", { talker: "GN" }),
      sentence("GNGLL,1312.7000,N,07741.4000,E,170505.00,A"),
      sentence("GNVTG,90.0,T,,M,10.0,N,18.5,K"),
    ]);
    expect(parsed.records).toHaveLength(2);
    expect(parsed.records[1]).toMatchObject({ speedKnots: 10, course: 90, direction: "E", altitude: null });
  });

  it("keeps GGA-only and RMC-only records without inventing values", () => {
    const parsed = parse([gga("170500.00"), rmc("170505.00", { lat: "1312.9000" })]);
    expect(parsed.records[0]).toMatchObject({ speed: null, speedKnots: null, heading: null });
    expect(parsed.records[1]).toMatchObject({ altitude: null, satellites: null, hdop: null });
  });

  it("keeps an explicit zero speed", () => {
    expect(parse([rmc("170500.00", { speed: "0.0" })]).records[0].speed).toBe(0);
  });

  it("accepts a sentence without a checksum", () => {
    const parsed = parse([gga("170500.00").split("*")[0]]);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.stats.sentencesWithoutChecksum).toBe(1);
  });

  it("rejects an invalid checksum with the line number", () => {
    const parsed = parse([gga("170500.00"), gga("170505.00").replace(/..$/, "00")]);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.invalidCount).toBe(1);
    expect(parsed.errors[0]).toMatchObject({ line: 2 });
    expect(parsed.errors[0].reason).toContain("checksum mismatch");
  });

  it("explains an invalid fix instead of silently returning nothing", () => {
    const parsed = parse([gga("170500.00", { fix: "0" }), rmc("170500.00", { status: "V" })]);
    expect(parsed.records).toHaveLength(0);
    expect(parsed.errors.map((error) => error.reason).join(" ")).toMatch(/no GPS fix.*status is "V"/);
  });

  it("rejects out-of-range coordinates", () => {
    const parsed = parse([gga("170500.00", { lat: "9912.0000" }), gga("170505.00", { lat: "1275.0000" })]);
    expect(parsed.records).toHaveLength(0);
    expect(parsed.errors.map((error) => error.line)).toEqual([1, 2]);
  });

  it("keeps missing altitude or speed as null", () => {
    const parsed = parse([gga("170500.00", { altitude: "" }), rmc("170500.00", { speed: "" })]);
    expect(parsed.records[0]).toMatchObject({ altitude: null, speed: null, ellipsoidalHeight: null });
    expect(parsed.missingParameterCount).toBe(2);
  });

  it("does not create duplicate records for repeated sentences", () => {
    const parsed = parse([gga("170500.00"), rmc("170500.00"), gga("170500.00"), rmc("170500.00")]);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.duplicateCount).toBe(2);
  });

  it("rolls the date over midnight", () => {
    const parsed = parse([rmc("235959.00", { date: "311226" }), gga("000001.00")]);
    expect(parsed.records.map((record) => record.timestamp)).toEqual([
      "2026-12-31T23:59:59.000Z",
      "2027-01-01T00:00:01.000Z",
    ]);
  });

  it.each([["CRLF", "\r\n"], ["LF", "\n"], ["CR", "\r"]])("reads %s line endings, BOM and blank lines", (_, newline) => {
    const parsed = parse(["﻿  " + gga("170500.00") + "  ", "", gga("170505.00")], "log.txt", newline);
    expect(parsed.records).toHaveLength(2);
  });

  it("reads NMEA with a log prefix and ignores prose that mentions sentences", () => {
    const parsed = parse([
      `2026-12-26 17:05:00 ${gga("170500.00")}`,
      "The $GPGGA sentence holds altitude",
      "Example $GPGGA,170500.00 written inside notes",
    ], "log.log");
    expect(parsed.records).toHaveLength(1);
    expect(parsed.invalidCount).toBe(0);
    expect(parsed.warnings).toHaveLength(1);
  });

  it("calculates heading only between separated positions when none is reported", () => {
    const parsed = parse([
      gga("170500.00"),
      gga("170505.00"),
      gga("170510.00", { lat: "1313.6000" }),
    ]);
    expect(parsed.records.map((record) => record.headingSource)).toEqual([null, null, "CALCULATED"]);
    expect(parsed.records[2].direction).toBe("N");
  });
});

describe("Text and CSV extraction", () => {
  it.each([
    ["comma", ","],
    ["tab", "\t"],
    ["semicolon", ";"],
    ["whitespace", " "],
  ])("reads %s separated columns from a .txt file", (_, separator) => {
    const parsed = parse([
      ["Time", "Lat", "Lon", "Alt", "Speed", "COG"].join(separator),
      ["17:05:00", "13.21", "77.69", "1250", "240", "315"].join(separator),
    ], "data.txt");
    expect(parsed.records[0]).toMatchObject({
      latitude: 13.21, altitude: 1250, speedKnots: 240, heading: 315, direction: "NW",
    });
    expect(parsed.warnings[0].reason).toContain("read as knots");
  });

  it("converts units declared in the header", () => {
    const record = parse([
      "UTC,Latitude,Long,Height (ft),Velocity (m/s),Track ID",
      "2026-12-26T17:05:00Z,13.21,77.69,1000,100,A1",
    ], "data.csv").records[0];
    expect(record.altitude).toBeCloseTo(304.8, 6);
    expect(record.speed).toBe(100);
    expect(record.speedKnots).toBeCloseTo(194.3846, 3);
    expect(record.trackId).toBe("A1");
  });

  it("keeps rows with missing optional values and reports bad rows by line", () => {
    const parsed = parse([
      "Timestamp,Latitude,Longitude",
      "17:05:00,13.21,77.69",
      "17:05:05,95,77.69",
    ], "data.txt");
    expect(parsed.records[0]).toMatchObject({ altitude: null, speed: null });
    expect(parsed.errors).toEqual([expect.objectContaining({ line: 3 })]);
  });

  it("reads columns that include raw NMEA text", () => {
    const parsed = parse([
      "point_id,utc_timestamp,latitude_deg,longitude_deg,gps_altitude_m,gps_altitude_ft,ground_speed_kts,track_heading_deg,raw_nmea_gpgga",
      `1,2026-12-26T17:05:00Z,13.21,77.69,1250.0,4101.1,240.0,315.0,"${gga("170500.00")}"`,
    ], "track.csv");
    expect(parsed.format).toBe("CSV");
    expect(parsed.records[0]).toMatchObject({ altitude: 1250, speedKnots: 240, heading: 315 });
  });
});

describe("File rejection", () => {
  it("rejects empty, unsupported, binary and unrecognised files with a reason", () => {
    expect(() => parseGpsContent("a.nmea", "  \n ")).toThrow("empty");
    expect(() => parseGpsContent("a.exe", gga("170500.00"))).toThrow("Unsupported file type");
    expect(() => parseGpsContent("a.txt", "PK\u0003\u0004\u0000\u0000")).toThrow("binary");
    expect(() => parseGpsContent("a.txt", "meeting notes\nnothing here")).toThrow("No GPS data was recognised");
    expect(() => assertSupportedGpsFile("a.txt", "application/pdf")).toThrow("Unsupported file content");
    expect(() => assertSupportedGpsFile("a.GPS", "")).not.toThrow();
  });
});

describe("Compass directions", () => {
  it("maps the sixteen points", () => {
    const names = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(" ");
    names.forEach((name, index) => expect(compassDirection(index * 22.5)).toBe(name));
    expect(compassDirection(359)).toBe("N");
    expect(compassDirection(null)).toBeNull();
  });
});

describe("Plot integration", () => {
  const toPlotRecords = (parsed) =>
    createGpsPlotDataset(parsed.records.map((record, index) => ({ ...record, elapsedSeconds: index * 5 }))).records;

  it("passes altitude, speed and heading to the time plots and trajectory", () => {
    const records = toPlotRecords(parse([
      gga("170500.00"), rmc("170500.00"),
      gga("170505.00"), rmc("170505.00", { speed: "243.8", course: "316.0" }),
    ]));
    const { plots } = buildSelectedPlots(
      [["timeVsAltitude"], ["timeVsSpeed"], ["timeVsHeading"]],
      records, [], null, { enabled: false }, {}, "GPS_ONLY",
    );
    expect(plots.map((plot) => plot.points.map((point) => Math.round(point.y)))).toEqual([
      [1250, 1250], [123, 125], [315, 316],
    ]);
    expect(buildGpsTrajectoryPlot(records).points).toHaveLength(2);
  });

  it("writes height, speed and heading to the TXT export, readable again", () => {
    const [record] = parse([gga("170500.00"), rmc("170500.00")]).records;
    const text = gpsRecordsToTxt([{ ...record, recordNumber: 1, elapsedSeconds: 0 }]);
    const again = parseGpsContent("export.txt", text).records[0];
    expect(again).toMatchObject({ altitude: 1250, speedKnots: 240, heading: 315, satellites: 11 });
  });

  it("treats GPS altitude as Height and m/s as Speed, without warnings", () => {
    const records = createGpsPlotDataset(
      parse([gga("170500.00"), rmc("170500.00")]).records
        .map((record) => ({ ...record, elapsedSeconds: 0, rangeKm: 12 })),
    ).records;
    const options = [["timeVsHeight"], ["rangeVsHeight"], ["timeVsSpeed"]];
    const validation = validateSelectedParameters(options, getDatasetByMode("GPS_ONLY", records, []));
    expect(validation.missing).toEqual([]);
    const { plots } = buildSelectedPlots(options, records, [], null, { enabled: false }, {}, "GPS_ONLY");
    expect(plots.map((plot) => [plot.yAxisLabel, Math.round(plot.points[0].y)])).toEqual([
      ["Height / Altitude MSL (m)", 1250],
      ["Height / Altitude MSL (m)", 1250],
      ["Speed (m/s)", 123],
    ]);
    expect(plots[0].title).toBe("Time vs Height");
  });

  it("separates multiple track IDs into their own series", () => {
    const records = toPlotRecords(parse([
      "Timestamp,Latitude,Longitude,Altitude,Track ID",
      "17:05:00,13.0,77.0,100,A",
      "17:05:00,14.0,78.0,200,B",
      "17:05:05,13.1,77.0,110,A",
      "17:05:05,14.1,78.0,210,B",
    ], "tracks.csv"));
    expect(records.map((record) => record.heading === null)).toEqual([true, true, false, false]);
    const trajectory = buildGpsTrajectoryPlot(records);
    expect(trajectory.series).toEqual(["GPS A", "GPS B"]);
    expect(trajectory.statistics.trajectoryDistanceMeters).toBeLessThan(30000);
    const altitude = buildSelectedPlots(
      [["timeVsAltitude"]], records, [], null, { enabled: false }, {}, "GPS_ONLY",
    ).plots[0];
    expect(altitude.series).toEqual(["GPS A", "GPS B"]);
  });
});

const userFiles = `${process.env.USERPROFILE}/Downloads/flight_gps_raw_nmea_20_points`;

describe("Supplied flight logs", () => {
  it.each([".nmea", ".txt"])("extracts 20 matched records from the %s file", (extension) => {
    if (!existsSync(userFiles + extension)) return;
    const parsed = parseGpsContent(`flight${extension}`, readFileSync(userFiles + extension, "utf8"));
    expect(parsed.records).toHaveLength(20);
    expect(parsed.invalidCount).toBe(0);
    expect(parsed.stats.matched).toBe(20);
    expect(parsed.records[0]).toMatchObject({ timestamp: "2026-12-26T17:05:00.000Z", altitude: 1250, speedKnots: 240 });
    expect(parsed.records[19]).toMatchObject({ timestamp: "2026-12-26T17:06:35.000Z", altitude: 2171.5, speedKnots: 312.2, direction: "NW" });
    expect(parsed.records[19].latitude).toBeCloseTo(13.311992, 6);
    expect(parsed.records[19].longitude).toBeCloseTo(77.595338, 6);
  });
});
