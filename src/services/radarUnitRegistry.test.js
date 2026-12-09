import { describe, expect, it } from "vitest";
import {
  convertRadarValue,
  detectRadarUnitsFromCsvHeaders,
  getRadarAxisLabel,
  getRadarUnitInfo,
  getRadarUnitWarning,
  normalizeRadarUnit,
} from "./radarUnitRegistry";

describe("Radar unit registry", () => {
  it("normalizes declared units and converts only supported source units", () => {
    expect(normalizeRadarUnit("range", "meters")).toBe("m");
    expect(convertRadarValue("range", 1500, "m")).toBe(1.5);
    expect(convertRadarValue("speed", 36, "km/h")).toBe(10);
    expect(convertRadarValue("pri", 1.25, "ms")).toBe(1250);
    expect(convertRadarValue("prf", 2, "kHz")).toBe(2000);
    expect(convertRadarValue("elevation", Math.PI, "rad")).toBe(180);
    expect(convertRadarValue("latitude", Math.PI / 2, "rad")).toBe(90);
  });

  it("keeps RCS representations distinct", () => {
    expect(normalizeRadarUnit("rcs", "dBsm")).toBe("dbsm");
    expect(getRadarUnitInfo("rcs", "dBsm").displayUnit).toBe("dBsm");
    expect(getRadarUnitInfo("rcs", "m²").sourceLabel).toBe("m²");
    expect(getRadarUnitInfo("pri", "us").sourceLabel).toBe("µs");
    expect(getRadarUnitInfo("rcs", "m²").displayUnit).toBe("m²");
    expect(convertRadarValue("rcs", -7.465, "dBsm")).toBe(-7.465);
    expect(convertRadarValue("rcs", 0.25, "m²")).toBe(0.25);
  });

  it("does not invent units or convert unconfigured measurements", () => {
    expect(getRadarAxisLabel("elevation", null)).toBe("Elevation");
    expect(convertRadarValue("elevation", 6.35, null)).toBeNull();
    expect(getRadarUnitWarning("elevation", null)).toContain(
      "unit not configured",
    );
    expect(getRadarAxisLabel("range", "furlong")).toBe("Range (furlong)");
    expect(getRadarUnitWarning("range", "furlong")).toContain(
      "not supported for conversion",
    );
  });

  it("detects explicit units from normalized CSV header suffixes", () => {
    expect(
      detectRadarUnitsFromCsvHeaders([
        "  RANGE _ KM ",
        "azimuth_deg",
        "ELEVATION_DEG",
        "Height_m",
        "snr_db",
        "RCS_dBsm",
        "Speed_mps",
        "heading_deg",
        "PRI_us",
        "Timestamp",
        "Time",
        "Track_ID",
      ]),
    ).toEqual({
      range: "km",
      azimuth: "deg",
      elevation: "deg",
      height: "m",
      snr: "db",
      rcs: "dbsm",
      speed: "m/s",
      heading: "deg",
      pri: "us",
    });
  });
});
