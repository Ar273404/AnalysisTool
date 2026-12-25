export function playStatus(value) {
  return value === 0 ? "Played" : value === 1 ? "Abort" : "Unknown";
}

export function historyRow({ dwell, decoded, timestamp }) {
  return {
    timestamp,
    dwellId: dwell.id,
    dwellName: dwell.name,
    dwellType: decoded.uDwellType,
    dwellRequestId: decoded.uDwellReqId ?? "",
    playStatus: playStatus(decoded.uDwellPlayedStatus),
    positionNo: decoded.uPositionNo,
    fenceNo: decoded.uFenceNo,
    sectorNo: decoded.uSectorNo,
    azimuth: decoded.fAzimuth,
    elevation: decoded.fElevation,
    releaseTime: decoded.uRelsTm,
    deadline: decoded.uDedlin,
    duration: decoded.fDwellDurtnMiliSec,
    sir: decoded.fSIRDb,
    stmExecTime: decoded.uStmExecutionTm,
    opFreq: decoded.uOperationalFreq,
    pulses: decoded.auNoOfPulses?.[0],
    fillPulses: decoded.auNoOfFillPulses?.[0],
    prt: decoded.auPrtInRngeCells?.[0],
    pulseWidth: decoded.auPulseWidthInRangeCells?.[0],
    rangeCells: decoded.auNoOfRangeCells?.[0],
  };
}

export function selectHistory(rows, query, sortKey) {
  const search = query.trim().toLowerCase();
  return rows.filter((row) =>
    !search || Object.values(row).some((value) => String(value ?? "").toLowerCase().includes(search)),
  ).slice().sort((a, b) => {
    const left = a[sortKey];
    const right = b[sortKey];
    if (typeof left === "number" && typeof right === "number") return left - right;
    return String(left ?? "").localeCompare(String(right ?? ""));
  });
}

export function historyCsv(rows, columns) {
  const escape = (value) => {
    let text = String(value ?? "");
    if (typeof value === "string" && /^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return [
    columns.map((column) => escape(column.label)).join(","),
    ...rows.map((row) => columns.map((column) => escape(row[column.key])).join(",")),
  ].join("\r\n");
}
