const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const { inflateSync } = require("zlib");
const PDFDocument = require("pdfkit");
const { renderPdf, renderPowerPoint } = require("./reportRenderers");

const MODULES = new Set(["analysis-tools", "data-reader", "utility-tool"]);
const FORMATS = new Set(["pdf", "pptx"]);
const MAX_OPERATION_BYTES = 32 * 1024 * 1024;
const COLORS = {
  navy: "102A43",
  blue: "176B87",
  cyan: "19A7AE",
  ink: "243B53",
  muted: "627D98",
  line: "D9E2EC",
  soft: "F3F7FA",
  white: "FFFFFF",
};
const DWELL_FIELD_LABELS = {
  uDwellType: "Dwell Type",
  uDwellPlayedStatus: "Dwell Play Status",
  uPositionNo: "Position Number",
  uFenceNo: "Fence Number",
  uSectorNo: "Sector Number",
  fAzimuth: "Azimuth",
  fElevation: "Elevation",
  uRelsTm: "Release Time",
  uDedlin: "Deadline",
  fDwellDurtnMiliSec: "Dwell Duration (ms)",
  fSIRDb: "SIR (dB)",
  uStmExecutionTm: "STM Execution Time",
  uOperationalFreq: "Operational Frequency",
  auNoOfPulses: "Number of Pulses",
  auNoOfFillPulses: "Number of Fill Pulses",
  auPrtInRngeCells: "PRT (Range Cells)",
  auPulseWidthInRangeCells: "Pulse Width (Range Cells)",
  auNoOfRangeCells: "Number of Range Cells",
};

function reportPalette(theme) {
  if (theme === "Monochrome") {
    return {
      ...COLORS,
      navy: "1F2937",
      blue: "475569",
      cyan: "64748B",
      line: "CBD5E1",
      soft: "F8FAFC",
    };
  }
  if (theme === "Blue Technical") {
    return {
      ...COLORS,
      navy: "0B2B4C",
      blue: "1D4ED8",
      cyan: "0284C7",
      line: "CBD5E1",
      soft: "EFF6FF",
    };
  }
  return COLORS;
}

function safeText(value, fallback = "—") {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) return value.map((item) => safeText(item)).join(", ");
  return JSON.stringify(value);
}

function safeFilePart(value) {
  const result = String(value || "Report")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 72);
  return result || "Report";
}

async function ensureManagedDirectory(root, parts) {
  let directory = root;
  for (const part of parts) {
    directory = path.join(directory, part);
    try {
      await fs.promises.mkdir(directory);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const stat = await fs.promises.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(`Workspace directory is not a real directory: ${directory}`);
    }
  }
  return directory;
}

function flattenRows(value, prefix = "") {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    if (value.length > 12) {
      return [[prefix || "Items", `${value.length} items (details retained in workspace)`]];
    }
    return value.flatMap((item, index) =>
      flattenRows(item, `${prefix}[${index}]`),
    );
  }
  if (typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) => {
      const label = DWELL_FIELD_LABELS[key] || key;
      const displayValue =
        key === "uDwellPlayedStatus" && item === 0
          ? "Played"
          : key === "uDwellPlayedStatus" && item === 1
            ? "Abort"
            : item;
      return flattenRows(displayValue, prefix ? `${prefix} · ${label}` : label);
    });
  }
  return [[prefix || "Value", safeText(value)]];
}

function operationRows(operation) {
  const details = {};
  if (operation.inputFiles?.length) details["Input files"] = operation.inputFiles;

  // Use human-readable configuration instead of raw config
  const readableConfig = getHumanReadableConfig(operation);
  if (readableConfig.length > 0) {
    // Convert array of [key, value] pairs back to object for proper flattening
    const configObj = {};
    for (const [key, value] of readableConfig) {
      configObj[key] = value;
    }
    details["Configuration"] = configObj;
  }

  if (operation.warnings?.length) details.Warnings = operation.warnings;
  details.Data = operationDataForReport(operation);
  return flattenRows(details);
}

function operationDataForReport(operation) {
  const data = operation.data;

  // Handle utility-tool operations specially - preserve complete data
  if (operation.module === "utility-tool") {
    return {
      startTime: data.startTime,
      stopTime: data.stopTime,
      packetCount: data.packetCount,
      dwellCount: Array.isArray(data.dwells) ? data.dwells.length : 0,
      packetHistoryCount: Array.isArray(data.packetHistory) ? data.packetHistory.length : 0,
      allRecordsIncluded: data.allRecordsIncluded === true ? "Yes" : "No",
      mode: operation.mode,
    };
  }

  if (!Array.isArray(data?.plots)) return data;
  const { plots, sourceData, ...otherData } = data;
  return {
    ...otherData,
    sourceData: sourceData
      ? "Original source records retained in the Report Workspace."
      : undefined,
    ...(plots.length ? { plots: `${plots.length} selected plot(s) included below.` } : {}),
  };
}

function operationsForSections(operations, configuredSections) {
  if (!Array.isArray(configuredSections)) return operations;
  const sections = new Set(configuredSections);
  const resultSections = [
    "Analysis Tools Results", "GPS Analysis", "Radar Track Analysis",
    "Combined GPS and Radar Analysis", "Data Reader Results",
    "Channel-wise Monitoring Details", "Utility Tool Results", "Dwell Monitoring Details",
  ];
  if (!resultSections.some((section) => sections.has(section))) return operations;
  return operations.filter((operation) => {
    const operationName = operation.operation.toLowerCase();
    if (operation.module === "analysis-tools") {
      const mode = operation.configuration?.mode;
      const combined = mode === "GPS_RADAR_COMBINED" || operationName.includes("combined");
      const gps = mode === "GPS_ONLY" || (!combined && operationName.includes("gps"));
      const radar = mode === "RADAR_ONLY" || (!combined && operationName.includes("radar"));
      return (
        sections.has("Analysis Tools Results") ||
        (combined && sections.has("Combined GPS and Radar Analysis")) ||
        (gps && sections.has("GPS Analysis")) ||
        (radar && sections.has("Radar Track Analysis"))
      );
    }
    if (operation.module === "data-reader") {
      return (
        sections.has("Data Reader Results") ||
        sections.has("Channel-wise Monitoring Details")
      );
    }
    if (operation.module === "utility-tool") {
      return (
        sections.has("Utility Tool Results") ||
        sections.has("Dwell Monitoring Details")
      );
    }
    return false;
  });
}

function resultSectionsSelected(sections) {
  return !Array.isArray(sections) || sections.some((section) => [
    "Analysis Tools Results",
    "Data Reader Results",
    "Utility Tool Results",
  ].includes(section));
}

