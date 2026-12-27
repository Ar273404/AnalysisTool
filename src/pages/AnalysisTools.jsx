import { useEffect, useRef, useState } from "react";
import { toPng } from "html-to-image";
import { savePlotBatch } from "../services/savePlotBatch";
import {
  Activity,
  Download,
  FileDown,
  FileText,
  Loader2,
  RotateCcw,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  CartesianGrid,
  Brush,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  assertSupportedGpsFile,
  GPS_FILE_EXTENSIONS,
  getElapsedSeconds,
  getGpsTimestampMilliseconds,
  parseGpsContent,
} from "../services/gps/gpsDataParser";
import { calculateGpsParameters } from "../services/gps/gpsCalculationService";
import {
  createGpsPlotDataset,
  clearGpsPlotDataset,
  clearRadarPlotDataset,
  GPS_PLOT_DATASET_METADATA,
  saveGpsPlotDataset,
  saveRadarPlotDataset,
} from "../services/gps/gpsPlotDatasetService";
import {
  calculatePaddedDomain,
  buildGpsTrajectoryPlot,
  buildSelectedPlots,
  getBrushSelectionForXRange,
  getBrushXRange,
  isPointInXRange,
} from "../services/analysisPlotService";
import { calculateYAxisLayout } from "../services/chartAxisLayout";
import { getRadarUnitInfo } from "../services/radarUnitRegistry";
import {
  generateMissingParameterWarnings,
  getDatasetByMode,
  getUnknownUnitWarnings,
  validateSelectedParameters,
} from "../services/plotDataValidationService";
import { getGpsSensorReference } from "../config/gpsSensorReferences";
import {
  downloadText,
  gpsRecordsToTxt,
} from "../services/gps/gpsOutputService";
import {
  createDemoRadarTracks,
  parseRadarTrackFile,
} from "../services/radar/radarTrackParser";
import { radarTracksToCsv } from "../services/radar/radarTrackOutputService";
import { recordReportOperation, reportApi } from "../services/reportWorkspaceClient";
import { analysisPlotCapture, radarTrackCapture } from "../services/analysisReportCapture";
import { plotSeriesColor } from "../services/plotStyles";
import ChartHoverIndicators, { getChartHoverGeometry } from "../components/ChartHoverIndicators";

const plotOptions = [
  ["timeVsRange", "Time Vs Range", "time", "range"],
  ["timeVsAzimuth", "Time Vs Azimuth", "time", "azimuth"],
  ["timeVsElevation", "Time Vs Elevation", "time", "elevation"],
  ["timeVsHeight", "Time Vs Height", "time", "height"],
  ["timeVsAltitude", "Time Vs GPS Altitude", "time", "altitude"],
  ["timeVsSnr", "Time Vs SNR", "time", "snr"],
  ["timeVsRcs", "Time Vs RCS", "time", "rcs"],
  ["timeVsSpeed", "Time Vs Speed", "time", "speed"],
  ["timeVsHeading", "Time Vs Heading", "time", "heading"],
  ["rangeVsElevation", "Range Vs Elevation", "range", "elevation"],
  ["rangeVsAzimuth", "Range Vs Azimuth", "range", "azimuth"],
  ["rangeVsHeight", "Range Vs Height", "range", "height"],
  ["rangeVsSnr", "Range Vs SNR", "range", "snr"],
  ["gpsTrajectory", "Latitude vs Longitude (GPS Trajectory)"],
];
const specialPlotIds = new Set([
  "gpsTrajectory",
]);
const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100";
const buttonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";

const emptyGpsResult = {
  format: "",
  formatLabel: "",
  records: [],
  processed: [],
  totalCount: 0,
  invalidCount: 0,
  duplicateCount: 0,
  missingParameterCount: 0,
  errors: [],
  warnings: [],
  stats: null,
  start: "",
  end: "",
};

const showValue = (value, digits) => {
  if (value === null || value === undefined || value === "") return "N/A";
  return digits === undefined ? value : Number(value).toFixed(digits);
};

const gpsColumns = [
  ["Record", (record) => record.recordNumber],
  ["Timestamp (UTC)", (record) => record.timestamp],
  ["Time (sec)", (record) => showValue(record.elapsedSeconds, 3)],
  ["Latitude (deg)", (record) => showValue(record.latitude, 6)],
  ["Longitude (deg)", (record) => showValue(record.longitude, 6)],
  ["Height / Altitude MSL (m)", (record) => showValue(record.altitude, 1)],
  ["Speed (knots)", (record) => showValue(record.speedKnots, 1)],
  ["Speed (m/s)", (record) => showValue(record.speed, 2)],
  ["Heading (deg)", (record) =>
    `${showValue(record.heading, 1)}${record.headingSource === "CALCULATED" ? " (calc)" : ""}`],
  ["Direction", (record) => showValue(record.direction)],
  ["Geoid Sep. (m)", (record) => showValue(record.geoidSeparation, 1)],
  ["Ellipsoidal Ht (m)", (record) => showValue(record.ellipsoidalHeight, 1)],
  ["Satellites", (record) => showValue(record.satellites)],
  ["HDOP", (record) => showValue(record.hdop)],
  ["Fix Quality", (record) => showValue(record.fixQuality)],
  ["Range (km)", (record) => showValue(record.rangeKm, 3)],
  ["Azimuth (deg)", (record) => showValue(record.azimuth, 3)],
  ["Elevation (deg)", (record) => showValue(record.elevation, 3)],
];

function Panel({ title, eyebrow, children, className = "", hideOuterBorder = false }) {
  return (
    <section
      className={`dashboard-section rounded-2xl border border-slate-200 bg-white p-5 shadow-panel ${hideOuterBorder ? "dashboard-section-borderless" : ""} ${className}`}>
      <div className="dashboard-section-heading dashboard-panel-heading mb-4 flex items-center justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-blue-600">
            {eyebrow}
          </p>
          <h2 className="mt-1 text-lg font-semibold text-slate-900">{title}</h2>
        </div>
      </div>
      {children}
    </section>
  );
}

const knownRecordFieldNames = new Set(
  [
    "trackid",
    "recordnumber",
    "timestamp",
    "utctimestamp",
    "elapsedtime",
    "latitude",
    "longitude",
    "altitude",
    "east",
    "north",
    "up",
    "range",
    "rangekm",
    "azimuth",
    "elevation",
    "height",
    "snr",
    "rcs",
    "speed",
    "heading",
    "pri",
    "prf",
    "rawdata",
    "units",
  ],
);

export function getLinePoint(row, series) {
  const details = row?.details?.[series];
  if (details) return details;
  return row?.source && row[series] != null
    ? { ...row, series, y: row[series] }
    : null;
}

function samePlotPoint(first, second) {
  return Boolean(first && second && first.x === second.x && first.y === second.y &&
    first.series === second.series && first.timestamp === second.timestamp &&
    first.sourceRecordIndex === second.sourceRecordIndex);
}

