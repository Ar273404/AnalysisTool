/**
 * Utility Tool Data Exporter
 * Handles preservation and export of complete dwell monitoring session data
 */

export function createDwellParametersTable(packetHistory, tableColumns) {
  if (!Array.isArray(packetHistory) || packetHistory.length === 0) {
    return { columns: [], rows: [] };
  }

  const columns = tableColumns.map((col) => ({
    key: col.key,
    label: col.label,
  }));

  const rows = packetHistory.map((record) => {
    const row = {};
    for (const column of columns) {
      row[column.key] = formatTableValue(record[column.key]);
    }
    return row;
  });

  return { columns, rows };
}

export function createPacketHistoryTable(packetHistory) {
  if (!Array.isArray(packetHistory) || packetHistory.length === 0) {
    return { columns: [], rows: [] };
  }

  const allKeys = new Set();
  for (const record of packetHistory) {
    if (typeof record === "object" && record !== null) {
      Object.keys(record).forEach((key) => allKeys.add(key));
    }
  }

  const columnOrder = [
    "timestamp",
    "dwellId",
    "dwellName",
    "dwellType",
    "dwellRequestId",
    "playStatus",
    "positionNo",
    "fenceNo",
    "sectorNo",
    "azimuth",
    "elevation",
    "releaseTime",
    "deadline",
    "duration",
    "sir",
    "stmExecTime",
    "opFreq",
    "pulses",
    "fillPulses",
    "prt",
    "pulseWidth",
    "rangeCells",
  ];

  const columns = columnOrder
    .filter((key) => allKeys.has(key))
    .map((key) => ({
      key,
      label: keyToLabel(key),
    }));

  for (const key of Array.from(allKeys)) {
    if (!columnOrder.includes(key)) {
      columns.push({
        key,
        label: keyToLabel(key),
      });
    }
  }

  const rows = packetHistory.map((record) => {
    const row = {};
    for (const column of columns) {
      row[column.key] = formatTableValue(record[column.key]);
    }
    return row;
  });

  return { columns, rows };
}

export function createMonitoringSessionData(operation) {
  if (!operation || !operation.data) {
    return null;
  }

  const data = operation.data;
  const result = {
    sessionInfo: {
      operation: operation.operation || "Signal and PRI monitoring session",
      module: operation.module,
      mode: operation.mode || "LIVE",
      createdAt: operation.createdAt,
      description: operation.description,
    },
    configuration: {
      startTime: data.startTime,
      stopTime: data.stopTime,
      selectedDwells: data.configuration?.selectedDwells || [],
    },
    statistics: {
      packetCount: data.packetCount ?? 0,
      receivingDwellCount: data.receivingDwellCount ?? 0,
      dwellRecordCount: Array.isArray(data.dwells) ? data.dwells.length : 0,
      packetHistoryCount: Array.isArray(data.packetHistory)
        ? data.packetHistory.length
        : 0,
    },
    dwellParameters: createDwellParametersTable(data.packetHistory || [], [
      { key: "timestamp", label: "Received" },
      { key: "dwellId", label: "Dwell ID" },
      { key: "dwellName", label: "Dwell Name" },
      { key: "dwellType", label: "Dwell Type" },
      { key: "dwellRequestId", label: "Dwell Request ID" },
      { key: "playStatus", label: "Play Status" },
      { key: "positionNo", label: "Position No." },
      { key: "fenceNo", label: "Fence No." },
      { key: "sectorNo", label: "Sector No." },
      { key: "azimuth", label: "Azimuth" },
      { key: "elevation", label: "Elevation" },
      { key: "releaseTime", label: "Release Time" },
      { key: "deadline", label: "Deadline" },
      { key: "duration", label: "Duration (ms)" },
      { key: "sir", label: "SIR (dB)" },
      { key: "stmExecTime", label: "STM Exec Time" },
      { key: "opFreq", label: "Op Frequency" },
      { key: "pulses", label: "Pulses" },
      { key: "fillPulses", label: "Fill Pulses" },
      { key: "prt", label: "PRT" },
      { key: "pulseWidth", label: "Pulse Width" },
      { key: "rangeCells", label: "Range Cells" },
    ]),
    packetHistory: createPacketHistoryTable(data.packetHistory || []),
    warnings: data.warnings || operation.warnings || [],
    historyNote: data.historyNote || null,
  };

  return result;
}

function keyToLabel(key) {
  const labels = {
    timestamp: "Received Timestamp",
    dwellId: "Dwell ID",
    dwellName: "Dwell Name",
    dwellType: "Dwell Type",
    dwellRequestId: "Dwell Request ID",
    playStatus: "Play Status",
    positionNo: "Position No.",
    fenceNo: "Fence No.",
    sectorNo: "Sector No.",
    azimuth: "Azimuth",
    elevation: "Elevation",
    releaseTime: "Release Time",
    deadline: "Deadline",
    duration: "Duration (ms)",
    sir: "SIR (dB)",
    stmExecTime: "STM Exec Time",
    opFreq: "Operating Frequency",
    pulses: "Pulses",
    fillPulses: "Fill Pulses",
    prt: "PRT",
    pulseWidth: "Pulse Width",
    rangeCells: "Range Cells",
  };

  return labels[key] || key;
}

export function formatTableValue(value) {
  if (value === null || value === undefined || value === "") {
    return "N/A";
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (typeof value === "number") {
    return String(value);
  }
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => formatTableValue(item)).join(", ");
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value);
}

export function validateSessionData(savedData, exportedData) {
  const issues = [];

  if (
    savedData.statistics?.packetHistoryCount !==
    exportedData.packetHistory?.rows?.length
  ) {
    issues.push(
      `Packet history count mismatch: saved ${savedData.statistics?.packetHistoryCount}, exported ${exportedData.packetHistory?.rows?.length}`,
    );
  }

  if (
    savedData.statistics?.dwellRecordCount !==
    exportedData.dwellParameters?.rows?.length
  ) {
    issues.push(
      `Dwell record count mismatch: saved ${savedData.statistics?.dwellRecordCount}, exported ${exportedData.dwellParameters?.rows?.length}`,
    );
  }

  if (exportedData.dwellParameters?.columns?.length === 0) {
    issues.push("No dwell parameter columns exported");
  }

  if (exportedData.packetHistory?.columns?.length === 0) {
    issues.push("No packet history columns exported");
  }

  return { valid: issues.length === 0, issues };
}