function extractDwellMonitoringDetails(operation) {
  if (operation.module !== "utility-tool" || !operation.data) {
    return null;
  }

  const data = operation.data;
  const packetHistory = Array.isArray(data.packetHistory) ? data.packetHistory : [];

  if (packetHistory.length === 0) {
    return null;
  }

  // Extract all unique columns from packet history
  const columnKeys = new Set();
  for (const record of packetHistory) {
    if (typeof record === "object" && record !== null) {
      Object.keys(record).forEach((key) => columnKeys.add(key));
    }
  }

  // Define column order
  const preferredOrder = [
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

  const orderedKeys = preferredOrder.filter((key) => columnKeys.has(key));
  for (const key of Array.from(columnKeys)) {
    if (!orderedKeys.includes(key)) {
      orderedKeys.push(key);
    }
  }

  // Create column metadata
  const columns = orderedKeys.map((key) => ({
    key,
    label: formatColumnLabel(key),
  }));

  // Create table data - optimize for 2 big, professional tables
  const tableChunks = [];

  // Define 2-part split: 12 core params + remaining params
  const corePart1 = [
    "timestamp",       // Received
    "dwellId",         // Dwell ID
    "dwellName",       // Dwell Name
    "dwellType",       // Dwell Type
    "dwellRequestId",  // Dwell Request ID
    "playStatus",      // Play Status
    "positionNo",      // Position No.
    "fenceNo",         // Fence No.
    "sectorNo",        // Sector No.
    "azimuth",         // Azimuth
    "elevation",       // Elevation
    "releaseTime",     // Release Time
  ];

  const part2Start = [
    "deadline",        // Deadline
    "duration",        // Duration
    "sir",             // SIR
    "stmExecTime",     // STM Exec Time
    "opFreq",          // Op Frequency
    "pulses",          // Pulses
    "fillPulses",      // Fill Pulses
    "prt",             // PRT
    "pulseWidth",      // Pulse Width
    "rangeCells",      // Range Cells
  ];

  // Filter to only columns that exist
  const part1Keys = corePart1.filter((k) => columns.some((c) => c.key === k));
  const part2Keys = part2Start.filter((k) => columns.some((c) => c.key === k));

  // Add any remaining columns to part 2
  const usedKeys = new Set([...part1Keys, ...part2Keys]);
  for (const col of columns) {
    if (!usedKeys.has(col.key)) {
      part2Keys.push(col.key);
    }
  }

  // Part 1: Core Identification and Position (12 columns)
  const part1Columns = columns.filter((c) => part1Keys.includes(c.key));
  tableChunks.push({
    title: "PRI Agility Monitoring – Parameters (Part 1 of 2)",
    columns: part1Columns,
    rows: packetHistory.map((record, idx) => {
      const row = { srNo: idx + 1 };
      for (const col of part1Columns) {
        row[col.key] = formatCellValue(record[col.key], col.key);
      }
      return row;
    }),
    columnGroups: [
      { label: "Dwell Information", columns: 4 },    // Received, Dwell ID, Dwell Name, Dwell Type
      { label: "Status", columns: 1 },               // Request ID
      { label: "Identification", columns: 1 },       // Play Status
      { label: "Positioning", columns: 3 },          // Position No., Fence No., Sector No.
      { label: "Angular (°)", columns: 2 },          // Azimuth, Elevation
      { label: "Timing Parameters", columns: 1 },    // Release Time
    ],
    summary: {
      "Total Dwells": packetHistory.length,
      "Played": packetHistory.filter((r) => r.playStatus === "Played").length,
      "Abort": packetHistory.filter((r) => r.playStatus === "Abort").length,
    },
    isDataTable: true,
  });

  // Part 2: Timing, Signal, and Pulse Parameters (10 columns)
  const part2Columns = columns.filter((c) => part2Keys.includes(c.key));
  if (part2Columns.length > 0) {
    tableChunks.push({
      title: "PRI Agility Monitoring – Signal Parameters (Part 2 of 2)",
      columns: part2Columns,
      rows: packetHistory.map((record, idx) => {
        const row = { srNo: idx + 1 };
        for (const col of part2Columns) {
          row[col.key] = formatCellValue(record[col.key], col.key);
        }
        return row;
      }),
      columnGroups: [
        { label: "Signal Parameters", columns: part2Columns.length },
      ],
      summary: {
        "Total Records": packetHistory.length,
        "Avg SIR (dB)": (
          packetHistory.reduce((sum, r) => sum + (parseFloat(r.sir) || 0), 0) / packetHistory.length
        ).toFixed(2),
      },
      isDataTable: true,
    });
  }

  return {
    sessionInfo: {
      startTime: data.startTime,
      stopTime: data.stopTime,
      packetCount: data.packetCount,
      totalRecords: packetHistory.length,
    },
    tableChunks,
  };
}

function formatColumnLabel(key) {
  const labels = {
    timestamp: "Received",
    dwellId: "Dwell ID",
    dwellName: "Dwell Name",
    dwellType: "Dwell Type",
    dwellRequestId: "Dwell Request ID",
    playStatus: "Play Status",
    positionNo: "Position No.",
    fenceNo: "Fence No.",
    sectorNo: "Sector No.",
    azimuth: "Azimuth (°)",
    elevation: "Elevation (°)",
    releaseTime: "Release Time",
    deadline: "Deadline",
    duration: "Duration (ms)",
    sir: "SIR (dB)",
    stmExecTime: "STM Exec Time",
    opFreq: "Op Frequency",
    pulses: "Pulses",
    fillPulses: "Fill Pulses",
    prt: "PRT",
    pulseWidth: "Pulse Width",
    rangeCells: "Range Cells",
  };
  return labels[key] || key;
}

function formatCellValue(value, fieldName = "") {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  // For numbers, apply smart formatting based on field name
  if (typeof value === "number") {
    const fieldLower = String(fieldName).toLowerCase();

    // Angles: 2 decimal places
    if (fieldLower.includes('azimuth') || fieldLower.includes('elevation')) {
      return value.toFixed(2);
    }

    // IDs and counts: integer
    if (fieldLower.includes('id') || fieldLower.includes('dwell') ||
        fieldLower.includes('fence') || fieldLower.includes('sector') ||
        fieldLower.includes('position') || fieldLower.includes('count')) {
      return String(Math.round(value));
    }

    // Durations and times: 2 decimal places
    if (fieldLower.includes('duration') || fieldLower.includes('time') || fieldLower.includes('exec')) {
      return value.toFixed(2);
    }

    // Signal values: 2 decimal places
    if (fieldLower.includes('sir') || fieldLower.includes('freq') || fieldLower.includes('pulses')) {
      return value.toFixed(2);
    }

    // Other numbers: use appropriate precision
    return String(value);
  }

  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((v) => formatCellValue(v, fieldName)).join(", ");
  }

  return String(value);
}

function generateProfessionalTOC(sections) {
  if (!Array.isArray(sections) || sections.length === 0) {
    return [];
  }

  const tocEntries = sections.map((section, index) => ({
    title: section.title,
    page: index + 2, // +2 because page 1 is cover
    level: section.level || 0,
  }));

  return [
    {
      title: "TABLE OF CONTENTS",
      paragraphs: [],
      isTOC: true,
      tocEntries: tocEntries,
    },
  ];
}

function generateExecutiveSummary(operations) {
  const totalOps = operations.length;
  const plotCount = operations.reduce((sum, op) => sum + (op.data?.plots?.length || 0), 0);
  const tracks = new Set();
  const files = new Set();

  operations.forEach((op) => {
    if (op.configuration?.selectedTrackIds) {
      op.configuration.selectedTrackIds.forEach((id) => tracks.add(id));
    }
    if (op.inputFiles) {
      op.inputFiles.forEach((f) => files.add(f));
    }
  });

  const kpis = [
    [`Operations Analyzed`, String(totalOps)],
    [`Selected Plots`, String(plotCount)],
    [`Tracks Analyzed`, String(tracks.size || "N/A")],
    [`Source Files`, String(files.size || "N/A")],
  ];

  return {
    title: "Executive Summary",
    paragraphs: [
      `This report presents a comprehensive analysis of ${totalOps} operation(s) containing ${plotCount} selected plot(s).`,
      `${tracks.size > 0 ? `A total of ${tracks.size} radar track(s) were analyzed.` : ""}`,
      `${files.size > 0 ? `Analysis was performed on ${files.size} source file(s).` : ""}`,
    ],
    kpis: kpis,
  };
}

