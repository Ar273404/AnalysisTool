export const dwellRegistry = {
  trackDwells: [
    { name: "Track Request Dwell", id: 80 },
    { name: "New Born Track Dwell", id: 83 },
    { name: "Assigned Track Dwell", id: 144 },
    { name: "Acquisition Pattern", id: 145 },
    { name: "Re-Acquisition Pattern", id: 146 },
    { name: "Track Initialize Request", id: 113 },
    { name: "OJA SAD Dwell", id: 96 },
  ],
  urgentDwells: [
    { name: "Search Confirm Request", id: 17 },
    { name: "Track Confirm Request", id: 81 },
    { name: "Repeated Track Request", id: 86 },
    { name: "STROBE Confirm Dwell Request", id: 158 },
  ],
  searchDwells: [{ name: "Search Dwell", id: 16 }],
  ojaDwells: [{ name: "OJA Dwell", id: 100 }],
  calibrationDwells: [
    { name: "Calibration Dwell", id: null },
    { name: "Global Noise Calib Dwell", id: null },
  ],
};

export const dwellGroups = [
  {
    label: "Track Dwells",
    dwells: dwellRegistry.trackDwells,
    priority: 1,
  },
  {
    label: "Urgent Dwells",
    dwells: dwellRegistry.urgentDwells,
    priority: 2,
  },
  {
    label: "Search Dwell",
    dwells: dwellRegistry.searchDwells,
    priority: 3,
  },
  {
    label: "OJA Dwell",
    dwells: dwellRegistry.ojaDwells,
    priority: 4,
  },
  {
    label: "Calibration",
    dwells: dwellRegistry.calibrationDwells,
    priority: 5,
  },
];

export const getDwellById = (id) => {
  for (const category of Object.values(dwellRegistry)) {
    const dwell = category.find((d) => d.id === id);
    if (dwell) return dwell;
  }
  return null;
};

export const getDwellByName = (name) => {
  for (const category of Object.values(dwellRegistry)) {
    const dwell = category.find((d) => d.name === name);
    if (dwell) return dwell;
  }
  return null;
};

export const getAllDwells = () => {
  return Object.values(dwellRegistry).flat();
};

export const getDwellIdsFromNames = (names) => {
  return names.map((name) => {
    const dwell = getDwellByName(name);
    return dwell ? dwell.id : null;
  }).filter((id) => id !== null);
};
