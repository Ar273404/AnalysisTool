const unitDefinitions = {
  range: {
    name: "Range",
    units: {
      km: {
        label: "km",
        aliases: ["km", "kilometer", "kilometers", "kilometre", "kilometres"],
        convert: (value) => value,
      },
      m: {
        label: "km",
        aliases: ["m", "meter", "meters", "metre", "metres"],
        convert: (value) => value / 1000,
      },
    },
  },
  azimuth: {
    name: "Azimuth",
    units: {
      deg: {
        label: "deg",
        aliases: ["deg", "degree", "degrees", "°"],
        convert: (value) => value,
      },
      rad: {
        label: "deg",
        aliases: ["rad", "radian", "radians"],
        convert: (value) => value * (180 / Math.PI),
      },
    },
  },
  elevation: {
    name: "Elevation",
    units: {
      deg: {
        label: "deg",
        aliases: ["deg", "degree", "degrees", "°"],
        convert: (value) => value,
      },
      rad: {
        label: "deg",
        aliases: ["rad", "radian", "radians"],
        convert: (value) => value * (180 / Math.PI),
      },
    },
  },
  height: {
    name: "Radar Height",
    units: {
      m: {
        label: "m",
        aliases: ["m", "meter", "meters", "metre", "metres"],
        convert: (value) => value,
      },
      km: {
        label: "m",
        aliases: ["km", "kilometer", "kilometers", "kilometre", "kilometres"],
        convert: (value) => value * 1000,
      },
    },
  },
  snr: {
    name: "SNR",
    units: {
      db: {
        label: "dB",
        aliases: ["db"],
        convert: (value) => value,
      },
    },
  },
  rcs: {
    name: "RCS",
    units: {
      m2: {
        label: "m²",
        aliases: ["m2", "m^2", "m²", "squaremeter", "squaremeters", "squaremetre", "squaremetres"],
        convert: (value) => value,
      },
      dbsm: {
        label: "dBsm",
        aliases: ["dbsm"],
        convert: (value) => value,
      },
    },
  },
  speed: {
    name: "Speed",
    units: {
      "m/s": {
        label: "m/s",
        aliases: ["m/s", "mps", "meter/second", "meters/second", "metre/second", "metres/second"],
        convert: (value) => value,
      },
      "km/h": {
        label: "m/s",
        aliases: ["km/h", "kmh", "kph", "kilometer/hour", "kilometers/hour", "kilometre/hour", "kilometres/hour"],
        convert: (value) => value / 3.6,
      },
    },
  },
  heading: {
    name: "Heading",
    units: {
      deg: {
        label: "deg",
        aliases: ["deg", "degree", "degrees", "°"],
        convert: (value) => value,
      },
      rad: {
        label: "deg",
        aliases: ["rad", "radian", "radians"],
        convert: (value) => value * (180 / Math.PI),
      },
    },
  },
  latitude: {
    name: "Latitude",
    units: {
      deg: {
        label: "deg",
        aliases: ["deg", "degree", "degrees", "°"],
        convert: (value) => value,
      },
      rad: {
        label: "deg",
        aliases: ["rad", "radian", "radians"],
        convert: (value) => value * (180 / Math.PI),
      },
    },
  },
  longitude: {
    name: "Longitude",
    units: {
      deg: {
        label: "deg",
        aliases: ["deg", "degree", "degrees", "°"],
        convert: (value) => value,
      },
      rad: {
        label: "deg",
        aliases: ["rad", "radian", "radians"],
        convert: (value) => value * (180 / Math.PI),
      },
    },
  },
  pri: {
    name: "PRI",
    units: {
      us: {
        label: "µs",
        aliases: ["us", "μs", "µs", "microsecond", "microseconds"],
        convert: (value) => value,
      },
      ms: {
        label: "µs",
        aliases: ["ms", "millisecond", "milliseconds"],
        convert: (value) => value * 1000,
      },
      s: {
        label: "µs",
        aliases: ["s", "sec", "second", "seconds"],
        convert: (value) => value * 1_000_000,
      },
    },
  },
  prf: {
    name: "PRF",
    units: {
      hz: {
        label: "Hz",
        aliases: ["hz", "hertz"],
        convert: (value) => value,
      },
      khz: {
        label: "Hz",
        aliases: ["khz", "kilohertz"],
        convert: (value) => value * 1000,
      },
      mhz: {
        label: "Hz",
        aliases: ["mhz", "megahertz"],
        convert: (value) => value * 1_000_000,
      },
    },
  },
};