function getHumanReadableConfig(operation) {
  if (!operation.configuration) return [];

  const config = operation.configuration;
  const readable = [];

  // Analysis mode
  if (config.mode) {
    readable.push(["Analysis Mode", config.mode.replace(/_/g, " ")]);
  }

  // Selected tracks
  if (Array.isArray(config.selectedTrackIds) && config.selectedTrackIds.length > 0) {
    readable.push(["Selected Tracks", config.selectedTrackIds.join(", ")]);
  }

  // Units
  if (config.radarUnits?.range) {
    readable.push(["Range Unit", config.radarUnits.range]);
  }
  if (config.radarUnits?.azimuth) {
    readable.push(["Azimuth Unit", config.radarUnits.azimuth]);
  }
  if (config.radarUnits?.elevation) {
    readable.push(["Elevation Unit", config.radarUnits.elevation]);
  }

  // Offset/scaling
  if (config.offset?.range || config.offset?.azimuth) {
    readable.push(["Offset Applied", "Yes"]);
  }

  return readable;
}

function generateDataDrivenObservations(operation) {
  if (!operation.data?.plots) return [];

  const observations = [];
  for (const plot of operation.data.plots) {
    if (!plot.title || !plot.points) continue;

    const obs = generatePlotObservation(plot);
    if (obs) observations.push(obs);
  }

  return observations;
}

function generatePlotObservation(plot) {
  if (!plot.points || plot.points.length === 0) return null;

  const title = plot.title || "Plot";
  const points = plot.points.filter((p) => p.x !== null && p.y !== null);
  if (points.length === 0) return `${title}: No valid data points.`;

  const xVals = points.map((p) => p.x).filter((x) => typeof x === "number");
  const yVals = points.map((p) => p.y).filter((y) => typeof y === "number");

  if (xVals.length === 0 || yVals.length === 0) {
    return `${title}: Insufficient data for analysis.`;
  }

  const xMin = Math.min(...xVals).toFixed(2);
  const xMax = Math.max(...xVals).toFixed(2);
  const yMin = Math.min(...yVals).toFixed(2);
  const yMax = Math.max(...yVals).toFixed(2);

  const trend =
    yVals[yVals.length - 1] > yVals[0]
      ? "increasing"
      : yVals[yVals.length - 1] < yVals[0]
        ? "decreasing"
        : "stable";

  const xLabel = plot.xAxisLabel || "X";
  const yLabel = plot.yAxisLabel || "Y";

  return `**${title}**: Data shows ${points.length} records with ${yLabel} ranging from ${yMin} to ${yMax}. ${xLabel} spans from ${xMin} to ${xMax}. Overall trend is ${trend}.`;
}

function reportContent(config, operations) {
  const include = (section) => !Array.isArray(config.sections) || config.sections.includes(section);
  const sections = [];
  const facts = reportFacts(operations);
  const modules = facts.modules.map((module) => module.replace(/-/g, " ")).join(", ");
  const plotCount = operations.reduce((count, operation) => count + (operation.data?.plots?.length || 0), 0);
  const tracks = [...new Set(operations.flatMap((operation) => [
    ...(Array.isArray(operation.configuration?.selectedTrackIds) ? operation.configuration.selectedTrackIds : []),
    ...(Array.isArray(operation.data?.plots) ? operation.data.plots : [])
      .flatMap((plot) => Array.isArray(plot.tracks) ? plot.tracks : []),
  ]))];
  if (include("Executive Summary") && config.includeExecutiveSummary !== false) {
    const execSummary = generateExecutiveSummary(operations);
    const section = {
      title: "Executive Summary",
      paragraphs: [
        ...execSummary.paragraphs,
        ...(facts.includesDemo ? ["Note: DEMO/SIMULATED data is included; it is not live system output."] : []),
      ],
    };
    if (execSummary.kpis && execSummary.kpis.length > 0) {
      section.kpiTable = execSummary.kpis;
    }
    sections.push(section);
  }
  if (include("Report Overview")) {
    sections.push({ title: "Report Overview", paragraphs: [
      `${facts.sessions} source session(s); modules: ${modules}.`,
      ...(config.description ? [config.description] : []),
    ] });
  }
  if (resultSectionsSelected(config.sections)) {
    // Group operations by module for module-wise organization
    const operationsByModule = {};
    for (const module of facts.modules) {
      operationsByModule[module] = operations.filter(op => op.module === module);
    }

    // Process each module in order: analysis-tools, data-reader, utility-tool
    const moduleOrder = ['analysis-tools', 'data-reader', 'utility-tool'];
    for (const module of moduleOrder) {
      if (!operationsByModule[module] || operationsByModule[module].length === 0) continue;

      // Add module heading section
      const moduleTitle = module === 'analysis-tools' ? 'Analysis Tool'
                        : module === 'data-reader' ? 'Data Reader'
                        : module === 'utility-tool' ? 'Utility Tool'
                        : module.replace(/-/g, ' ');

      sections.push({
        title: moduleTitle,
        paragraphs: [`This section contains all ${moduleTitle} analysis and monitoring data.`],
      });

      // Add all operations and content for this module
      for (const operation of operationsByModule[module]) {
        const plots = (operation.data?.plots || []).map((plot) => ({
          ...normalizePlot(plot), image: config.plotImages.get(`${operation.id}:${plot.id}`),
        }));

        // Handle utility-tool operations with complete dwell tables (PRI monitoring)
        if (operation.module === "utility-tool" && include("Utility Tool Results")) {
          const dwellDetails = extractDwellMonitoringDetails(operation);
          if (dwellDetails) {
            // Add session header
            sections.push({
              title: operation.operation || operation.module,
              paragraphs: [
                `${operation.module.replace(/-/g, " ")} · ${operation.mode || "LIVE"} · ${operation.createdAt || ""}`,
                ...(operation.description ? [operation.description] : []),
                `Total Records: ${dwellDetails.sessionInfo.totalRecords}`,
              ],
            });

            // Add each table chunk
            for (const tableChunk of dwellDetails.tableChunks) {
              sections.push({
                title: tableChunk.title,
                tables: [
                  {
                    title: tableChunk.title,
                    columns: tableChunk.columns,
                    rows: tableChunk.rows,
                    isDataTable: true,
                    columnGroups: tableChunk.columnGroups,
                    summary: tableChunk.summary,
                  },
                ],
              });
            }
            continue;
          }
        }

        // Handle other operations normally
        if (!operation.description && !plots.length && !operationRows(operation).length) continue;
        sections.push({
          title: operation.operation || operation.module,
          paragraphs: [
            `${operation.module.replace(/-/g, " ")} · ${operation.mode || "LIVE"} · ${operation.createdAt || ""}`,
            ...(operation.description ? [operation.description] : []),
          ],
          plots,
        });
      }
    }
  }
  if (include("Observations")) {
    const observations = [
      ...(facts.packetCountAvailable ? [`Recorded packet count: ${facts.packetCount}.`] : []),
      ...facts.warnings.map((warning) => `Warning: ${warning}`),
    ];

    // Add data-driven observations from plots
    for (const operation of operations) {
      const dataObs = generateDataDrivenObservations(operation);
      observations.push(...dataObs);
    }

    if (observations.length) {
      sections.push({ title: "Observations and Findings", paragraphs: [...new Set(observations)] });
    }
  }
  if (include("Conclusion")) {
    const conclusionPoints = [
      `This report documents the analysis of ${operations.length} operation(s) from ${modules}.`,
      `A total of ${plotCount} plot(s) were generated and are presented in this document.`,
      ...(tracks.length ? [`${tracks.length} distinct radar track(s) were analyzed.`] : []),
      ...(facts.includesDemo ? ["Note: This report includes DEMO/SIMULATED data and is intended for review purposes only."] : []),
      "All data presented reflects the actual values captured during the analysis session.",
    ];
    sections.push({ title: "Conclusion", paragraphs: conclusionPoints });
  }
  if (include("Appendix")) {
    const files = [...new Set(operations.flatMap((operation) => operation.inputFiles || []))];
    if (files.length) sections.push({ title: "Appendix", paragraphs: [`Source files: ${files.join(", ")}.`] });
  }
  return sections;
}