export function PlotTooltip({
  point,
  coordinate,
  viewBox,
  xAxisLabel = "X",
  yAxisLabel = "Y",
  formatValue = (value) => String(value),
}) {
  if (!point) return null;
  const color = plotSeriesColor(point.series);
  const timestamp = point.utcTimestamp || point.timestamp || null;
  const chartWidth = viewBox?.width ?? 0;
  const placeLeft = coordinate?.x != null && chartWidth
    ? coordinate.x > chartWidth / 2
    : false;
  const verticalOffset = coordinate?.y != null
    ? coordinate.y < 48
      ? "translateY(0)"
      : "translateY(-50%)"
    : "none";
  const horizontalOffset = placeLeft ? "translateX(-100%)" : "translateX(0)";
  return (
    <div
      role="tooltip"
      className="graph-tooltip rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-slate-700"
      style={{
        width: "max-content",
        maxWidth: 260,
        boxShadow: "0 8px 24px rgba(15,23,42,.14)",
        marginLeft: placeLeft ? -14 : 14,
        marginTop: coordinate?.y != null ? 0 : 8,
        transform: `${horizontalOffset} ${verticalOffset}`,
      }}>
      <p className="flex items-center gap-2 font-semibold text-slate-900">
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        Track ID: {point.trackId || "Unavailable"}
      </p>
      <p className="mt-1 text-slate-600">Timestamp: {timestamp || "Unavailable"}</p>
      <p className="mt-1.5 text-slate-600">
        {xAxisLabel}: {formatValue(point.x)}
      </p>
      <p className="mt-0.5 text-slate-600">
        {yAxisLabel}: {formatValue(point.y)}
      </p>
    </div>
  );
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function formatAxisTick(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? String(Number(number.toPrecision(15)))
    : String(value);
}

function FileSummary({ file, format, records, status }) {
  const statusText = status.toLowerCase();
  const statusColor =
    statusText.includes("failed") ||
    statusText.includes("error") ||
    statusText.includes("no records") ||
    statusText.includes("0 valid records")
      ? "text-red-700"
      : statusText.includes("parsed") ||
          statusText.includes("completed") ||
          statusText.includes("demo mode")
        ? "text-emerald-700"
        : "text-slate-600";
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
      <span>
        Name{" "}
        <b className="block truncate text-slate-900">
          {file?.name || "No file selected"}
        </b>
      </span>
      <span>
        Format <b className="block text-slate-900">{format || "-"}</b>
      </span>
      <span>
        Size{" "}
        <b className="block text-slate-900">
          {file ? `${(file.size / 1024).toFixed(1)} KB` : "-"}
        </b>
      </span>
      <span>
        Records <b className="block text-slate-900">{records?.length || 0}</b>
      </span>
      <span className="col-span-2">
        Status{" "}
        <b className={`block ${statusColor}`}>
          {status}
        </b>
      </span>
    </div>
  );
}
function DataTable({ records, fields, empty = "No records to display." }) {
  if (!records.length)
    return <p className="p-4 text-sm text-slate-500">{empty}</p>;
  return (
    <div className="max-h-64 overflow-auto">
      <table className="w-full min-w-[680px] text-left text-xs">
        <thead className="sticky top-0 bg-slate-100 text-[10px] uppercase tracking-wide text-slate-500">
          <tr>
            {fields.map(([key, label]) => (
              <th key={key} className="px-3 py-2 font-semibold">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {records.slice(0, 100).map((record, index) => (
            <tr key={`${record.timestamp}-${index}`} className="text-slate-700">
              <td className="px-3 py-2">
                {record.timestamp || record.time || "-"}
              </td>
              {fields.slice(1).map(([key]) => (
                <td key={key} className="px-3 py-2">
                  {record[key] ?? "-"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FormatGuideModal({ onClose }) {
  const formats = [
    {
      name: "NMEA (.nmea, .nme, .txt, .log, .gps)",
      required: "GGA, RMC or GLL sentences ($GP, $GN and other talkers) with UTC time and a valid position fix.",
      optional: "GGA gives height, satellites and HDOP; RMC or VTG gives speed and heading. A checksum is verified when present. Missing values show as N/A.",
      units: "Coordinates use ddmm.mmmm / dddmm.mmmm with N/S/E/W; height is MSL in meters; speed is in knots and converted to m/s; timestamps are UTC.",
      example:
        "$GPGGA,120000.00,2645.6360,N,08322.3920,E,1,08,0.9,80.0,M,0.0,M,,\n$GPRMC,120000.00,A,2645.6360,N,08322.3920,E,0.0,0.0,081226,,,A",
    },
    {
      name: "IGC (.igc)",
      required: "An HFDTE date header and valid B-record fixes containing time, coordinates, validity, pressure altitude, and GNSS altitude.",
      optional: "Other IGC header records and flight metadata are ignored.",
      units: "UTC HHMMSS; latitude ddmmmmm and longitude dddmmmmm in thousandths of a minute; altitude in meters.",
      example:
        "AXXXAnalysisTool\nHFDTE081226\nB1200002645636N08322392EA0008000080\nB1200012645638N08322394EA0008200082",
    },
    {
      name: "CSV / column text (.csv, .txt, .log, .gps)",
      required: "A header row with Timestamp/UTC/Time, Latitude/Lat and Longitude/Lon columns, separated by commas, tabs, semicolons or spaces.",
      optional: "Altitude/Height, Speed/Velocity, Heading/Course/COG, Satellites, HDOP, Fix Quality and Track ID. Column names are case-insensitive.",
      units: "Decimal degrees; height in meters (or ft if the header says so); speed in knots unless the header says m/s or km/h; timestamp is ISO date-time or HH:mm:ss UTC.",
      example:
        "Timestamp,Latitude,Longitude,Altitude\n2026-12-08T12:00:00Z,26.7606,83.3732,80\n2026-12-08T12:00:01Z,26.7610,83.3740,82",
    },
    {
      name: "JSON (.json)",
      required: 'A top-level "records" array. Each record requires timestamp, latitude, and longitude.',
      optional: "Additional record properties are allowed and ignored.",
      units: "Latitude/longitude are decimal-degree numbers; altitude is meters; timestamps should be ISO 8601 UTC or HH:mm:ss.",
      example:
        '{\n  "records": [\n    {"timestamp":"2026-12-08T12:00:00Z","latitude":26.7606,"longitude":83.3732,"altitude":80},\n    {"timestamp":"2026-12-08T12:00:01Z","latitude":26.7610,"longitude":83.3740,"altitude":82}\n  ]\n}',
    },
    {
      name: "GPX (.gpx)",
      required: "A well-formed GPX document containing trkpt, rtept, or wpt elements; each point requires lat, lon, and time.",
      optional: "Other GPX metadata and point extensions are allowed and ignored.",
      units: "Latitude/longitude are decimal degrees; elevation is meters; time is ISO 8601 UTC.",
      example:
        '<gpx version="1.1" creator="AnalysisTool" xmlns="http://www.topografix.com/GPX/1/1">\n  <trk><trkseg>\n    <trkpt lat="26.7606" lon="83.3732"><ele>80</ele><time>2026-12-08T12:00:00Z</time></trkpt>\n    <trkpt lat="26.7610" lon="83.3740"><ele>82</ele><time>2026-12-08T12:00:01Z</time></trkpt>\n  </trkseg></trk>\n</gpx>',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 px-4 pb-8 pt-5"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="gps-format-guide-title"
        className="w-full max-w-5xl animate-[gpsSlideDown_220ms_ease-out] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 bg-slate-950 px-6 py-5 text-white">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-blue-300">
              GPS input reference
            </p>
            <h2 id="gps-format-guide-title" className="mt-1 text-xl font-semibold">
              Supported Formats / File Format Guide
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              The file contents are validated; filenames alone do not establish format.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label="Close file format guide">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap gap-2">
            <a href="/sample_gps.csv" download="gps_template.csv" className={`${buttonClass} bg-blue-600 text-white`}>
              <Download className="h-4 w-4" /> Download CSV template
            </a>
            <a href="/sample_gps.json" download="gps_template.json" className={`${buttonClass} bg-blue-600 text-white`}>
              <Download className="h-4 w-4" /> Download JSON template
            </a>
            {[
              ["NMEA", "/sample_gps.nmea"],
              ["IGC", "/sample_gps.igc"],
              ["GPX", "/sample_gps.gpx"],
            ].map(([label, href]) => (
              <a
                key={label}
                href={href}
                download
                className={`${buttonClass} border border-slate-200 bg-white text-slate-700`}>
                <Download className="h-4 w-4" /> Sample {label}
              </a>
            ))}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {formats.map((format) => (
              <article key={format.name} className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">{format.name}</h3>
                <p className="mt-2 text-xs leading-5 text-slate-600">
                  <b>Required:</b> {format.required}
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  <b>Types / units:</b> {format.units}
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  <b>Optional:</b> {format.optional}
                </p>
                <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-3 text-[11px] leading-5 text-emerald-200">
                  {format.example}
                </pre>
              </article>
            ))}
          </div>
          <p className="rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-900">
            Coordinates must be within valid latitude/longitude ranges. Rows missing a
            timestamp or coordinate are excluded and counted as invalid. Missing height,
            speed or heading is shown as N/A; range, azimuth and elevation need a height.
            Time-only logs are interpreted in UTC; records crossing midnight are
            unwrapped chronologically.
          </p>
        </div>
      </section>
    </div>
  );
}

function RadarFormatGuideModal({ onClose }) {
  const formats = [
    {
      name: "CSV (.csv, .txt)",
      required: "A header row with Track_ID or Track and Timestamp columns, separated by commas, tabs, semicolons or spaces. Each row represents a radar track record.",
      optional: "Range, Azimuth, Elevation, Height, SNR, RCS, Speed, Heading, PRI, PRF. Column names are case-insensitive; aliases are supported (e.g., Lat/Latitude, Lon/Longitude).",
      units: "Timestamp is ISO 8601 UTC or HH:mm:ss; Range in km, meters, or nm (auto-detected); Azimuth/Elevation in degrees; Height in meters; SNR in dB; Speed in m/s; PRI/PRF in microseconds.",
      example:
        "Track_ID,Timestamp,Range,Azimuth,Elevation,Height,SNR,Speed\nTRK-001,2026-08-24T10:30:00Z,47,-18,3.92,620,19.5,129\nTRK-001,2026-08-24T10:30:01Z,47.85,-17.7,3.95,628.5,20.3,129.8",
    },
    {
      name: "JSON (.json)",
      required: "A top-level 'tracks' array containing track objects, each with a 'trackId' and 'records' array. Each record requires at least timestamp and Track_ID.",
      optional: "Records can include range, azimuth, elevation, height, snr, rcs, speed, heading, pri, prf. A 'units' object at root level declares the units for each field.",
      units: "Timestamp ISO 8601 UTC or HH:mm:ss; numeric fields as numbers; units declared in metadata or units object (e.g., 'km', 'deg', 'dB', 'm/s').",
      example:
        '{\n  "units": { "range": "km", "azimuth": "deg", "elevation": "deg", "height": "m", "snr": "dB", "speed": "m/s" },\n  "tracks": [\n    {"trackId": "TRK-001", "records": [\n      {"timestamp": "2026-08-24T10:30:00Z", "range": 47, "azimuth": -18, "elevation": 3.92, "height": 620, "snr": 19.5, "speed": 129},\n      {"timestamp": "2026-08-24T10:30:01Z", "range": 47.85, "azimuth": -17.7, "elevation": 3.95, "height": 628.5, "snr": 20.3, "speed": 129.8}\n    ]}\n  ]\n}',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 px-4 pb-8 pt-5"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}>
      <section
        aria-modal="true"
        aria-labelledby="radar-format-guide-title"
        className="w-full max-w-5xl animate-[gpsSlideDown_220ms_ease-out] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 bg-slate-950 px-6 py-5 text-white">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-orange-300">
              Radar track reference
            </p>
            <h2 id="radar-format-guide-title" className="mt-1 text-xl font-semibold">
              Supported Formats / File Format Guide
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              The file contents are validated; filenames alone do not establish format.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label="Close file format guide">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap gap-2">
            <a href="/sample_radar_tracks.csv" download="radar_sample.csv" className={`${buttonClass} bg-orange-600 text-white`}>
              <Download className="h-4 w-4" /> Download CSV sample
            </a>
            <a href="/sample_radar_tracks.json" download="radar_sample.json" className={`${buttonClass} bg-orange-600 text-white`}>
              <Download className="h-4 w-4" /> Download JSON sample
            </a>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {formats.map((format) => (
              <article key={format.name} className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">{format.name}</h3>
                <p className="mt-2 text-xs leading-5 text-slate-600">
                  <b>Required:</b> {format.required}
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  <b>Optional:</b> {format.optional}
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  <b>Units:</b> {format.units}
                </p>
                <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-3 text-[11px] leading-5 text-emerald-200">
                  {format.example}
                </pre>
              </article>
            ))}
          </div>
          <p className="rounded-lg bg-orange-50 p-3 text-xs leading-5 text-orange-900">
            Track_ID or Track field is required to group records into tracks. Each record requires at least a timestamp.
            Missing optional fields show as N/A. Units are auto-detected from column headers or declared in metadata.
            Multiple records per track are supported; they are automatically ordered by timestamp.
          </p>
        </div>
      </section>
    </div>
  );
}

function AnalysisTools() {
  const [gps, setGps] = useState({
    ...emptyGpsResult,
    file: null,
    reference: {
      sensorReference: "LRDE",
      latitude: "26.7606",
      longitude: "83.3732",
      altitude: "80",
    },
    status: "Ready",
    error: "",
  });
  const [radar, setRadar] = useState({
    file: null,
    tracks: [],
    selected: [],
    rangeUnit: null,
    units: {},
    metadata: {},
    status: "Ready",
    error: "",
    demo: false,
  });
  const [plot, setPlot] = useState({
    selected: [],
    results: [],
    hiddenSeries: {},
    brushWindows: {},
    selectedPoint: null,
    warning: "",
    error: "",
    exportStatus: "",
  });
  const [plotMode, setPlotMode] = useState("independent"); // "independent" or "matched"
  const [activePlotMode, setActivePlotMode] = useState(null);
  const [hoveredPoint, setHoveredPoint] = useState(null);
  const panGestureRef = useRef(null);
  const selectedPointPanelRef = useRef(null);
  const plotOperationRef = useRef(null);
  const savingPlotsRef = useRef(false);
  const [savingPlots, setSavingPlots] = useState(false);
  const [offset, setOffset] = useState({
    range: 0,
    azimuth: 0,
    elevation: 0,
    time: 0,
    enabled: false,
  });
  const [radarSearch, setRadarSearch] = useState("");
  const [formatGuideOpen, setFormatGuideOpen] = useState(false);
  const [radarFormatGuideOpen, setRadarFormatGuideOpen] = useState(false);
  const [extractingGps, setExtractingGps] = useState(false);
  const [gpsPage, setGpsPage] = useState(0);
  const [savingRadarTrackData, setSavingRadarTrackData] = useState(false);
  useEffect(() => {
    if (!radar.tracks.length) return;
    try {
      saveRadarPlotDataset(
        radar.tracks,
        radar.selected,
        radar.rangeUnit,
        radar.units,
        radar.metadata,
      );
    } catch (error) {
      setRadar((current) => ({
        ...current,
        error: `Radar data could not be shared with Plot Generation: ${error.message}`,
      }));
    }
  }, [radar.tracks, radar.selected, radar.rangeUnit, radar.units, radar.metadata]);

  // Re-run plot when plotMode changes
  useEffect(() => {
    if (activePlotMode === "GPS_RADAR_COMBINED" && plot.results.length > 0) {
      // Trigger a re-plot with the new mode
      runPlotMode("GPS_RADAR_COMBINED");
    }
  }, [plotMode]);

  const loadGpsFile = async (file, { demo = false } = {}) => {
    if (!file) return;
    try {
      assertSupportedGpsFile(file.name, file.type);
      const parsed = parseGpsContent(file.name, await file.text());
      const count = parsed.records.length;
      console.debug("[GPS] parsed", {
        format: parsed.format,
        ...parsed.stats,
        valid: count,
        invalid: parsed.invalidCount,
      });
      setGps((current) => ({
        ...current,
        ...emptyGpsResult,
        ...parsed,
        file,
        status: count
          ? `${demo ? "DEMO MODE: parsed" : "Parsed"} ${count} valid records`
          : "Parse failed: no records",
        error: count
          ? ""
          : `No valid GPS records: ${parsed.errors[0]?.reason || "the file contains no position fixes."}`,
      }));
    } catch (error) {
      console.debug("[GPS] parse failed:", error.message);
      setGps((current) => ({
        ...current,
        ...emptyGpsResult,
        file,
        status: "Parse failed",
        error: error.message || "The selected GPS file could not be read.",
      }));
    }
    setGpsPage(0);
  };
  const readGps = (event) => {
    const file = event.target.files?.[0];
    // Reset so that choosing the same file again re-parses it.
    event.target.value = "";
    loadGpsFile(file);
  };
  const dropGps = (event) => {
    event.preventDefault();
    loadGpsFile(event.dataTransfer.files?.[0]);
  };
  const extractGps = async () => {
    const failExtraction = (message) => {
      setGps((current) => ({
        ...current,
        status: "Extraction failed",
        error: message,
      }));
      setExtractingGps(false);
    };
    setGps((current) => ({
      ...current,
      processed: [],
      status: "Extracting GPS records...",
      error: "",
    }));
    setExtractingGps(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!gps.file) {
      failExtraction("Select a GPS file before extracting.");
      return;
    }
    if (!gps.format || !gps.records.length) {
      failExtraction("The uploaded file has no valid GPS records to extract.");
      return;
    }

    const latitude = Number(gps.reference.latitude);
    const longitude = Number(gps.reference.longitude);
    const altitude = Number(gps.reference.altitude);
    if (
      gps.reference.latitude.trim() === "" ||
      gps.reference.longitude.trim() === "" ||
      gps.reference.altitude.trim() === "" ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180 ||
      !Number.isFinite(altitude)
    ) {
      failExtraction(
        "Sensor reference requires a valid altitude, latitude (-90 to 90), and longitude (-180 to 180).",
      );
      return;
    }

    const datasetStart = getGpsTimestampMilliseconds(gps.records[0]);
    const duration = getElapsedSeconds(
      gps.records[gps.records.length - 1],
      datasetStart,
    );
    const start = gps.start === "" ? 0 : Number(gps.start);
    const end = gps.end === "" ? duration : Number(gps.end);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end < 0 ||
      start > end ||
      start > duration ||
      end > duration
    ) {
      failExtraction(
        `Enter a valid interval from 0 to ${duration.toFixed(3)} seconds. Start must not exceed End.`,
      );
      return;
    }

    const sensorReference = {
      ...gps.reference,
      latitude,
      longitude,
      altitude,
    };
    const processed = gps.records
      .filter((record) => {
        const elapsed = getElapsedSeconds(record, datasetStart);
        return elapsed >= start && elapsed <= end;
      })
      .map((record, index) => {
        const elapsedSeconds = getElapsedSeconds(record, datasetStart);
        const numbered = { ...record, recordNumber: index + 1, elapsedSeconds };
        if (record.altitude === null)
          return {
            ...numbered,
            east: null,
            north: null,
            up: null,
            range: null,
            rangeKm: null,
            azimuth: null,
            elevation: null,
            sensorReference: sensorReference.sensorReference,
          };
        return calculateGpsParameters(numbered, sensorReference);
      });
    if (!processed.length) {
      setGps((current) => ({
        ...current,
        processed: [],
        status: "Extraction found no records",
        error: "No valid GPS records fall within the selected time interval.",
      }));
      setExtractingGps(false);
      return;
    }
    try {
      const dataset = createGpsPlotDataset(processed);
      saveGpsPlotDataset(dataset);
      recordReportOperation({
        module: "analysis-tools",
        operation: "GPS data extraction",
        description: `Extracted ${processed.length} valid GPS records from the selected time interval.`,
        inputFiles: gps.file?.name ? [gps.file.name] : [],
        configuration: {
          format: gps.format,
          start: gps.start,
          end: gps.end,
          sensorReference,
        },
        data: dataset,
      }).catch((error) => {
        setGps((current) => ({
          ...current,
          error: `GPS extraction completed, but report workspace capture failed: ${error.message}`,
        }));
      });
    } catch (error) {
      setGps((current) => ({
        ...current,
        processed,
        status: `Processing completed: ${processed.length} records`,
        error: `GPS data was extracted, but could not be transferred to Plot Generation: ${error.message}`,
      }));
      setGpsPage(0);
      setExtractingGps(false);
      return;
    }
    setGps((current) => ({
      ...current,
      processed,
      status: `Processing completed: ${processed.length} records`,
      error: "",
    }));
    setGpsPage(0);
    setExtractingGps(false);
  };
  const loadGpsDemo = async () => {
    try {
      let content;
      if (window.electronAPI?.readBundledSample) {
        content = await window.electronAPI.readBundledSample("sample_gps.nmea");
      } else {
        const response = await fetch(
          `${import.meta.env.BASE_URL}sample_gps.nmea`,
        );
        if (!response.ok) {
          throw new Error("GPS demo file could not be loaded.");
        }
        content = await response.text();
      }
      await loadGpsFile(
        new File([content], "sample_gps.nmea", { type: "text/plain" }),
        { demo: true },
      );
    } catch (error) {
      setGps((current) => ({
        ...current,
        status: "Demo load failed",
        error: error.message || "GPS demo file could not be loaded.",
      }));
    }
  };
  const clearGps = () => {
    clearGpsPlotDataset();
    setGps((current) => ({
      ...current,
      ...emptyGpsResult,
      file: null,
      status: "Ready",
      error: "",
    }));
  };
  const selectSensorReference = (name) => {
    const preset = getGpsSensorReference(name);
    setGps((current) => ({
      ...current,
      reference: {
        sensorReference: name,
        latitude: preset ? String(preset.latitude) : "",
        longitude: preset ? String(preset.longitude) : "",
        altitude: preset ? String(preset.altitude) : "",
      },
    }));
  };
  const readRadar = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseRadarTrackFile(file);
      if (parsed.tracks.length) {
        recordReportOperation(radarTrackCapture({
          tracks: parsed.tracks,
          fileName: file.name,
          rangeUnit: parsed.rangeUnit,
          units: parsed.units,
          metadata: parsed.metadata,
        })).catch((error) => {
          setRadar((current) => ({
            ...current,
            error: `Radar tracks loaded, but report workspace capture failed: ${error.message}`,
          }));
        });
      }
      setRadar({
        file,
        tracks: parsed.tracks,
        selected: [],
        rangeUnit: parsed.rangeUnit,
        units: parsed.units,
        metadata: parsed.metadata,
        status: `Loaded ${parsed.tracks.length} tracks`,
        error: parsed.tracks.length
          ? [
              parsed.missingTrackIdCount ? `${parsed.missingTrackIdCount} radar record(s) were excluded because their track ID is missing.` : "",
              parsed.invalidRecordCount ? `${parsed.invalidRecordCount} invalid radar record(s) were excluded.` : "",
            ].filter(Boolean).join(" ")
          : "Radar file contains no valid track records.",
        demo: false,
      });
    } catch (error) {
      setRadar((current) => ({
        ...current,
        file,
        tracks: [],
        selected: [],
        rangeUnit: null,
        units: {},
        metadata: {},
        status: "Parse failed",
        error: error.message,
      }));
    } finally {
      event.target.value = "";
    }
  };
  const toggleTrack = (trackId) =>
    setRadar((current) => ({
      ...current,
      selected: current.selected.includes(trackId)
        ? current.selected.filter((id) => id !== trackId)
        : [...current.selected, trackId],
    }));
  const selectedTracks = radar.tracks.filter((track) =>
    radar.selected.includes(track.trackId),
  );
  const visibleTracks = radar.tracks.filter((track) =>
    track.trackId.toLowerCase().includes(radarSearch.toLowerCase()),
  );
  const runPlotMode = (mode) => {
    plotOperationRef.current = null;
    setActivePlotMode(null);
    setPlot((current) => ({
      ...current,
      results: [],
      hiddenSeries: {},
      brushWindows: {},
      selectedPoint: null,
      warning: "",
      error: "",
    }));
    const dataset = getDatasetByMode(
      mode,
      gps.processed,
      selectedTracks,
    );
    if (mode === "RADAR_ONLY" && !dataset.radarTracks.length)
      return setPlot((current) => ({
        ...current,
        error: "Please select at least one radar track before plotting.",
      }));
    if (mode === "GPS_ONLY" && !dataset.gpsRecords.length)
      return setPlot((current) => ({
        ...current,
        error: "Please extract GPS data before plotting.",
      }));
    if (
      mode === "GPS_RADAR_COMBINED" &&
      (!dataset.gpsRecords.length || !dataset.radarTracks.length)
    )
      return setPlot((current) => ({
        ...current,
        error:
          "Combined mode requires extracted GPS records and at least one selected Radar track.",
      }));

    const selectedOptions = plotOptions.filter(([id]) =>
      plot.selected.includes(id),
    );
    if (!selectedOptions.length)
      return setPlot((current) => ({
        ...current,
        error: "Please select at least one graph option.",
      }));

    try {
      let warnings = [];

      const parameterOptions = selectedOptions.filter(
        ([id]) => !specialPlotIds.has(id),
      );
      const validation = validateSelectedParameters(parameterOptions, dataset);
      warnings.push(
        ...generateMissingParameterWarnings(validation.missing),
      );
      warnings.push(
        ...getUnknownUnitWarnings(
          parameterOptions.filter(([id]) =>
            validation.supportedOptions.includes(id),
          ),
          radar.units,
          radar.rangeUnit,
          dataset.radarTracks,
          mode,
        ),
      );
      const supportedOptions = parameterOptions.filter(([id]) =>
        validation.supportedOptions.includes(id),
      );
      const generated = buildSelectedPlots(
        supportedOptions,
        dataset.gpsRecords,
        dataset.radarTracks,
        radar.rangeUnit,
        offset,
        radar.units,
        mode,
        {
          gpsMetadata: GPS_PLOT_DATASET_METADATA,
          radarMetadata: radar.metadata,
          gpsFileName: gps.file?.name,
          radarFileName: radar.file?.name,
        },
        plotMode,
      );
      warnings.push(...generated.unavailable);
      let results = generated.plots;
      if (mode === "GPS_ONLY" && plot.selected.includes("gpsTrajectory")) {
        try {
          results.unshift(buildGpsTrajectoryPlot(dataset.gpsRecords));
        } catch (error) {
          warnings.push(`GPS Trajectory: ${error.message}`);
        }
      }
      if (!results.length && !warnings.length)
        warnings.push("No selected graphs contain sufficient valid data.");
      results = results.map((result) => ({ ...result, mode, reportPlotId: crypto.randomUUID() }));
      if (results.length) {
        plotOperationRef.current = recordReportOperation(analysisPlotCapture({
          mode, results, dataset, selectedPlotOptions: plot.selected,
          selectedTrackIds: radar.selected, offset,
          gpsFileName: gps.file?.name, radarFileName: radar.file?.name,
          radarUnits: radar.units, radarMetadata: radar.metadata, demo: radar.demo,
        })).then((operation) => ({ operation }), (error) => {
          setPlot((current) => ({
            ...current,
            warning: [current.warning, `Plots generated, but report workspace capture failed: ${error.message}`]
              .filter(Boolean)
              .join("\n"),
          }));
          return { error };
        });
      }
      setPlot((current) => ({
        ...current,
        results,
        hiddenSeries: {},
        brushWindows: {},
        selectedPoint: null,
        exportStatus: "",
        warning: [...new Set(warnings)].join("\n"),
        error: "",
      }));
      setActivePlotMode(
        results.some(
          (result) =>
            result.points?.length > 0 || result.chartData?.length > 0,
        )
          ? mode
          : null,
      );
    } catch (error) {
      setPlot((current) => ({
        ...current,
        results: [],
        selectedPoint: null,
        exportStatus: "",
        warning: "",
        error: error.message,
      }));
      setActivePlotMode(null);
    }
  };
  const plotRadar = () => runPlotMode("RADAR_ONLY");
  const plotGps = () => runPlotMode("GPS_ONLY");
  const plotCombined = () => runPlotMode("GPS_RADAR_COMBINED");
  const savePlotData = (format, plotId) => {
    const result = plot.results.find((item) => item.id === plotId);
    if (!result) {
      setPlot((current) => ({
        ...current,
        exportStatus: "",
        error: "The selected graph could not be found for export.",
      }));
      return;
    }
    const baseName =
      result.title
        .replace(/Latitude\s+vs\s+Longitude/gi, "Latitude_vs_Longitude")
        .replace(/GPS\s*\+\s*Radar/gi, "GPS_Radar")
        .replace(/[^a-z0-9]+/gi, "_")
        .replace(/^_+|_+$/g, "")
        .replace(/_+/g, "_") || "analysis_plot";
    try {
      if (format === "json") {
        downloadText(
          JSON.stringify(
            {
              metadata: {
                id: result.id,
                title: result.title,
                mode: result.mode || "",
                source: result.source,
                xAxisLabel: result.xAxisLabel,
                yAxisLabel: result.yAxisLabel,
                trackIds: result.tracks || [],
                units: {
                  x: result.xAxisLabel.match(/\(([^)]+)\)/)?.[1] || null,
                  y: result.yAxisLabel.match(/\(([^)]+)\)/)?.[1] || null,
                },
              },
              records: result.points,
              statistics: result.statistics || undefined,
            },
            null,
            2,
          ),
          `${baseName}.json`,
          "application/json",
        );
        setPlot((current) => ({
          ...current,
          error: "",
          exportStatus: `${result.title} JSON exported successfully.`,
        }));
        return;
      }
    const columns = [
      "Plot",
      "Plot Mode",
      "Source",
      "Series",
      "UTC Timestamp",
      "Timestamp (source)",
      "Track ID",
      "Record Number",
      "X Parameter",
      "Y Parameter",
      "X Unit",
      "Y Unit",
      "X",
      "Y",
      "Latitude",
      "Latitude Unit",
      "Longitude",
      "Longitude Unit",
      "Altitude (m)",
      "Altitude Unit",
      "East (m)",
      "North (m)",
      "Up (m)",
      "Range (source)",
      "Range Source Unit",
      "Range (km)",
      "Azimuth (source)",
      "Azimuth Source Unit",
      "Elevation (source)",
      "Elevation Source Unit",
      "Radar Height (source)",
      "Radar Height Source Unit",
      "SNR (source)",
      "SNR Source Unit",
      "RCS (source)",
      "RCS Source Unit",
      "Speed (source)",
      "Speed Source Unit",
      "Heading (source)",
      "Heading Source Unit",
      "PRI (source)",
      "PRI Source Unit",
      "PRF (source)",
      "PRF Source Unit",
      "Source Record (JSON)",
    ];
    const sourceUnit = (point, field, gpsUnit) =>
      point.source === "Radar"
        ? getRadarUnitInfo(field, point.units?.[field]).sourceLabel ||
          "unit not configured"
        : gpsUnit || "unit not configured";
      const rows = result.points.map((point) => [
        result.title,
        result.mode || "",
        point.source,
        point.series,
        point.utcTimestamp,
        point.timestamp,
        point.trackId,
        point.recordNumber,
        result.xAxisLabel.replace(/\s*\([^)]*\)/, ""),
        result.yAxisLabel.replace(/\s*\([^)]*\)/, ""),
        result.xAxisLabel.match(/\(([^)]+)\)/)?.[1],
        result.yAxisLabel.match(/\(([^)]+)\)/)?.[1],
        point.x,
        point.y,
        point.latitude,
        sourceUnit(point, "latitude", "deg"),
        point.longitude,
        sourceUnit(point, "longitude", "deg"),
        point.altitude,
        sourceUnit(point, "height", "m"),
        point.east,
        point.north,
        point.up,
        point.range,
        sourceUnit(point, "range", "m"),
        point.rangeKm,
        point.azimuth,
        sourceUnit(point, "azimuth", "deg"),
        point.elevation,
        sourceUnit(point, "elevation", "deg"),
        point.height,
        sourceUnit(point, "height"),
        point.snr,
        sourceUnit(point, "snr"),
        point.rcs,
        sourceUnit(point, "rcs"),
        point.speed,
        sourceUnit(point, "speed"),
        point.heading,
        sourceUnit(point, "heading", "deg"),
        point.pri,
        sourceUnit(point, "pri"),
        point.prf,
        sourceUnit(point, "prf"),
        JSON.stringify(point.rawData ?? {}),
      ]);
    downloadText(
      [
        columns.map(csvCell).join(","),
        ...rows.map((row) => row.map(csvCell).join(",")),
      ].join("\r\n"),
      `${baseName}.csv`,
      "text/csv",
    );
      setPlot((current) => ({
        ...current,
        error: "",
        exportStatus: `${result.title} CSV exported successfully.`,
      }));
    } catch (error) {
      setPlot((current) => ({
        ...current,
        exportStatus: "",
        error: `Could not export ${result.title}: ${error.message}`,
      }));
    }
  };
  const saveRenderedPlot = async (result, operationPromise, download) => {
    const plotId = result.id;
    const chartContainer = document.getElementById(`analysis-plot-${plotId}`);
    const container = chartContainer?.parentElement;
    if (!container || !chartContainer?.querySelector("svg") ||
        !container.getBoundingClientRect().width || !container.getBoundingClientRect().height) {
      throw new Error("The chart is hidden or not ready to export.");
    }
    let downloadStarted = false;
    try {
      const url = await toPng(container, {
        pixelRatio: 2,
        filter: (node) => !node.dataset?.plotExportExclude,
      });
      if (download) {
        const binary = atob(url.split(",")[1]);
        const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
        const downloadUrl = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
        const link = document.createElement("a");
        link.href = downloadUrl;
        link.download = `${plotId}.png`;
        link.click();
        downloadStarted = true;
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      }
      const capture = await operationPromise;
      if (!capture?.operation) throw new Error(`The report operation is unavailable: ${capture?.error?.message || "generate the plot again"}`);
      const visiblePoints = (result.points || []).filter((point) =>
        !plot.hiddenSeries[`${plotId}:${point.series}`] &&
        isPointInXRange(point, plot.brushWindows[plotId]),
      );
      const tracks = [...new Set(visiblePoints.map((point) => point.trackId).filter(Boolean))];
      const values = visiblePoints.map((point) => point.y).filter(Number.isFinite);
      const limits = values.reduce(([min, max], value) => [Math.min(min, value), Math.max(max, value)], [Infinity, -Infinity]);
      const range = values.length
        ? ` The visible ${result.yAxisLabel} values range from ${limits[0]} to ${limits[1]}.`
        : "";
      const description = `This ${result.source} plot compares ${result.yAxisLabel} with ${result.xAxisLabel}${tracks.length ? ` for tracks ${tracks.join(", ")}` : ""}.${range}`;
      const saved = await reportApi(`/api/report-workspace/operations/${capture.operation.id}/plots/${result.reportPlotId}/image`, {
        method: "POST",
        body: JSON.stringify({ image: url, description, tracks, recordCount: visiblePoints.length }),
      });
      if (!saved.plot?.id) throw new Error("The workspace did not return the saved plot ID.");
      if (saved.plot.id !== result.reportPlotId) {
        setPlot((current) => ({
          ...current,
          results: current.results.map((item) =>
            item.id === result.id && item.reportPlotId === result.reportPlotId
              ? { ...item, reportPlotId: saved.plot.id }
              : item),
        }));
      }
    } catch (error) {
      throw new Error(downloadStarted ? `PNG download started, but workspace save failed: ${error.message}` : error.message);
    }
  };
  const savePlotPng = async (plotId) => {
    if (savingPlotsRef.current) return;
    const results = plotId ? plot.results.filter((item) => item.id === plotId) : plot.results;
    if (!results.length) {
      setPlot((current) => ({ ...current, error: "No generated plots are available to save.", exportStatus: "" }));
      return;
    }
    savingPlotsRef.current = true;
    setSavingPlots(true);
    setPlot((current) => ({ ...current, error: "", exportStatus: "" }));
    try {
      const { saved, failed } = await savePlotBatch(results, (result) =>
        saveRenderedPlot(result, plotOperationRef.current, Boolean(plotId)),
      );
      setPlot((current) => ({
        ...current,
        exportStatus: saved.length ? `${saved.length} plot${saved.length === 1 ? "" : "s"} saved to Report Workspace.${plotId ? " PNG download started." : ""}` : "",
        error: failed.map(({ plot: failedPlot, error }) => `${failedPlot.title}: ${error}`).join("\n"),
      }));
    } finally {
      savingPlotsRef.current = false;
      setSavingPlots(false);
    }
  };
  const togglePlotSeries = (plotId, series) =>
    setPlot((current) => {
      const key = `${plotId}:${series}`;
      return {
        ...current,
        hiddenSeries: {
          ...current.hiddenSeries,
          [key]: !current.hiddenSeries[key],
        },
      };
    });
  const selectPlotPoint = (plotId, point) => {
    const resolvedPoint = point?.payload ?? point;
    if (!resolvedPoint) return;
    setPlot((current) => ({
      ...current,
      selectedPoint: { plotId, point: resolvedPoint },
    }));
    requestAnimationFrame(() => {
      selectedPointPanelRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  };
  const hoverPlotPoint = (event, plotId, point) => {
    const chart = event.currentTarget.closest("[id^='analysis-plot-']");
    if (!chart) return;
    setHoveredPoint({
      plotId, point,
      ...getChartHoverGeometry(chart, event.currentTarget),
    });
  };
  const setPlotXRange = (plotId, data, startX, endX) => {
    const selection = getBrushSelectionForXRange(data, { startX, endX });
    if (!selection) return;
    const fullRange = getBrushXRange(data, {
      startIndex: 0,
      endIndex: data.length - 1,
    });
    setPlot((current) => {
      const brushWindows = { ...current.brushWindows };
      if (
        fullRange &&
        selection.startX <= fullRange.startX &&
        selection.endX >= fullRange.endX
      ) {
        delete brushWindows[plotId];
      } else {
        brushWindows[plotId] = selection;
      }
      return { ...current, brushWindows };
    });
  };
  const zoomPlot = (plotId, data, factor, anchorX) => {
    const fullRange = getBrushXRange(data, {
      startIndex: 0,
      endIndex: data.length - 1,
    });
    if (!fullRange) return;
    const currentRange = plot.brushWindows[plotId] || fullRange;
    const fullSpan = fullRange.endX - fullRange.startX;
    const currentSpan = currentRange.endX - currentRange.startX;
    if (fullSpan <= 0 || currentSpan <= 0) return;

    const uniqueX = [...new Set(data.map((point) => point.x).filter(Number.isFinite))]
      .sort((first, second) => first - second);
    const minStep = uniqueX.reduce((smallest, value, index) => {
      if (index === 0) return smallest;
      const step = value - uniqueX[index - 1];
      return step > 0 ? Math.min(smallest, step) : smallest;
    }, Infinity);
    const minimumSpan = Number.isFinite(minStep)
      ? Math.min(fullSpan, minStep)
      : fullSpan;
    if (factor < 1 && currentSpan <= minimumSpan) return;
    const nextSpan = Math.min(
      fullSpan,
      Math.max(minimumSpan, currentSpan * factor),
    );
    if (Math.abs(nextSpan - currentSpan) <= Number.EPSILON * fullSpan) return;

    const center = Number.isFinite(anchorX)
      ? Math.max(currentRange.startX, Math.min(currentRange.endX, anchorX))
      : currentRange.startX + currentSpan / 2;
    let startX =
      center - ((center - currentRange.startX) / currentSpan) * nextSpan;
    startX = Math.max(
      fullRange.startX,
      Math.min(fullRange.endX - nextSpan, startX),
    );
    setPlotXRange(plotId, data, startX, startX + nextSpan);
  };
  const beginChartPan = (event, plotId, data) => {
    if (!event.shiftKey || event.button !== 0) return;
    const chart = event.currentTarget.querySelector("svg.recharts-surface");
    const targetChart = event.target.closest?.("svg.recharts-surface");
    if (
      !chart ||
      targetChart !== chart ||
      event.target.closest?.(".recharts-brush")
    )
      return;
    const plotBounds = chart
      .querySelector(".recharts-cartesian-grid")
      ?.getBoundingClientRect();
    if (
      !plotBounds ||
      event.clientX < plotBounds.left ||
      event.clientX > plotBounds.right
    )
      return;
    const fullRange = getBrushXRange(data, {
      startIndex: 0,
      endIndex: data.length - 1,
    });
    if (!fullRange || fullRange.endX <= fullRange.startX) return;
    const currentRange = plot.brushWindows[plotId] || fullRange;
    panGestureRef.current = {
      plotId,
      data,
      pointerId: event.pointerId,
      clientX: event.clientX,
      plotWidth: plotBounds.width,
      currentRange,
      fullRange,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const moveChartPan = (event) => {
    const gesture = panGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const span = gesture.currentRange.endX - gesture.currentRange.startX;
    const shift =
      ((event.clientX - gesture.clientX) / gesture.plotWidth) * span;
    const startX = Math.max(
      gesture.fullRange.startX,
      Math.min(
        gesture.fullRange.endX - span,
        gesture.currentRange.startX - shift,
      ),
    );
    setPlotXRange(gesture.plotId, gesture.data, startX, startX + span);
  };
  const endChartPan = (event) => {
    if (panGestureRef.current?.pointerId === event.pointerId)
      panGestureRef.current = null;
  };
  const updateBrushWindow = (plotId, range, data) => {
    const selectedRange = getBrushXRange(data, range);
    if (!selectedRange) return;
    const previousRange = plot.brushWindows[plotId];
    if (
      previousRange &&
      range.startIndex - previousRange.startIndex ===
        range.endIndex - previousRange.endIndex &&
      range.startIndex !== previousRange.startIndex &&
      range.endIndex - range.startIndex ===
        previousRange.endIndex - previousRange.startIndex
    ) {
      const fullRange = getBrushXRange(data, {
        startIndex: 0,
        endIndex: data.length - 1,
      });
      const width = previousRange.endX - previousRange.startX;
      if (fullRange && width > 0) {
        let startX = selectedRange.startX;
        startX = Math.max(
          fullRange.startX,
          Math.min(fullRange.endX - width, startX),
        );
        setPlotXRange(plotId, data, startX, startX + width);
        return;
      }
    }
    setPlot((current) => ({
      ...current,
      brushWindows: {
        ...current.brushWindows,
        [plotId]: selectedRange,
      },
    }));
  };
  const saveGps = () =>
    downloadText(
      gpsRecordsToTxt(gps.processed),
      `processed_gps_${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}.txt`,
    );
  const saveSelectedRadarTracks = async () => {
    if (!selectedTracks.length) return;
    setSavingRadarTrackData(true);
    try {
      const content = radarTracksToCsv(selectedTracks, radar.units);
      const defaultFileName = `selected_radar_tracks_${new Date()
        .toISOString()
        .replace(/[-:]/g, "")
        .slice(0, 15)}`;
      if (window.electronAPI?.saveRadarTrackData) {
        const result = await window.electronAPI.saveRadarTrackData({
          defaultFileName: `${defaultFileName}.csv`,
          csvContent: content,
        });
        if (result.canceled) return;
        setRadar((current) => ({
          ...current,
          error: "",
          status: `Selected Radar track data saved to ${result.path}.`,
        }));
      } else {
        downloadText(
          content,
          `${defaultFileName}.csv`,
          "text/csv;charset=utf-8",
        );
        setRadar((current) => ({
          ...current,
          error: "",
          status: "Selected Radar track data downloaded as CSV.",
        }));
      }
      try {
        await recordReportOperation(radarTrackCapture({
          tracks: selectedTracks,
          fileName: radar.file?.name,
          rangeUnit: radar.rangeUnit,
          units: radar.units,
          metadata: radar.metadata,
          selected: true,
          demo: radar.demo,
        }));
      } catch (error) {
        setRadar((current) => ({
          ...current,
          error: `Selected Radar track data was saved, but report workspace capture failed: ${error.message}`,
        }));
      }
    } catch (error) {
      setRadar((current) => ({
        ...current,
        error: `Could not save selected Radar track data: ${error.message}`,
      }));
    } finally {
      setSavingRadarTrackData(false);
    }
  };
  const resetOffset = () =>
    setOffset({ range: 0, azimuth: 0, elevation: 0, time: 0, enabled: false });
  const radarPreview = selectedTracks.flatMap((track) =>
    track.records.map((record) => ({ ...record, trackId: track.trackId })),
  );
  const gpsDatasetStart = gps.records.length
    ? getGpsTimestampMilliseconds(gps.records[0])
    : null;
  const gpsDuration =
    gps.records.length > 1
      ? getElapsedSeconds(gps.records[gps.records.length - 1], gpsDatasetStart)
      : 0;
  const gpsTableRecords = gps.processed;
  const gpsTableColumns = gps.processed.some((record) => record.trackId)
    ? [gpsColumns[0], ["Track ID", (record) => showValue(record.trackId)], ...gpsColumns.slice(1)]
    : gpsColumns;
  const gpsIssues = [...gps.errors, ...gps.warnings];
  const nmeaStat = (name) => gps.stats?.[name] ?? "N/A";
  const gpsStatistics = [
    ["Detected format", gps.formatLabel],
    ["Total lines", gps.stats?.totalLines],
    ["NMEA sentences", nmeaStat("sentences")],
    ["Valid GGA", nmeaStat("validGga")],
    ["Valid RMC", nmeaStat("validRmc")],
    ["Matched GGA/RMC", nmeaStat("matched")],
    ["Total records", gps.totalCount],
    ["Valid records", gps.records.length],
    ["Invalid records", gps.invalidCount],
    ["Duplicate records", gps.duplicateCount],
    ["Missing parameters", gps.missingParameterCount],
    ["Extracted records", gps.processed.length],
  ];
  const gpsPageSize = 25;
  const gpsPageCount = Math.ceil(gpsTableRecords.length / gpsPageSize);
  const visibleGpsRecords = gpsTableRecords.slice(
    gpsPage * gpsPageSize,
    (gpsPage + 1) * gpsPageSize,
  );

  return (
    <div className="space-y-5 pb-8">
      <header className="flex items-center justify-between rounded-2xl bg-slate-950 px-6 py-5 text-white shadow-panel">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-blue-500/20 p-3 text-blue-300">
            <Activity />
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-[0.3em] text-blue-300">
              Engineering workstation
            </p>
            <h1 className="text-2xl font-semibold">Analysis Tools</h1>
          </div>
        </div>
        <span className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-300">
          Local processing
        </span>
      </header>
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel
          title="GPS"
          eyebrow="01 / Input and processing"
          className="section-accent-blue"
          hideOuterBorder>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <label
              onDragOver={(event) => event.preventDefault()}
              onDrop={dropGps}
              className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-600">
              <Upload className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {gps.file?.name ||
                  "Choose or drop NMEA, TXT, LOG, GPS, CSV, IGC, JSON or GPX file"}
              </span>
              <input
                type="file"
                accept={GPS_FILE_EXTENSIONS.join(",")}
                onChange={readGps}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => setFormatGuideOpen(true)}
              className={`${buttonClass} border border-blue-200 bg-blue-50 text-blue-700`}>
              <FileText className="h-4 w-4" />
              Supported Formats
            </button>
            <button
              type="button"
              onClick={clearGps}
              className={`${buttonClass} border border-slate-200 bg-white text-slate-600`}>
              <X className="h-4 w-4" />
              Clear
            </button>
          </div>
          {/* <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            <button
              type="button"
              onClick={loadGpsDemo}
              className="font-semibold text-blue-700 underline">
              Load DEMO MODE GPS
            </button>
            <a
              href="/sample_gps.nmea"
              download="sample_gps.nmea"
              className="text-slate-500 underline">
              Download sample NMEA file
            </a>
          </div> */}
          <FileSummary
            file={gps.file}
            format={gps.format}
            records={gps.records}
            status={gps.status}
          />
          <div className="mt-4 space-y-4">
            <fieldset className="rounded-lg border border-slate-200 p-3">
              <legend className="px-1 text-sm font-semibold text-slate-700">
                Sensor Reference
              </legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700">
                {["LRDE", "Kolar", "Other"].map((name) => (
                  <label key={name} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      checked={gps.reference.sensorReference === name}
                      onChange={() => selectSensorReference(name)}
                    />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
            <section className="dashboard-subsection rounded-lg border border-slate-200 p-3">
              <h3 className="mb-3 text-sm font-semibold text-slate-700">
                Sensor Coordinates
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="text-xs text-slate-500">
                  Reference Latitude (degree)
                  <input
                    type="number"
                    min="-90"
                    max="90"
                    step="any"
                    value={gps.reference.latitude}
                    onChange={(e) =>
                      setGps((current) => ({
                        ...current,
                        reference: {
                          ...current.reference,
                          latitude: e.target.value,
                        },
                      }))
                    }
                    className={inputClass}
                    placeholder="e.g. 26.7606"
                    disabled={gps.reference.sensorReference !== "Other"}
                  />
                </label>
                <label className="text-xs text-slate-500">
                  Reference Longitude (degree)
                  <input
                    type="number"
                    min="-180"
                    max="180"
                    step="any"
                    value={gps.reference.longitude}
                    onChange={(e) =>
                      setGps((current) => ({
                        ...current,
                        reference: {
                          ...current.reference,
                          longitude: e.target.value,
                        },
                      }))
                    }
                    className={inputClass}
                    placeholder="e.g. 83.3732"
                    disabled={gps.reference.sensorReference !== "Other"}
                  />
                </label>
                <label className="text-xs text-slate-500">
                  Reference Altitude (m)
                  <input
                    value={gps.reference.altitude}
                    onChange={(e) =>
                      setGps((current) => ({
                        ...current,
                        reference: {
                          ...current.reference,
                          altitude: e.target.value,
                        },
                      }))
                    }
                    className={inputClass}
                    placeholder="meters"
                    disabled={gps.reference.sensorReference !== "Other"}
                  />
                </label>
              </div>
            </section>
            <section className="dashboard-subsection rounded-lg border border-slate-200 p-3">
              <h3 className="mb-3 text-sm font-semibold text-slate-700">
                Extraction Time Interval
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-slate-500">
                  Start Time (sec)
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={gps.start}
                    onChange={(e) =>
                      setGps((current) => ({
                        ...current,
                        start: e.target.value,
                      }))
                    }
                    className={inputClass}
                    placeholder="0"
                  />
                </label>
                <label className="text-xs text-slate-500">
                  End Time (sec, optional)
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={gps.end}
                    onChange={(e) =>
                      setGps((current) => ({ ...current, end: e.target.value }))
                    }
                    className={inputClass}
                    placeholder={
                      gps.records.length
                        ? gpsDuration.toFixed(3)
                        : "Dataset end"
                    }
                  />
                </label>
              </div>
            </section>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={extractGps}
                disabled={extractingGps}
                className={`${buttonClass} bg-blue-600 text-white hover:bg-blue-700`}>
                {extractingGps ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Activity className="h-4 w-4" />
                )}
                {extractingGps ? "Extracting..." : "Extract"}
              </button>
            </div>
          </div>
          {gps.file && gps.format && (
            <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <div className="grid gap-2 sm:grid-cols-2">
                <span>
                  Available dataset:{" "}
                  <b>
                    {gps.records.length
                      ? `0–${gpsDuration.toFixed(3)} sec`
                      : "Unavailable"}
                  </b>
                </span>
                <span>
                  UTC range:{" "}
                  <b>
                    {gps.records.length
                      ? `${gps.records[0].timestamp} — ${gps.records[gps.records.length - 1].timestamp}`
                      : "Unavailable"}
                  </b>
                </span>
                {gpsStatistics.map(([label, value]) => (
                  <span key={label}>
                    {label}: <b>{value}</b>
                  </span>
                ))}
                {gps.processed.length > 0 && (
                  <span className="sm:col-span-2">
                    Selected interval:{" "}
                    <b>
                      {gps.start === "" ? "0" : gps.start}–
                      {gps.end === "" ? gpsDuration.toFixed(3) : gps.end} sec
                    </b>
                  </span>
                )}
              </div>
            </div>
          )}
          {gps.error && (
            <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {gps.error}
            </p>
          )}
          {gpsIssues.length > 0 && (
            <details className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              <summary className="cursor-pointer font-semibold">
                Parsing messages: {gps.errors.length} errors,{" "}
                {gps.warnings.length} warnings
              </summary>
              <ul className="mt-2 max-h-40 space-y-1 overflow-auto">
                {gpsIssues.slice(0, 50).map(({ line, reason }, index) => (
                  <li key={index}>
                    {line ? `Line ${line}: ` : ""}
                    {reason}
                  </li>
                ))}
              </ul>
              {gpsIssues.length > 50 && (
                <p className="mt-1">…and {gpsIssues.length - 50} more.</p>
              )}
            </details>
          )}
          <div className="mt-4 overflow-hidden rounded-lg border border-slate-200">
            {gps.processed.length ? (
              <>
                <div className="max-h-80 overflow-auto">
                  <table className="w-full whitespace-nowrap text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-[10px] uppercase tracking-wide text-slate-500">
                      <tr>
                        {gpsTableColumns.map(([heading]) => (
                          <th key={heading} className="px-3 py-2 font-semibold">
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleGpsRecords.map((record) => (
                        <tr
                          key={record.recordNumber}
                          className="text-slate-700">
                          {gpsTableColumns.map(([heading, render]) => (
                            <td key={heading} className="px-3 py-2">
                              {render(record)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {gpsPageCount > 1 && (
                  <div className="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-xs text-slate-600">
                    <span>
                      Showing {gpsPage * gpsPageSize + 1}–
                      {Math.min(
                        (gpsPage + 1) * gpsPageSize,
                        gpsTableRecords.length,
                      )}{" "}
                      of {gpsTableRecords.length}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={gpsPage === 0}
                        onClick={() => setGpsPage((page) => page - 1)}
                        className={`${buttonClass} border border-slate-200 bg-white`}>
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={gpsPage >= gpsPageCount - 1}
                        onClick={() => setGpsPage((page) => page + 1)}
                        className={`${buttonClass} border border-slate-200 bg-white`}>
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="p-4 text-sm text-slate-500">
                Extract valid GPS records to display the selected time interval.
              </p>
            )}
          </div>
          {gps.processed.length > 0 && (
            <button
              type="button"
              onClick={saveGps}
              className={`${buttonClass} mt-3 bg-emerald-600 text-white hover:bg-emerald-700`}>
              <FileDown className="h-4 w-4" />
              Save GPS TXT
            </button>
          )}
        </Panel>
        <Panel
          title="Radar Track"
          eyebrow="02 / Track extraction"
          className="section-accent-orange"
          hideOuterBorder>
          <div className="flex gap-2">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-600">
              <Upload className="h-4 w-4" />
              {radar.file?.name || "Choose CSV or JSON track file"}
              <input
                type="file"
                accept=".csv,.txt,.json"
                onChange={readRadar}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => setRadarFormatGuideOpen(true)}
              className={`${buttonClass} border border-orange-200 bg-orange-50 text-orange-700`}>
              <FileText className="h-4 w-4" />
              Supported Formats
            </button>
            <button
              type="button"
              onClick={() => {
                setRadar({
                  file: null,
                  tracks: [],
                  selected: [],
                  rangeUnit: null,
                  units: {},
                  metadata: {},
                  status: "Ready",
                  error: "",
                  demo: false,
                });
                try {
                  clearRadarPlotDataset();
                } catch (error) {
                  setRadar((current) => ({
                    ...current,
                    error: `Could not clear shared Radar data: ${error.message}`,
                  }));
                }
              }}
              className={`${buttonClass} border border-slate-200 bg-white text-slate-600`}>
              <X className="h-4 w-4" />
              Clear
            </button>
          </div>
          <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 p-3 text-sm">
            <span>Number of Tracks</span>
            <b className="text-lg text-blue-700">{radar.tracks.length}</b>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="dashboard-subsection rounded-lg border border-slate-200">
              <div className="flex items-center justify-between border-b p-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={
                      radar.selected.length === radar.tracks.length &&
                      radar.tracks.length > 0
                    }
                    onChange={(event) =>
                      setRadar((current) => ({
                        ...current,
                        selected: event.target.checked
                          ? current.tracks.map((track) => track.trackId)
                          : [],
                      }))
                    }
                  />
                  Select all tracks
                </label>
                <input
                  value={radarSearch}
                  onChange={(e) => setRadarSearch(e.target.value)}
                  className="w-28 rounded border px-2 py-1 text-xs"
                  placeholder="Search"
                />
              </div>
              <div className="max-h-48 overflow-auto p-2">
                {visibleTracks.map((track) => (
                  <label
                    key={track.trackId}
                    className="flex items-center gap-2 rounded px-2 py-2 text-sm hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={radar.selected.includes(track.trackId)}
                      onChange={() => toggleTrack(track.trackId)}
                    />
                    {track.trackId}
                  </label>
                ))}
              </div>
            </div>
            <div className="dashboard-subsection rounded-lg border border-slate-200">
              <div className="border-b p-3">
                <b className="text-sm">
                  Selected Tracks ({selectedTracks.length})
                </b>
              </div>
              <div className="max-h-48 overflow-auto p-3 text-sm text-slate-600">
                {selectedTracks.map((track) => (
                  <p key={track.trackId} className="py-1">
                    {track.trackId}
                  </p>
                ))}
                {!selectedTracks.length && (
                  <p className="text-slate-400">
                    Select tracks to inspect them.
                  </p>
                )}
              </div>
            </div>
          </div>
          {radar.status && (
            <p className="mt-3 text-xs text-slate-500">{radar.status}</p>
          )}
          {radar.error && (
            <p className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {radar.error}
            </p>
          )}
          <div className="dashboard-subsection mt-4 overflow-auto rounded-lg border border-slate-200">
            <DataTable
              records={radarPreview}
              fields={[
                ["timestamp", "Timestamp"],
                ["trackId", "Track ID"],
                ["range", "Range"],
                ["azimuth", "Azimuth"],
                ["elevation", "Elevation"],
                ["height", "Height"],
                ["snr", "SNR"],
                ["speed", "Speed"],
              ]}
              empty="Select a track to preview records."
            />
          </div>
          <button
            type="button"
            onClick={saveSelectedRadarTracks}
            disabled={!selectedTracks.length || savingRadarTrackData}
            className={`${buttonClass} mt-3 bg-emerald-600 text-white hover:bg-emerald-700`}>
            <FileDown className="h-4 w-4" />
            {savingRadarTrackData
              ? "Saving selected tracks..."
              : "Save Selected Track Data"}
          </button>
          {/* <button
            type="button"
            onClick={() =>
              setRadar({
                file: null,
                tracks: createDemoRadarTracks(),
                selected: ["DEMO-001"],
                rangeUnit: "km",
                units: {
                  range: "km",
                  azimuth: "deg",
                  elevation: "deg",
                  height: "m",
                  snr: "dB",
                  rcs: "dBsm",
                  speed: "m/s",
                  heading: "deg",
                  pri: "us",
                },
                status: "DEMO MODE: sample track loaded",
                error: "",
                demo: true,
              })
            }
            className="mt-3 text-xs font-semibold text-slate-500 underline">
            Load DEMO MODE track
          </button> */}
        </Panel>
      </div>
      <Panel
        title="Plot Generation"
        eyebrow="03 / Visualization"
        className="section-accent-cyan"
        hideOuterBorder>
        <div className="text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={plot.selected.length === plotOptions.length}
              onChange={(event) =>
                setPlot((current) => ({
                  ...current,
                  selected: event.target.checked
                    ? plotOptions.map(([id]) => id)
                    : [],
                }))
              }
            />
            Select all plot types
          </label>
        </div>
        <div className="mt-4 grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
          {plotOptions.map(([id, label]) => (
            <label
              key={id}
              className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={plot.selected.includes(id)}
                onChange={() =>
                  setPlot((current) => ({
                    ...current,
                    selected: current.selected.includes(id)
                      ? current.selected.filter((item) => item !== id)
                      : [...current.selected, id],
                  }))
                }
              />
              {label}
            </label>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={plotRadar}
            disabled={savingPlots}
            aria-pressed={activePlotMode === "RADAR_ONLY"}
            className={
              activePlotMode === "RADAR_ONLY"
                ? `${buttonClass} border border-blue-700 bg-blue-600 text-white shadow-sm`
                : `${buttonClass} border border-slate-200 bg-white text-slate-700`
            }>
            Plot Radar Track
          </button>
          <button
            type="button"
            onClick={plotGps}
            disabled={savingPlots}
            aria-pressed={activePlotMode === "GPS_ONLY"}
            className={
              activePlotMode === "GPS_ONLY"
                ? `${buttonClass} border border-blue-700 bg-blue-600 text-white shadow-sm`
                : `${buttonClass} border border-blue-200 bg-blue-50 text-blue-700`
            }>
            Plot GPS Track
          </button>
          <button
            type="button"
            onClick={plotCombined}
            disabled={savingPlots}
            aria-pressed={activePlotMode === "GPS_RADAR_COMBINED"}
            className={
              activePlotMode === "GPS_RADAR_COMBINED"
                ? `${buttonClass} border border-blue-700 bg-blue-600 text-white shadow-sm`
                : `${buttonClass} border border-slate-200 bg-white text-slate-700`
            }>
            Plot GPS + Radar
          </button>
          <button
            type="button"
            disabled={savingPlots}
            onClick={() => {
              setActivePlotMode(null);
              setPlot((current) => ({
                ...current,
                results: [],
                hiddenSeries: {},
                brushWindows: {},
                selectedPoint: null,
                exportStatus: "",
                warning: "",
                error: "",
              }));
            }}
            className={`${buttonClass} border border-slate-200 bg-white text-slate-600`}>
            <RotateCcw className="h-4 w-4" />
            Clear Plot
          </button>
          <button
            type="button"
            onClick={() => savePlotPng()}
            disabled={savingPlots}
            className={`${buttonClass} border border-cyan-700 bg-cyan-700 text-white disabled:opacity-50`}>
            <FileDown className="h-4 w-4" />
            {savingPlots ? "Saving plots..." : "Save All Plots"}
          </button>
        </div>
        {activePlotMode === "GPS_RADAR_COMBINED" && (
          <div className="mt-3 flex gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="plotMode"
                value="independent"
                checked={plotMode === "independent"}
                onChange={(e) => setPlotMode(e.target.value)}
                className="cursor-pointer"
              />
              <span className="cursor-pointer">
                Independent Trajectories (No Timestamp Matching)
              </span>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="plotMode"
                value="matched"
                checked={plotMode === "matched"}
                onChange={(e) => setPlotMode(e.target.value)}
                className="cursor-pointer"
              />
              <span className="cursor-pointer">
                Timestamp Matched (±500 ms)
              </span>
            </label>
          </div>
        )}
        {plot.error && (
          <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {plot.error}
          </p>
        )}
        {plot.exportStatus && (
          <p
            role="status"
            className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
            {plot.exportStatus}
          </p>
        )}
        {plot.warning && (
          <div
            role="status"
            className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <b>Parameter Availability Warning</b>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {plot.warning.split(/\r?\n/).map((warning, index) => (
                <li key={`${warning}-${index}`}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
        {plot.results.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-2">
            <p className="self-center text-xs text-slate-500">
              Drag brush handles to set the range, drag its selection to pan, or
              Shift-drag the chart to pan. Click legend entries to toggle
              tracks.
            </p>
          </div>
        )}
        {plot.results.length > 0 && (
          <div
            aria-busy={savingPlots}
            className={`mt-4 grid gap-4 xl:grid-cols-2 ${savingPlots ? "pointer-events-none" : ""}`}>
            {plot.results.map((result) => {
              const chartData =
                result.kind === "scatter" ? result.points : result.chartData;
              const selectedRange = plot.brushWindows[result.id];
              const selectedPoint =
                plot.selectedPoint?.plotId === result.id
                  ? plot.selectedPoint.point
                  : null;
              const fullRange =
                result.kind === "trajectory" && chartData.length
                  ? chartData.reduce(
                      (range, point) => ({
                        startX: Math.min(range.startX, point.x),
                        endX: Math.max(range.endX, point.x),
                      }),
                      { startX: Infinity, endX: -Infinity },
                    )
                  : getBrushXRange(chartData, {
                      startIndex: 0,
                      endIndex: chartData.length - 1,
                    });
              const viewportRange = selectedRange || fullRange;
              const windowData = chartData.filter((point) =>
                isPointInXRange(point, selectedRange),
              );
              const baseSeries = (series) =>
                result.seriesGroups?.[series] || series;
              const visibleSeries = result.series.filter(
                (series) =>
                  !plot.hiddenSeries[`${result.id}:${baseSeries(series)}`],
              );
              const legendSeries = [...new Set(result.series.map(baseSeries))];
              const legendPayload = legendSeries.map((series) => ({
                value: series,
                type: "line",
                color: plotSeriesColor(series),
                inactive: Boolean(plot.hiddenSeries[`${result.id}:${series}`]),
              }));
              const plottedPoints =
                result.kind === "scatter"
                  ? windowData.filter(
                      (point) =>
                        visibleSeries.includes(point.series) &&
                        isPointInXRange(point, selectedRange),
                    )
                  : windowData.flatMap((row) => {
                      const seriesNames = row.seriesName
                        ? [row.seriesName]
                        : visibleSeries;
                      return seriesNames.flatMap((series) =>
                        visibleSeries.includes(series) &&
                        Number.isFinite(row[series])
                          ? [{ x: row.x, y: row[series] }]
                          : [],
                      );
                    });
              const xDomain = selectedRange
                ? selectedRange.startX === selectedRange.endX
                  ? calculatePaddedDomain([selectedRange.startX])
                  : [selectedRange.startX, selectedRange.endX]
                : calculatePaddedDomain(plottedPoints.map((point) => point.x));
              const yDomain = calculatePaddedDomain(
                plottedPoints.map((point) => point.y),
              );
              const yAxisLayout = calculateYAxisLayout(yDomain, formatAxisTick);
              const yTickProps = {
                tickCount: 6,
                tickFormatter: formatAxisTick,
              };
              const chartMargin = {
                top: 16,
                right: 24,
                bottom: 72,
                left: yAxisLayout.leftMargin,
              };
              return (
                <div
                  key={result.id}
                  className="dashboard-subsection min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900">
                        {result.title}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Source: {result.source} · {result.points.length} actual
                        records · {result.xAxisLabel} vs {result.yAxisLabel}
                      </p>
                      {viewportRange && (
                        <p className="mt-1 text-xs text-slate-500">
                          Visible X: {formatAxisTick(viewportRange.startX)} to{" "}
                          {formatAxisTick(viewportRange.endX)} ·{" "}
                          {result.xAxisLabel}
                        </p>
                      )}
                      {result.kind === "trajectory" && (
                        <p className="mt-1 text-xs text-amber-700">
                          Zoom and brush are unavailable for geographic
                          trajectories to preserve chronological paths.
                        </p>
                      )}
                      {!!result.tracks?.length && (
                        <p className="mt-1 text-xs text-slate-500">
                          Tracks: {result.tracks.join(", ")}
                        </p>
                      )}
                      {result.statistics && (
                        <p className="mt-1 text-xs text-slate-600">
                          Total GPS records: {result.statistics.recordCount} ·
                          Trajectory:{" "}
                          {result.statistics.trajectoryDistanceMeters === null
                            ? "unavailable (missing position or altitude)"
                            : `${(result.statistics.trajectoryDistanceMeters / 1000).toFixed(3)} km`}{" "}
                          · altitude{" "}
                          {result.statistics.minimumAltitude === null
                            ? "unavailable"
                            : `${result.statistics.minimumAltitude}–${result.statistics.maximumAltitude} m`}
                          <br />
                          Start: {result.statistics.startPosition.timestamp} ·
                          End: {result.statistics.endPosition.timestamp}
                        </p>
                      )}
                    </div>
                    <div
                      data-plot-export-exclude="true"
                      className="ml-auto flex max-w-full flex-col items-end gap-2">
                      <div className="flex w-full flex-nowrap justify-end gap-2">
                        <button
                          type="button"
                          disabled={result.kind === "trajectory"}
                          onClick={() =>
                            setPlot((current) => {
                              const brushWindows = { ...current.brushWindows };
                              delete brushWindows[result.id];
                              return {
                                ...current,
                                brushWindows,
                                exportStatus: "",
                              };
                            })
                          }
                          className={`${buttonClass} h-9 border border-slate-200 bg-white text-slate-700`}>
                          <RotateCcw className="h-4 w-4" />
                          Reset Zoom
                        </button>
                        <button
                          type="button"
                          disabled={result.kind === "trajectory"}
                          aria-label={`Zoom in ${result.title}`}
                          title="Zoom in"
                          onClick={() => zoomPlot(result.id, chartData, 0.8)}
                          className={`${buttonClass} h-9 w-9 px-0 border border-slate-200 bg-white text-slate-700`}>
                          <ZoomIn className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={result.kind === "trajectory"}
                          aria-label={`Zoom out ${result.title}`}
                          title="Zoom out"
                          onClick={() => zoomPlot(result.id, chartData, 1.25)}
                          className={`${buttonClass} h-9 w-9 px-0 border border-slate-200 bg-white text-slate-700`}>
                          <ZoomOut className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="flex w-full flex-nowrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => savePlotData("csv", result.id)}
                          className={`${buttonClass} h-9 border border-slate-200 bg-white text-slate-700`}>
                          <Download className="h-4 w-4" />
                          Export CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => savePlotData("json", result.id)}
                          className={`${buttonClass} h-9 border border-slate-200 bg-white text-slate-700`}>
                          <FileDown className="h-4 w-4" />
                          Export JSON
                        </button>
                        <button
                          type="button"
                          onClick={() => savePlotPng(result.id)}
                          className={`${buttonClass} h-9 border border-slate-200 bg-white text-slate-700`}>
                          <FileDown className="h-4 w-4" />
                          Save PNG
                        </button>
                      </div>
                    </div>
                  </div>
                  <div
                    id={`analysis-plot-${result.id}`}
                    className="relative h-[440px] touch-pan-y rounded-lg bg-white p-2"
                    onMouseLeave={() => setHoveredPoint(null)}
                    onPointerDown={(event) =>
                      result.kind !== "trajectory" &&
                      beginChartPan(event, result.id, chartData)
                    }
                    onPointerMove={moveChartPan}
                    onPointerUp={endChartPan}
                    onPointerCancel={endChartPan}>
                    <ResponsiveContainer width="100%" height="100%">
                      {result.kind === "scatter" ? (
                        <ScatterChart data={result.points} margin={chartMargin}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="#e2e8f0"
                          />
                          <XAxis
                            type="number"
                            dataKey="x"
                            height={56}
                            domain={xDomain}
                            tickCount={6}
                            minTickGap={24}
                            tickMargin={6}
                            tickFormatter={formatAxisTick}
                            name={result.xAxisLabel}
                            tick={{ fontSize: 10 }}
                            label={{
                              value: result.xAxisLabel,
                              position: "insideBottom",
                              offset: 16,
                              fill: "#475569",
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          />
                          <YAxis
                            type="number"
                            dataKey="y"
                            width={yAxisLayout.width}
                            domain={yDomain}
                            {...yTickProps}
                            minTickGap={24}
                            tickMargin={yAxisLayout.tickMargin}
                            name={result.yAxisLabel}
                            tick={{ fontSize: 10 }}
                            label={{
                              value: result.yAxisLabel,
                              angle: -90,
                              position: "left",
                              offset: yAxisLayout.labelOffset,
                              fill: "#475569",
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          />
                          {result.kind !== "trajectory" && (
                            <Brush
                              dataKey="x"
                              height={24}
                              travellerWidth={10}
                              fill="#eff6ff"
                              stroke="#2563eb"
                              startIndex={selectedRange?.startIndex ?? 0}
                              endIndex={
                                selectedRange?.endIndex ?? chartData.length - 1
                              }
                              onChange={(range) =>
                                updateBrushWindow(result.id, range, chartData)
                              }
                            />
                          )}
                          <Legend
                            verticalAlign="bottom"
                            height={32}
                            payload={legendPayload}
                            onClick={(entry) =>
                              togglePlotSeries(
                                result.id,
                                entry.value || entry.dataKey,
                              )
                            }
                          />
                          {result.series.map((series) => (
                            <Scatter
                              key={series}
                              data={result.points.filter(
                                (point) =>
                                  point.series === series &&
                                  isPointInXRange(point, selectedRange),
                              )}
                              dataKey="y"
                              name={series}
                              fill={plotSeriesColor(series)}
                              hide={Boolean(
                                plot.hiddenSeries[`${result.id}:${series}`],
                              )}
                              shape={(props) => (
                                <circle
                                  cx={props.cx}
                                  cy={props.cy}
                                  r={
                                    samePlotPoint(selectedPoint, props.payload)
                                      ? 4
                                      : 2
                                  }
                                  fill={plotSeriesColor(series)}
                                  onMouseEnter={(event) =>
                                    hoverPlotPoint(
                                      event,
                                      result.id,
                                      props.payload,
                                    )
                                  }
                                  onMouseLeave={() => setHoveredPoint(null)}
                                  onClick={() =>
                                    selectPlotPoint(result.id, props.payload)
                                  }
                                />
                              )}
                            />
                          ))}
                        </ScatterChart>
                      ) : (
                        <LineChart data={result.chartData} margin={chartMargin}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="#e2e8f0"
                          />
                          <XAxis
                            type="number"
                            dataKey="x"
                            height={56}
                            domain={xDomain}
                            tickCount={6}
                            minTickGap={24}
                            tickMargin={6}
                            tickFormatter={formatAxisTick}
                            name={result.xAxisLabel}
                            tick={{ fontSize: 10 }}
                            label={{
                              value: result.xAxisLabel,
                              position: "insideBottom",
                              offset: 16,
                              fill: "#475569",
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          />
                          <YAxis
                            type="number"
                            width={yAxisLayout.width}
                            domain={yDomain}
                            {...yTickProps}
                            minTickGap={24}
                            tickMargin={yAxisLayout.tickMargin}
                            tick={{ fontSize: 10 }}
                            label={{
                              value: result.yAxisLabel,
                              angle: -90,
                              position: "left",
                              offset: yAxisLayout.labelOffset,
                              fill: "#475569",
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          />
                          {result.kind !== "trajectory" && (
                            <Brush
                              dataKey="x"
                              height={24}
                              travellerWidth={10}
                              fill="#eff6ff"
                              stroke="#2563eb"
                              startIndex={selectedRange?.startIndex ?? 0}
                              endIndex={
                                selectedRange?.endIndex ?? chartData.length - 1
                              }
                              onChange={(range) =>
                                updateBrushWindow(result.id, range, chartData)
                              }
                            />
                          )}
                          <Legend
                            verticalAlign="bottom"
                            height={32}
                            payload={legendPayload}
                            onClick={(entry) =>
                              togglePlotSeries(
                                result.id,
                                entry.value || entry.dataKey,
                              )
                            }
                          />
                          {result.series.map((series) => (
                            <Line
                              key={series}
                              type="linear"
                              dataKey={series}
                              name={baseSeries(series)}
                              stroke={plotSeriesColor(baseSeries(series))}
                              strokeWidth={1.5}
                              hide={Boolean(
                                plot.hiddenSeries[
                                  `${result.id}:${baseSeries(series)}`
                                ],
                              )}
                              activeDot={false}
                              connectNulls
                              dot={(dotProps) => {
                                const point = getLinePoint(
                                  dotProps.payload,
                                  series,
                                );
                                if (
                                  !point ||
                                  !Number.isFinite(dotProps.cx) ||
                                  !Number.isFinite(dotProps.cy)
                                )
                                  return null;
                                return (
                                  <g
                                    key={`${series}-${dotProps.index}`}
                                    onClick={() =>
                                      selectPlotPoint(result.id, point)
                                    }>
                                    <circle
                                      cx={dotProps.cx}
                                      cy={dotProps.cy}
                                      r={
                                        samePlotPoint(selectedPoint, point)
                                          ? 4
                                          : 2
                                      }
                                      fill={dotProps.stroke}
                                      pointerEvents="all"
                                      onMouseEnter={(event) =>
                                        hoverPlotPoint(event, result.id, point)
                                      }
                                      onMouseLeave={() => setHoveredPoint(null)}
                                    />
                                  </g>
                                );
                              }}
                            />
                          ))}
                        </LineChart>
                      )}
                    </ResponsiveContainer>
                    {hoveredPoint?.plotId === result.id && (
                      <ChartHoverIndicators
                        coordinate={hoveredPoint.coordinate}
                        axes={hoveredPoint.axes}
                        color={plotSeriesColor(hoveredPoint.point.series)}
                      />
                    )}
                    {hoveredPoint?.plotId === result.id && (
                      <div
                        data-plot-export-exclude="true"
                        className="pointer-events-none absolute z-10"
                        style={{
                          left: hoveredPoint.coordinate.x,
                          top: hoveredPoint.coordinate.y,
                        }}>
                        <PlotTooltip
                          point={hoveredPoint.point}
                          coordinate={hoveredPoint.coordinate}
                          viewBox={hoveredPoint.viewBox}
                          xAxisLabel={result.xAxisLabel}
                          yAxisLabel={result.yAxisLabel}
                          formatValue={formatAxisTick}
                        />
                      </div>
                    )}
                  </div>
                  {selectedPoint && (
                    <div
                      data-plot-export-exclude="true"
                      ref={selectedPointPanelRef}
                      key={`${selectedPoint.plotId}-${selectedPoint.x}-${selectedPoint.y}-${selectedPoint.trackId ?? ""}-${selectedPoint.timestamp ?? ""}`}
                      className="selected-data-point-panel mt-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3"
                      style={{
                        borderColor: plotSeriesColor(selectedPoint.series),
                      }}>
                      <p
                        className="mb-2 text-xs font-semibold"
                        style={{
                          color: plotSeriesColor(selectedPoint.series),
                        }}>
                        Selected {selectedPoint.series} point · click another
                        point to update
                      </p>
                      {result.points.filter(
                        (point) =>
                          point.x === selectedPoint.x &&
                          point.y === selectedPoint.y &&
                          !plot.hiddenSeries[`${result.id}:${point.series}`],
                      ).length > 1 && (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {result.points
                            .filter(
                              (point) =>
                                point.x === selectedPoint.x &&
                                point.y === selectedPoint.y &&
                                !plot.hiddenSeries[
                                  `${result.id}:${point.series}`
                                ],
                            )
                            .map((point, index) => (
                              <button
                                key={`${point.series}-${point.sourceRecordIndex ?? index}`}
                                type="button"
                                onClick={() =>
                                  selectPlotPoint(result.id, point)
                                }
                                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                style={{
                                  color: plotSeriesColor(point.series),
                                }}>
                                {point.series} ·{" "}
                                {point.timestamp || `record ${index + 1}`}
                              </button>
                            ))}
                        </div>
                      )}
                      <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white p-3 text-xs">
                        {Object.entries(
                          selectedPoint.rawData &&
                            typeof selectedPoint.rawData === "object" &&
                            !Array.isArray(selectedPoint.rawData)
                            ? selectedPoint.rawData
                            : typeof selectedPoint.rawData === "string"
                              ? { "Raw record": selectedPoint.rawData }
                              : selectedPoint,
                        )
                          .filter(
                            ([field, value]) =>
                              value != null &&
                              !["rawData", "details", "sourceRow"].includes(
                                field,
                              ),
                          )
                          .map(([field, value]) => (
                            <div
                              key={field}
                              className="grid grid-cols-[minmax(120px,180px)_1fr] gap-3 border-b border-slate-100 py-1 last:border-b-0">
                              <span className="font-semibold text-slate-700">
                                {field}
                              </span>
                              <span className="break-all text-slate-600">
                                {typeof value === "object"
                                  ? JSON.stringify(value)
                                  : String(value)}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
      <Panel
        title="Offset"
        eyebrow="04 / Optional correction"
        className="section-accent-violet"
        hideOuterBorder>
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            ["range", "Range", "Km"],
            ["azimuth", "Azimuth", "deg"],
            ["elevation", "Elevation", "deg"],
            ["time", "Time", "ms"],
          ].map(([key, label, unit]) => (
            <label key={key} className="text-xs text-slate-500">
              {label} ({unit})
              <input
                type="number"
                value={offset[key]}
                onChange={(e) =>
                  setOffset((current) => ({
                    ...current,
                    [key]: e.target.value,
                  }))
                }
                className={inputClass}
              />
            </label>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={offset.enabled}
              onChange={(e) =>
                setOffset((current) => ({
                  ...current,
                  enabled: e.target.checked,
                }))
              }
            />
            Apply Offset
          </label>
          <button
            type="button"
            onClick={resetOffset}
            className={`${buttonClass} border border-slate-200 bg-white text-slate-600`}>
            Reset Offset
          </button>
        </div>
      </Panel>
      {formatGuideOpen && (
        <FormatGuideModal onClose={() => setFormatGuideOpen(false)} />
      )}
      {radarFormatGuideOpen && (
        <RadarFormatGuideModal onClose={() => setRadarFormatGuideOpen(false)} />
      )}
    </div>
  );
}

export default AnalysisTools;