const csvHeaderUnits = {
  rangekm: ["range", "km"],
  azimuthdeg: ["azimuth", "deg"],
  elevationdeg: ["elevation", "deg"],
  heightm: ["height", "m"],
  snrdb: ["snr", "dB"],
  rcsdbsm: ["rcs", "dBsm"],
  speedmps: ["speed", "m/s"],
  headingdeg: ["heading", "deg"],
  prius: ["pri", "µs"],
};

const csvHeaderFields = {
  range: "range",
  distance: "range",
  azimuth: "azimuth",
  elevation: "elevation",
  height: "height",
  radarheight: "height",
  snr: "snr",
  rcs: "rcs",
  speed: "speed",
  heading: "heading",
  pri: "pri",
};

function normalizeHeader(value) {
  return String(value)
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export function detectRadarUnitsFromCsvHeaders(headers) {
  const units = {};
  headers.forEach((header) => {
    const text = String(header).replace(/^\uFEFF/, "").trim();
    const normalized = normalizeHeader(text);
    const mapping = csvHeaderUnits[normalized];
    if (mapping) {
      const [field, unit] = mapping;
      units[field] ||= normalizeRadarUnit(field, unit);
      return;
    }

    const match = /^(.+?)\s*\(\s*([^()]*)\s*\)$/.exec(text);
    if (!match) return;
    const field = csvHeaderFields[normalizeHeader(match[1])];
    if (field && !units[field])
      units[field] = normalizeRadarUnit(field, match[2]);
  });
  return units;
}

function unitToken(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[μµ]/g, "u")
    .replace(/²/g, "2")
    .replace(/\s+/g, "");
}

export function normalizeRadarUnit(field, rawUnit) {
  if (rawUnit == null || String(rawUnit).trim() === "") return null;
  const token = unitToken(rawUnit);
  const definition = unitDefinitions[field];
  if (!definition) return String(rawUnit).trim();
  for (const [unit, settings] of Object.entries(definition.units)) {
    if (
      [unit, ...settings.aliases].some(
        (alias) => unitToken(alias) === token,
      )
    )
      return unit;
  }
  return String(rawUnit).trim();
}

export function getRadarUnitInfo(field, rawUnit) {
  const sourceUnit = normalizeRadarUnit(field, rawUnit);
  const unitDefinition = unitDefinitions[field];
  if (!sourceUnit)
    return {
      configured: false,
      convertible: false,
      sourceUnit: null,
      sourceLabel: null,
      displayUnit: null,
    };
  const conversion = unitDefinition?.units[sourceUnit];
  const sourceLabels = {
    db: "dB",
    dbsm: "dBsm",
    m2: "m²",
    us: "µs",
    hz: "Hz",
    khz: "kHz",
    mhz: "MHz",
  };
  return {
    configured: true,
    convertible: Boolean(conversion),
    sourceUnit,
    sourceLabel: sourceLabels[sourceUnit] || sourceUnit,
    displayUnit: conversion?.label || sourceUnit,
    convert: conversion?.convert || ((value) => value),
  };
}

export function convertRadarValue(field, value, rawUnit) {
  const numericValue =
    value !== null &&
    value !== undefined &&
    String(value).trim() !== "" &&
    Number.isFinite(Number(value))
      ? Number(value)
      : null;
  if (numericValue === null) return null;
  const info = getRadarUnitInfo(field, rawUnit);
  return info.convertible ? info.convert(numericValue) : null;
}

export function getRadarAxisLabel(field, rawUnit, fallbackName) {
  const definition = unitDefinitions[field];
  const name = definition?.name || fallbackName || field;
  const info = getRadarUnitInfo(field, rawUnit);
  return info.configured ? `${name} (${info.displayUnit})` : name;
}

export function getRadarUnitWarning(field, rawUnit) {
  const definition = unitDefinitions[field];
  const name = definition?.name || field;
  const info = getRadarUnitInfo(field, rawUnit);
  if (!info.configured)
    return `Radar ${name}: unit not configured; raw values are retained without conversion.`;
  if (!info.convertible)
    return `Radar ${name}: declared unit "${info.sourceUnit}" is not supported for conversion; raw values are retained.`;
  return null;
}