function formatTableNumber(value, fieldName) {
  // Format numerical values according to field type
  if (value === null || value === undefined || value === '') return '—';

  const numValue = parseFloat(value);
  if (isNaN(numValue)) return String(value);

  // Define formatting rules by field name patterns
  if (fieldName.toLowerCase().includes('azimuth') || fieldName.toLowerCase().includes('elevation')) {
    return numValue.toFixed(2); // 2 decimal places for angles
  }
  if (fieldName.toLowerCase().includes('id') || fieldName.toLowerCase().includes('dwell') ||
      fieldName.toLowerCase().includes('fence') || fieldName.toLowerCase().includes('sector') ||
      fieldName.toLowerCase().includes('position')) {
    return String(Math.round(numValue)); // Integer for IDs and counts
  }
  if (fieldName.toLowerCase().includes('duration') || fieldName.toLowerCase().includes('time')) {
    return numValue.toFixed(2); // 2 decimal places for durations/times
  }
  if (fieldName.toLowerCase().includes('sir') || fieldName.toLowerCase().includes('freq')) {
    return numValue.toFixed(2); // 2 decimal places for signal values
  }

  return String(numValue);
}

function formatTableValue(value, fieldName) {
  // Format display value for tables without changing raw data
  if (typeof value === 'number') {
    return formatTableNumber(value, fieldName);
  }
  if (value === null || value === undefined) return '—';
  return String(value);
}

function reportFacts(operations) {
  const packetFields = operations
    .map((operation) => {
      const recording = operation.data?.recording || {};
      const count = operation.data?.packetCount ?? recording.packetCount;
      return count !== null && count !== undefined && Number.isFinite(Number(count)) ? Number(count) : null;
    })
    .filter((count) => count !== null);
  return {
    modules: [...new Set(operations.map((operation) => operation.module))],
    sessions: new Set(operations.map((operation) => operation.sessionId)).size,
    packetCountAvailable: packetFields.length,
    packetCount: packetFields.reduce((total, count) => total + count, 0),
    warnings: [...new Set(operations.flatMap((operation) => operation.warnings || []))],
    includesDemo: operations.some((operation) => operation.mode === "DEMO"),
  };
}

function normalizePlot(plot) {
  if (!plot || typeof plot !== "object") return null;
  return {
    title: safeText(plot.title, "Plot"),
    description: safeText(plot.description, ""),
    xAxisLabel: safeText(plot.xAxisLabel, ""),
    yAxisLabel: safeText(plot.yAxisLabel, ""),
    source: safeText(plot.source, ""),
    id: safeText(plot.id, ""),
    tracks: Array.isArray(plot.tracks) ? plot.tracks : [],
    recordCount: Number.isInteger(plot.recordCount) ? plot.recordCount : null,
    imageName: plot.imageName,
    points: Array.isArray(plot.points) ? plot.points : [],
  };
}

class ReportWorkspaceService {
  constructor({ userDataDirectory, outputDirectory, isolatedSessions = false, appDirectory = path.resolve(__dirname, ".."), isPackaged = false }) {
    const configuredRoot = process.env.REPORT_WORKSPACE_DIR || "ReportWorkspace";
    this.rootDirectory = path.isAbsolute(configuredRoot)
      ? path.resolve(configuredRoot)
      : path.resolve(userDataDirectory, configuredRoot);
    this.sessionsDirectory = path.join(this.rootDirectory, "Sessions");
    this.runtimeSessionsDirectory = path.join(this.rootDirectory, "Runtime", "Sessions");
    this.savedPlotsDirectory = path.join(this.rootDirectory, "SavedPlots");
    this.reportsDirectory = path.join(this.rootDirectory, "Reports");
    this.reportAssetsDirectory = path.join(this.reportsDirectory, "Assets");
    this.dataReaderDirectory = outputDirectory;
    this.isolatedSessions = isolatedSessions;
    this.activeSessionId = null;
    this.currentRecordingNames = new Set();
    this.plotWrites = new Map();
    const configuredLogo = process.env.REPORT_LOGO_PATH;
    this.logoPath = configuredLogo
      ? path.resolve(userDataDirectory, configuredLogo)
      : null;
    this.logoError = configuredLogo ? null : "REPORT_LOGO_PATH is not configured.";
    const assetDirectory = path.join(appDirectory, isPackaged ? "dist" : "public");
    this.coverLogos = {
      bel: {
        path: process.env.REPORT_BEL_LOGO_PATH
          ? path.resolve(userDataDirectory, process.env.REPORT_BEL_LOGO_PATH)
          : path.join(assetDirectory, "bharat-electronics-logo-png_seeklogo-304466.png"),
        setting: "REPORT_BEL_LOGO_PATH",
      },
      drdo: {
        path: process.env.REPORT_DRDO_LOGO_PATH
          ? path.resolve(userDataDirectory, process.env.REPORT_DRDO_LOGO_PATH)
          : path.join(assetDirectory, "drdo-official-seeklogo.png"),
        setting: "REPORT_DRDO_LOGO_PATH",
      },
    };
    this.coverImagePath = path.join(assetDirectory, "radar-monitoring-cover.png");
  }

  async initialize() {
    await fs.promises.mkdir(this.rootDirectory, { recursive: true });
    await ensureManagedDirectory(this.rootDirectory, ["Reports"]);
    await Promise.all([
      fs.promises.mkdir(this.sessionsDirectory, { recursive: true }),
      fs.promises.mkdir(path.join(this.reportsDirectory, "PPT"), { recursive: true }),
      fs.promises.mkdir(path.join(this.reportsDirectory, "PDF"), { recursive: true }),
      fs.promises.mkdir(path.join(this.rootDirectory, "Metadata"), { recursive: true }),
      fs.promises.mkdir(path.join(this.rootDirectory, "Screenshots"), { recursive: true }),
    ]);
    if (this.isolatedSessions) {
      await ensureManagedDirectory(this.rootDirectory, ["Runtime", "Sessions"]);
      await ensureManagedDirectory(this.rootDirectory, ["SavedPlots"]);
    }
    await ensureManagedDirectory(this.rootDirectory, ["Reports", "Assets"]);
    if (this.logoPath) {
      const extension = path.extname(this.logoPath).toLowerCase();
      try {
        const stat = await fs.promises.lstat(this.logoPath);
        if (
          !stat.isFile() ||
          stat.isSymbolicLink() ||
          ![".png", ".jpg", ".jpeg"].includes(extension)
        ) {
          this.logoError = "REPORT_LOGO_PATH must point to a PNG or JPEG file.";
          this.logoPath = null;
        }
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        this.logoError = "The REPORT_LOGO_PATH file does not exist.";
        this.logoPath = null;
      }
    }
    for (const logo of Object.values(this.coverLogos)) {
      if (!logo.path) {
        logo.error = `${logo.setting} is not configured.`;
        continue;
      }
      try {
        const stat = await fs.promises.lstat(logo.path);
        if (!stat.isFile() || stat.isSymbolicLink() || ![".png", ".jpg", ".jpeg"].includes(path.extname(logo.path).toLowerCase())) {
          logo.error = `${logo.setting} must point to a PNG or JPEG file.`;
          logo.path = null;
        }
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        logo.error = `${logo.setting} logo file does not exist.`;
        logo.path = null;
      }
    }
  }

  async removeTemporarySession(sessionId) {
    if (!/^Session_[A-Za-z0-9_-]{1,72}$/.test(sessionId)) throw new Error("Invalid temporary session ID.");
    await ensureManagedDirectory(this.rootDirectory, ["Runtime", "Sessions"]);
    const directory = path.join(this.runtimeSessionsDirectory, sessionId);
    try {
      const stat = await fs.promises.lstat(directory);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return;
      const markerPath = path.join(directory, ".session.json");
      const markerStat = await fs.promises.lstat(markerPath);
      if (!markerStat.isFile() || markerStat.isSymbolicLink()) return;
      let marker;
      try {
        marker = JSON.parse(await fs.promises.readFile(markerPath, "utf8"));
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        console.warn(`Leaving unrecognized temporary session directory untouched: ${directory}`);
        return;
      }
      if (!marker || typeof marker !== "object" || marker.version !== 1 || marker.sessionId !== sessionId) return;
      if (Number.isInteger(marker.processId) && marker.processId > 0 && marker.processId !== process.pid) {
        try {
          process.kill(marker.processId, 0);
          throw new Error(`Temporary session ${sessionId} is owned by a running process.`);
        } catch (error) {
          if (error.code !== "ESRCH") throw error;
        }
      }
      await fs.promises.rm(directory, { recursive: true });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  async beginSession(sessionId) {
    if (!this.isolatedSessions) throw new Error("Session isolation is not enabled.");
    if (!/^Session_[A-Za-z0-9_-]{1,72}$/.test(sessionId)) throw new Error("Invalid application session ID.");
    await ensureManagedDirectory(this.rootDirectory, ["Runtime", "Sessions"]);
    const entries = await fs.promises.readdir(this.runtimeSessionsDirectory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && /^Session_[A-Za-z0-9_-]{1,72}$/.test(entry.name)) {
        await this.removeTemporarySession(entry.name);
      }
    }
    const directory = path.join(this.runtimeSessionsDirectory, sessionId);
    await fs.promises.mkdir(directory);
    await fs.promises.writeFile(path.join(directory, ".session.json"),
      JSON.stringify({ version: 1, sessionId, processId: process.pid }), { flag: "wx" });
    this.activeSessionId = sessionId;
    this.currentRecordingNames.clear();
  }

  async endSession() {
    if (this.activeSessionId) await this.removeTemporarySession(this.activeSessionId);
    this.activeSessionId = null;
    this.currentRecordingNames.clear();
  }

  registerRecording(name) {
    if (this.activeSessionId && typeof name === "string" &&
        path.basename(name) === name && name.endsWith(".bin.meta.json")) {
      this.currentRecordingNames.add(name);
    }
  }

  async recordOperation(input) {
    if (!input || !MODULES.has(input.module)) {
      throw new TypeError("Report operation must identify a supported module.");
    }
    if (typeof input.operation !== "string" || !input.operation.trim()) {
      throw new TypeError("Report operation name is required.");
    }
    if (!input.data || typeof input.data !== "object" || Array.isArray(input.data)) {
      throw new TypeError("Report operation data must be an object.");
    }
    if (Array.isArray(input.data.plots)) {
      const ids = input.data.plots.map((plot) => plot?.id).filter(Boolean);
      if (new Set(ids).size !== ids.length) throw new Error("Duplicate plot IDs are not allowed in an operation.");
    }
    if (this.isolatedSessions && (!this.activeSessionId ||
        (input.sessionId && input.sessionId !== this.activeSessionId))) {
      throw new Error("The operation does not belong to the active application session.");
    }
    const sessionId = this.isolatedSessions ? this.activeSessionId :
      typeof input.sessionId === "string" &&
      /^[A-Za-z0-9_-]{1,80}$/.test(input.sessionId)
        ? input.sessionId
        : `Session_${new Date().toISOString().replace(/[-:.TZ]/g, "")}_${randomUUID().slice(0, 8)}`;
    const operationId = randomUUID();
    const record = {
      id: operationId,
      sessionId,
      module: input.module,
      operation: input.operation.trim().slice(0, 120),
      description: typeof input.description === "string" ? input.description.slice(0, 2000) : "",
      mode: input.mode === "DEMO" || input.mode === "LIVE" ? input.mode : "LIVE",
      status: typeof input.status === "string" ? input.status.slice(0, 40) : "completed",
      createdAt: new Date().toISOString(),
      inputFiles: Array.isArray(input.inputFiles)
        ? input.inputFiles.filter((item) => typeof item === "string").slice(0, 50)
        : [],
      configuration:
        input.configuration && typeof input.configuration === "object"
          ? input.configuration
          : {},
      data: input.data,
      warnings: Array.isArray(input.warnings)
        ? input.warnings.filter((item) => typeof item === "string").slice(0, 100)
        : [],
    };
    const serialized = JSON.stringify(record);
    if (Buffer.byteLength(serialized, "utf8") > MAX_OPERATION_BYTES) {
      throw new Error("Report operation exceeds the 32 MB workspace limit.");
    }
    const moduleDirectory = path.join(
      this.isolatedSessions ? this.runtimeSessionsDirectory : this.sessionsDirectory,
      sessionId,
      input.module,
    );
    await fs.promises.mkdir(moduleDirectory, { recursive: true });
    const filePath = path.join(moduleDirectory, `${operationId}.json`);
    await fs.promises.writeFile(filePath, serialized, { encoding: "utf8", flag: "wx" });
    return this.toCatalogItem(record);
  }

  plotImagePath(operation, plot, newImage = false) {
    if (!/^[0-9a-f-]{36}\.png$/i.test(plot.imageName || "")) return null;
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(operation.sessionId || "") ||
        !MODULES.has(operation.module) || !/^[0-9a-f-]{36}$/i.test(operation.id || "")) return null;
    const legacyDirectory = path.join(this.sessionsDirectory, operation.sessionId, operation.module, "PlotImages");
    const runtimeDirectory = path.join(this.runtimeSessionsDirectory, operation.sessionId, operation.module, "PlotImages");
    const legacy = path.join(legacyDirectory, plot.imageName);
    const perOperation = path.join(legacyDirectory, operation.id, plot.imageName);
    const runtime = path.join(runtimeDirectory, operation.id, plot.imageName);
    const saved = path.join(this.savedPlotsDirectory, operation.sessionId, operation.id, plot.imageName);
    const archive = /^[0-9a-f-]{36}$/i.test(operation.reportAssetId || "")
      ? path.join(this.reportAssetsDirectory, operation.reportAssetId, operation.id, plot.imageName) : null;
    if (plot.imagePath) {
      const relative = (file) => path.relative(this.rootDirectory, file).split(path.sep).join("/");
      for (const file of [perOperation, legacy, runtime, saved, archive].filter(Boolean)) {
        if (plot.imagePath === relative(file)) return file;
      }
      return null;
    }
    return newImage ? (this.isolatedSessions ? saved : perOperation) : legacy;
  }

  async plotImage(operation, plot) {
    const imagePath = this.plotImagePath(operation, plot);
    if (!imagePath) throw new Error(`Plot ${plot.id || "(unknown)"} image is missing (${plot.imageName || "not saved"}). Image not available. Please regenerate or save this plot again from Analysis Tools.`);
    try {
      const buffer = await fs.promises.readFile(imagePath);
      if (buffer.length < 45 || !buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
        throw new Error("invalid PNG");
      }
      const image = new PDFDocument({ autoFirstPage: false }).openImage(buffer);
      if (!image.width || !image.height || image.width * image.height > 32_000_000) throw new Error("invalid PNG dimensions");
      inflateSync(Buffer.from(image.image.imgData), { maxOutputLength: 160 * 1024 * 1024 });
      return { buffer, width: image.width, height: image.height };
    } catch (error) {
      throw new Error(`Plot ${plot.id || "(unknown)"} image ${plot.imageName} cannot be loaded: ${error.message}`);
    }
  }

  async savePlotImage(operationId, plotId, input) {
    const previous = this.plotWrites.get(operationId) || Promise.resolve();
    const save = async () => {
      const [operation] = await this.getOperations([operationId]);
      let plot = operation.data?.plots?.find((item) => item.id === plotId);
      if (!plot) throw new Error(`Plot ${plotId} does not exist in operation ${operationId}.`);
      const match = typeof input.image === "string" && input.image.match(/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/);
      if (!match) throw new TypeError("Plot image must be a PNG data URL.");
      const buffer = Buffer.from(match[1], "base64");
      if (buffer.length > 12 * 1024 * 1024 || buffer.length < 45 ||
          !buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
        throw new TypeError("Plot image is not a valid PNG or exceeds 12 MB.");
      }
      let existingImage = null;
      const existingPath = this.plotImagePath(operation, plot);
      if (existingPath) {
        try {
          existingImage = await fs.promises.readFile(existingPath);
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }
      const unchanged = Boolean(existingImage?.equals(buffer));
      if (existingImage && !unchanged) {
        plot = { ...plot, id: randomUUID() };
        operation.data.plots.push(plot);
      }
      const imageName = unchanged ? plot.imageName : `${randomUUID()}.png`;
      const imagePath = unchanged ? existingPath : this.plotImagePath(operation, { imageName }, true);
      if (!imagePath) throw new Error("Invalid operation image location.");
      await fs.promises.mkdir(path.dirname(imagePath), { recursive: true });
      if (!unchanged) await fs.promises.writeFile(imagePath, buffer, { flag: "wx" });
      try {
        const relativeImagePath = path.relative(this.rootDirectory, imagePath).split(path.sep).join("/");
        const image = await this.plotImage(operation, { ...plot, imageName, imagePath: relativeImagePath });
        plot.imageName = imageName;
        plot.description = typeof input.description === "string" ? input.description.slice(0, 2000) : "";
        plot.tracks = Array.isArray(input.tracks) ? input.tracks.filter((track) => typeof track === "string") : plot.tracks;
        if (Number.isInteger(input.recordCount) && input.recordCount >= 0) plot.recordCount = input.recordCount;
        plot.imageWidth = image.width;
        plot.imageHeight = image.height;
        plot.imagePath = relativeImagePath;
        if (!unchanged || !plot.savedAt) plot.savedAt = new Date().toISOString();
        const operationPath = path.join(this.isolatedSessions ? this.runtimeSessionsDirectory : this.sessionsDirectory, operation.sessionId, operation.module, `${operation.id}.json`);
        const temporaryPath = `${operationPath}.${randomUUID()}.tmp`;
        try {
          const serialized = JSON.stringify(operation);
          if (Buffer.byteLength(serialized, "utf8") > MAX_OPERATION_BYTES) {
            throw new Error("Report operation exceeds the 32 MB workspace limit.");
          }
          await fs.promises.writeFile(temporaryPath, serialized, { flag: "wx" });
          await fs.promises.rename(temporaryPath, operationPath);
        } finally {
          await fs.promises.rm(temporaryPath, { force: true });
        }
      } catch (error) {
        if (!unchanged) await fs.promises.rm(imagePath, { force: true });
        throw error;
      }
      return { ...this.toCatalogItem(operation), plot: (await this.catalogPlots(operation)).find((item) => item.id === plot.id), unchanged };
    };
    const next = previous.then(save, save);
    this.plotWrites.set(operationId, next);
    try {
      return await next;
    } finally {
      if (this.plotWrites.get(operationId) === next) this.plotWrites.delete(operationId);
    }
  }

  async catalogPlots(operation) {
    return Promise.all((Array.isArray(operation.data?.plots) ? operation.data.plots : []).map(async (original, index) => {
      const plot = { ...original, id: original.id || `legacy-${index}` };
      let imageError = "";
      try {
        await this.plotImage(operation, plot);
      } catch (error) {
        imageError = error.message;
      }
      return {
        id: plot.id, operationId: operation.id, title: plot.title, description: plot.description,
        source: plot.source, tracks: plot.tracks || [], xAxisLabel: plot.xAxisLabel,
        yAxisLabel: plot.yAxisLabel, plotType: plot.plotType || plot.id,
        recordCount: plot.recordCount ?? plot.points?.length ?? null,
        imageName: plot.imageName || "", imagePath: plot.imagePath || "",
        imageWidth: plot.imageWidth, imageHeight: plot.imageHeight, savedAt: plot.savedAt, imageError,
      };
    }));
  }

  toCatalogItem(record) {
    const plots = Array.isArray(record.data?.plots) ? record.data.plots.length : 0;
    const metadata = record.dataReaderMetadata;
    return {
      id: record.id,
      sessionId: record.sessionId,
      module: record.module,
      operation: record.operation,
      description: record.description,
      mode: record.mode,
      status: record.status,
      createdAt: record.createdAt,
      inputFiles: record.inputFiles,
      warnings: record.warnings,
      plotCount: plots,
      ...(metadata
        ? {
            recording: {
              packetCount: metadata.packetCount || 0,
              totalBytes: metadata.totalBytes || 0,
              channel: metadata.channel || metadata.stream,
              startTime: metadata.startTime || null,
              stopTime: metadata.stopTime || null,
            },
          }
        : {}),
    };
  }

  async listOperations(modules) {
    const selectedModules =
      Array.isArray(modules) && modules.length
        ? new Set(modules.filter((module) => MODULES.has(module)))
        : MODULES;
    const results = [];
    const visit = async (directory) => {
      let entries;
      try {
        entries = await fs.promises.readdir(directory, { withFileTypes: true });
      } catch (error) {
        if (error.code === "ENOENT") return;
        throw error;
      }
      for (const entry of entries) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          await visit(entryPath);
        } else if (entry.isFile() && entry.name.endsWith(".json")) {
          try {
            const record = JSON.parse(await fs.promises.readFile(entryPath, "utf8"));
            if (selectedModules.has(record.module) && record.id &&
                (!this.isolatedSessions || record.sessionId === this.activeSessionId)) {
              results.push(record);
            }
          } catch (error) {
            console.error(`Ignoring unreadable report operation ${entryPath}:`, error);
          }
        }
      }
    };
    if (!this.isolatedSessions) await visit(this.sessionsDirectory);
    else if (this.activeSessionId) await visit(path.join(this.runtimeSessionsDirectory, this.activeSessionId));
    results.push(...(await this.listDataReaderRecordings()));
    const selected = results.filter((record) => selectedModules.has(record.module));
    const catalog = await Promise.all(selected.map(async (record) => ({
      ...this.toCatalogItem(record),
      plots: await this.catalogPlots(record),
    })));
    return catalog.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async listDataReaderRecordings(includeLegacy = false) {
    let names;
    try {
      names = await fs.promises.readdir(this.dataReaderDirectory);
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
    const results = [];
    for (const name of names.filter((file) => file.endsWith(".bin.meta.json"))) {
      if (this.isolatedSessions && !includeLegacy && !this.currentRecordingNames.has(name)) continue;
      const filePath = path.join(this.dataReaderDirectory, name);
      if (path.dirname(filePath) !== path.resolve(this.dataReaderDirectory)) continue;
      try {
        const fileStat = await fs.promises.lstat(filePath);
        if (!fileStat.isFile() || fileStat.isSymbolicLink()) continue;
        const metadata = JSON.parse(await fs.promises.readFile(filePath, "utf8"));
        if (!metadata || typeof metadata.stream !== "string") continue;
        const stat = await fs.promises.stat(filePath);
        const baseName = name.slice(0, -".bin.meta.json".length);
        metadata.binFile = `${baseName}.bin`;
        results.push({
          id: `datareader_${name.replace(/[^A-Za-z0-9_-]/g, "_")}`,
          sessionId: this.isolatedSessions && !includeLegacy
            ? this.activeSessionId : `DataReader_${metadata.startTime || stat.birthtime.toISOString()}`,
          module: "data-reader",
          operation: `${metadata.stream} recording`,
          description: "Recorded Data Reader channel; statistics are taken from the saved session metadata.",
          mode: metadata.mode === "DEMO" ? "DEMO" : "LIVE",
          status: "completed",
          createdAt: metadata.stopTime || metadata.startTime || stat.birthtime.toISOString(),
          inputFiles: [metadata.binFile || metadata.pdfFile || name],
          warnings: [],
          dataReaderMetadata: metadata,
          dataReaderMetadataPath: filePath,
        });
      } catch (error) {
        console.error(`Ignoring invalid Data Reader metadata ${filePath}:`, error);
      }
    }
    return results;
  }

  async getOperations(ids, { includeLegacy = false } = {}) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 500) {
      throw new TypeError("Select between 1 and 500 saved operations.");
    }
    const wanted = new Set(ids.filter((id) => typeof id === "string"));
    const operations = [];
    const visit = async (directory) => {
      let entries;
      try {
        entries = await fs.promises.readdir(directory, { withFileTypes: true });
      } catch (error) {
        if (error.code === "ENOENT") return;
        throw error;
      }
      for (const entry of entries) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) await visit(entryPath);
        else if (entry.isFile() && entry.name.endsWith(".json")) {
          const id = entry.name.slice(0, -5);
          if (!wanted.has(id)) continue;
          const record = JSON.parse(await fs.promises.readFile(entryPath, "utf8"));
          if (record.id !== id || (this.isolatedSessions && !includeLegacy && record.sessionId !== this.activeSessionId)) continue;
          operations.push(record);
          wanted.delete(id);
        }
      }
    };
    if (!this.isolatedSessions || includeLegacy) await visit(this.sessionsDirectory);
    if (this.isolatedSessions && this.activeSessionId) {
      await visit(path.join(this.runtimeSessionsDirectory, this.activeSessionId));
    }

    const dataReaderRecords = await this.listDataReaderRecordings(includeLegacy);
    for (const record of dataReaderRecords) {
      if (!wanted.has(record.id)) continue;
      const filePath = record.dataReaderMetadataPath;
      const data = record.dataReaderMetadata;
      const binFile = typeof data.binFile === "string" ? data.binFile : null;
      const binPath = binFile
        ? path.resolve(this.dataReaderDirectory, binFile)
        : null;
      if (binPath && path.dirname(binPath) !== path.resolve(this.dataReaderDirectory)) {
        throw new Error("Recording metadata refers to a file outside the Data Reader directory.");
      }
      if (binPath) {
        try {
          data.fileSize = (await fs.promises.stat(binPath)).size;
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          record.warnings.push("The binary recording file is no longer available.");
        }
      }
      operations.push({
        ...record,
        data: { recording: data },
        metadataPath: path.basename(filePath),
      });
      wanted.delete(record.id);
    }
    if (wanted.size) throw new Error("One or more selected report operations no longer exist.");
    return operations;
  }

  selectPlots(operations, selection, descriptions) {
    if (selection !== undefined && (!selection || typeof selection !== "object" || Array.isArray(selection))) {
      throw new TypeError("Plot selections must be keyed by operation ID.");
    }
    if (descriptions !== undefined && (!descriptions || typeof descriptions !== "object" || Array.isArray(descriptions))) {
      throw new TypeError("Plot descriptions must be keyed by operation ID.");
    }
    return operations.map((operation) => {
      if (!Array.isArray(operation.data?.plots)) return operation;
      const plots = operation.data.plots
        .map((plot, index) => ({ ...plot, id: plot.id || `legacy-${index}` }));
      const ids = selection === undefined ? plots.map((plot) => plot.id) : (selection[operation.id] || []);
      if (!Array.isArray(ids) || ids.some((id) => !plots.some((plot) => plot.id === id))) {
        throw new Error(`Invalid plot selection for operation ${operation.id}.`);
      }
      return { ...operation, data: { ...operation.data, plots: plots.filter((plot) => ids.includes(plot.id)).map((plot) => {
        const override = descriptions?.[operation.id]?.[plot.id];
        if (override !== undefined && (typeof override !== "string" || override.length > 400)) {
          throw new TypeError(`Invalid description for plot ${plot.id}.`);
        }
        return override === undefined ? plot : { ...plot, description: override };
      }) } };
    });
  }

  async preview(input, sourceOperations) {
    const selected = sourceOperations || await this.getOperations(input.operationIds);
    const operations = operationsForSections(
      selected,
      input.configuration?.sections,
    );
    if (!operations.length) {
      throw new Error("The selected report sections exclude all chosen source operations.");
    }
    const filteredOperations = this.selectPlots(operations, input.plotSelections, input.plotDescriptions)
      .map((operation) => !resultSectionsSelected(input.configuration?.sections) && Array.isArray(operation.data?.plots)
        ? { ...operation, data: { ...operation.data, plots: [] } }
        : operation);
    const plotCatalogs = await Promise.all(filteredOperations.map((operation) => this.catalogPlots(operation)));
    const warnings = [
      ...operations.flatMap((operation) => operation.warnings || []),
      ...plotCatalogs.flat().map((plot) => plot.imageError).filter(Boolean),
    ];
    return {
      generatedAt: new Date().toISOString(),
      title: input.configuration?.title || input.configuration?.name || "Engineering Report",
      format: input.configuration?.format || "pdf",
      modules: [...new Set(operations.map((operation) => operation.module))],
      operationCount: operations.length,
      excludedOperationCount: selected.length - operations.length,
      plotCount: filteredOperations.reduce(
        (count, operation) => count + (Array.isArray(operation.data?.plots) ? operation.data.plots.length : 0),
        0,
      ),
      warnings,
      operations: filteredOperations.map((operation, index) => ({
        ...this.toCatalogItem(operation),
        configuration: operation.configuration,
        plots: plotCatalogs[index],
        dataPreview: operationRows(operation).slice(0, 8),
      })),
    };
  }

  async generate(input, sourceOperations) {
    const format = String(input.configuration?.format || "").toLowerCase();
    if (!FORMATS.has(format)) throw new TypeError("Report format must be PDF or PowerPoint.");
    const selectedOperations = sourceOperations || await this.getOperations(input.operationIds);
    const config = {
      ...input.configuration,
      name: String(input.configuration?.name || "Engineering Report").slice(0, 120),
      title: String(input.configuration?.title || input.configuration?.name || "Engineering Report").slice(0, 200),
      author: String(input.configuration?.author || "").slice(0, 120),
      organization: String(input.configuration?.organization || "").slice(0, 120),
      description: String(input.configuration?.description || "").slice(0, 3000),
      sections: Array.isArray(input.configuration?.sections)
        ? input.configuration.sections.filter((section) => typeof section === "string")
        : undefined,
      includeToc: true,
    };
    const operations = this.selectPlots(operationsForSections(
      selectedOperations,
      config.sections,
    ), input.plotSelections, input.plotDescriptions).map((operation) =>
      !resultSectionsSelected(config.sections) && Array.isArray(operation.data?.plots)
        ? { ...operation, data: { ...operation.data, plots: [] } }
        : operation);
    if (!operations.length) {
      throw new Error("The selected report sections exclude all chosen source operations.");
    }
    const plotImages = new Map();
    for (const operation of operations) {
      for (const plot of operation.data?.plots || []) {
        if (input.imageVersions && input.imageVersions[operation.id]?.[plot.id] !== (plot.imageName || "")) {
          throw new Error(`Plot ${plot.id} image changed after preview. Refresh the preview before generating the report.`);
        }
        plotImages.set(`${operation.id}:${plot.id}`, await this.plotImage(operation, plot));
      }
    }
    const reportId = randomUUID();
    const createdAt = new Date().toISOString();
    const extension = format === "pptx" ? "pptx" : "pdf";
    const outputDirectory = path.join(
      this.reportsDirectory,
      format === "pptx" ? "PPT" : "PDF",
    );
    const stem = `${safeFilePart(config.name)}_${createdAt.replace(/[-:.TZ]/g, "")}_${reportId.slice(0, 8)}`;
    const outputPath = path.join(outputDirectory, `${stem}.${extension}`);
    const report = {
      id: reportId,
      name: config.name,
      title: config.title,
      format,
      createdAt,
      modules: [...new Set(operations.map((operation) => operation.module))],
      operationCount: operations.length,
      operationIds: input.operationIds,
      plotSelections: input.plotSelections,
      plotDescriptions: input.plotDescriptions,
      snapshotOperationIds: operations.map((operation) => operation.id),
      snapshotPlotSelections: Object.fromEntries(operations.map((operation) => [
        operation.id, (operation.data?.plots || []).map((plot) => plot.id),
      ])),
      configuration: config,
      warnings: config.includeLogo
        ? config.includeBelLogo === undefined && config.includeDrdoLogo === undefined
          ? (!this.logoPath ? [`Logo was requested, but ${this.logoError || "the configured logo file is unavailable"}`] : [])
          : ["bel", "drdo"].flatMap((key) => config[key === "bel" ? "includeBelLogo" : "includeDrdoLogo"] && !this.coverLogos[key].path
            ? [`${key.toUpperCase()} logo was requested, but ${this.coverLogos[key].error}`] : [])
        : [],
      outputName: path.basename(outputPath),
      outputPath,
      status: "generating",
    };
    const historyPath = path.join(outputDirectory, `${reportId}.json`);
    await fs.promises.writeFile(historyPath, JSON.stringify(report), { flag: "wx" });
    try {
      const generationConfig = { ...config, logoPath: this.logoPath,
        belLogoPath: this.coverLogos.bel.path, drdoLogoPath: this.coverLogos.drdo.path, coverImagePath: this.coverImagePath, plotImages };
      const content = reportContent(generationConfig, operations);
      if (!content.length && !(config.sections === undefined || config.sections.includes("Cover Page"))) {
        throw new Error("The selected sections contain no reportable content.");
      }
      if (format === "pptx") await renderPowerPoint(outputPath, generationConfig, content, reportPalette(config.theme));
      else await renderPdf(outputPath, generationConfig, content, reportPalette(config.theme), operations);
      await this.saveReportSources(reportId, operations, plotImages);
      const stat = await fs.promises.stat(outputPath);
      report.status = "completed";
      report.size = stat.size;
      await fs.promises.writeFile(historyPath, JSON.stringify(report));
      return this.toReportItem(report);
    } catch (error) {
      report.status = "failed";
      report.error = error.message;
      await fs.promises.writeFile(historyPath, JSON.stringify(report));
      throw error;
    }
  }

  async saveReportSources(reportId, operations, plotImages) {
    await ensureManagedDirectory(this.rootDirectory, ["Reports", "Assets"]);
    const directory = path.join(this.reportAssetsDirectory, reportId);
    await fs.promises.mkdir(directory);
    const snapshot = JSON.parse(JSON.stringify(operations));
    for (const operation of snapshot) {
      if (!/^[A-Za-z0-9_-]{1,250}$/.test(operation.id)) throw new Error("Invalid report source ID.");
      operation.reportAssetId = reportId;
      for (const plot of operation.data?.plots || []) {
        const image = plotImages.get(`${operation.id}:${plot.id}`);
        if (!image || !/^[0-9a-f-]{36}\.png$/i.test(plot.imageName || "")) {
          throw new Error(`Saved image for plot ${plot.id} is unavailable.`);
        }
        const imageDirectory = path.join(directory, operation.id);
        const imagePath = path.join(imageDirectory, plot.imageName);
        await fs.promises.mkdir(imageDirectory, { recursive: true });
        try {
          await fs.promises.writeFile(imagePath, image.buffer, { flag: "wx" });
        } catch (error) {
          if (error.code !== "EEXIST" || !(await fs.promises.readFile(imagePath)).equals(image.buffer)) throw error;
        }
        plot.imagePath = path.relative(this.rootDirectory, imagePath).split(path.sep).join("/");
      }
    }
    await fs.promises.writeFile(path.join(directory, "sources.json"), JSON.stringify(snapshot), { flag: "wx" });
  }

  async reportSources(report) {
    const directory = path.join(this.reportAssetsDirectory, report.id);
    try {
      const operations = JSON.parse(await fs.promises.readFile(path.join(directory, "sources.json"), "utf8"));
      if (!Array.isArray(operations) || operations.some((operation) => operation.reportAssetId !== report.id)) {
        throw new Error("Invalid saved report sources.");
      }
      return operations;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (Array.isArray(report.snapshotOperationIds)) {
        throw new Error("The saved report source snapshot is missing; the generated report can still be opened.");
      }
      try {
        return await this.getOperations(report.operationIds, { includeLegacy: true });
      } catch (sourceError) {
        throw new Error(`The original report sources are unavailable; the generated report can still be opened. ${sourceError.message}`);
      }
    }
  }

  async previewReport(id) {
    const resolved = await this.resolveReport(id);
    if (!resolved || resolved.metadata.status !== "completed") throw new Error("Completed report not found.");
    const report = resolved.metadata;
    const operations = await this.reportSources(report);
    return this.preview({
      operationIds: report.snapshotOperationIds || report.operationIds,
      plotSelections: report.snapshotPlotSelections || report.plotSelections,
      plotDescriptions: report.plotDescriptions,
      configuration: report.configuration,
    }, operations);
  }

  async regenerateReport(id) {
    const resolved = await this.resolveReport(id);
    if (!resolved || resolved.metadata.status !== "completed") throw new Error("Completed report not found.");
    const report = resolved.metadata;
    return this.generate({
      operationIds: report.snapshotOperationIds || report.operationIds,
      plotSelections: report.snapshotPlotSelections || report.plotSelections,
      plotDescriptions: report.plotDescriptions,
      configuration: report.configuration,
    }, await this.reportSources(report));
  }

  toReportItem(report) {
    const { outputPath, ...safeReport } = report;
    return {
      ...safeReport,
      location: path.relative(this.rootDirectory, path.dirname(outputPath)),
    };
  }

  async listReports() {
    const reports = [];
    for (const format of ["PPT", "PDF"]) {
      const directory = path.join(this.reportsDirectory, format);
      let names = [];
      try {
        names = await fs.promises.readdir(directory);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      for (const name of names.filter((file) => file.endsWith(".json"))) {
        try {
          const report = JSON.parse(await fs.promises.readFile(path.join(directory, name), "utf8"));
          reports.push(this.toReportItem(report));
        } catch (error) {
          console.error(`Ignoring invalid report history item ${name}:`, error);
        }
      }
    }
    return reports.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  resolveReport(id) {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) {
      throw new TypeError("Report identifier is invalid.");
    }
    return Promise.all(["PPT", "PDF"].map(async (format) => {
      const filePath = path.join(this.reportsDirectory, format, `${id}.json`);
      try {
        const metadata = JSON.parse(await fs.promises.readFile(filePath, "utf8"));
        const outputPath = path.resolve(metadata.outputPath);
        const directory = path.resolve(this.reportsDirectory, format);
        if (path.dirname(outputPath) !== directory) throw new Error("Report path is invalid.");
        return { metadata, outputPath, directory };
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    })).then((items) => items.find(Boolean) || null);
  }

  async deleteReport(id) {
    const resolved = await this.resolveReport(id);
    if (!resolved) throw Object.assign(new Error("Report not found."), { code: "ENOENT" });
    await ensureManagedDirectory(this.rootDirectory, ["Reports", "Assets"]);
    await Promise.all([
      fs.promises.rm(resolved.outputPath, { force: true }),
      fs.promises.rm(path.join(resolved.directory, `${id}.json`), { force: true }),
      fs.promises.rm(path.join(this.reportAssetsDirectory, id), { recursive: true, force: true }),
    ]);
    return { status: "deleted", id };
  }

}

module.exports = ReportWorkspaceService;
