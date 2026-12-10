import { useEffect, useRef, useState } from "react";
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
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  getElapsedSeconds,
  parseGpsContent,
} from "../services/gps/gpsDataParser";
import { calculateGpsParameters } from "../services/gps/gpsCalculationService";
import {
  createGpsPlotDataset,
  clearRadarPlotDataset,
  saveGpsPlotDataset,
  saveRadarPlotDataset,
} from "../services/gps/gpsPlotDatasetService";
import {
  calculatePaddedDomain,
  buildGpsRadarOverlay,
  buildGpsTrajectoryPlot,
  buildSelectedPlots,
  getBrushSelectionForXRange,
  getBrushXRange,
  findNearestPlotPoint,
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

const plotOptions = [
  ["timeVsRange", "Time Vs Range", "time", "range"],
  ["timeVsAzimuth", "Time Vs Azimuth", "time", "azimuth"],
  ["timeVsElevation", "Time Vs Elevation", "time", "elevation"],
  ["timeVsHeight", "Time Vs Height", "time", "height"],
  ["timeVsAltitude", "Time Vs GPS Altitude", "time", "altitude"],
  ["timeVsEast", "Time Vs East (ENU)", "time", "east"],
  ["timeVsNorth", "Time Vs North (ENU)", "time", "north"],
  ["timeVsUp", "Time Vs Up (ENU)", "time", "up"],
  ["timeVsSnr", "Time Vs SNR", "time", "snr"],
  ["timeVsRcs", "Time Vs RCS", "time", "rcs"],
  ["timeVsSpeed", "Time Vs Speed", "time", "speed"],
  ["timeVsHeading", "Time Vs Heading", "time", "heading"],
  ["rangeVsElevation", "Range Vs Elevation", "range", "elevation"],
  ["rangeVsAzimuth", "Range Vs Azimuth", "range", "azimuth"],
  ["rangeVsHeight", "Range Vs Height", "range", "height"],
  ["rangeVsSnr", "Range Vs SNR", "range", "snr"],
  ["rangeVsRcs", "Range Vs RCS", "range", "rcs"],
  ["pri", "PRI", "time", "pri"],
  ["timeVsPrf", "Time Vs PRF", "time", "prf"],
  ["gpsTrajectory", "Latitude vs Longitude (GPS Trajectory)"],
  ["gpsRadarGeographic", "GPS + Radar Geographic Overlay"],
  ["gpsRadarTimeRange", "GPS + Radar Range (Synchronized Time)"],
];
const specialPlotIds = new Set([
  "gpsTrajectory",
  "gpsRadarGeographic",
  "gpsRadarTimeRange",
]);
const GPS_RADAR_SYNC_TOLERANCE_SECONDS = 1;
const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100";
const buttonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";
const plotColors = [
  "#2563eb",
  "#e11d48",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#0891b2",
  "#65a30d",
  "#db2777",
];

function Panel({ title, eyebrow, children, className = "" }) {
  return (
    <section
      className={`dashboard-section rounded-2xl border border-slate-200 bg-white p-5 shadow-panel ${className}`}>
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

function getSvgPlotClick(event) {
  const path = event.currentTarget;
  const svg = path?.ownerSVGElement;
  const clipPathId = path
    ?.getAttribute("clip-path")
    ?.match(/^url\(#(.+)\)$/)?.[1];
  if (!svg || !clipPathId || !svg.getScreenCTM) return null;
  const clipPath = Array.from(svg.querySelectorAll("clipPath")).find(
    (element) => element.id === clipPathId,
  );
  const rect = clipPath?.querySelector("rect");
  const screenMatrix = svg.getScreenCTM();
  if (!rect || !screenMatrix || !svg.createSVGPoint) return null;
  const svgPoint = svg.createSVGPoint();
  svgPoint.x = event.clientX;
  svgPoint.y = event.clientY;
  const clickPoint = svgPoint.matrixTransform(screenMatrix.inverse());
  return {
    clickPoint: { x: clickPoint.x, y: clickPoint.y },
    plotBounds: {
      x: Number(rect.getAttribute("x")),
      y: Number(rect.getAttribute("y")),
      width: Number(rect.getAttribute("width")),
      height: Number(rect.getAttribute("height")),
    },
  };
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

function getLinePoint(row, series) {
  const details = row?.details?.[series];
  if (details) return details;
  return row?.source && row[series] != null
    ? { ...row, series, y: row[series] }
    : null;
}

function PlotTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const activeItems = payload.flatMap((item) => {
    if (item.value == null) return [];
    const linePoint = getLinePoint(item.payload, item.dataKey);
    if (
      linePoint &&
      (item.payload?.seriesName === item.dataKey ||
        item.payload?.seriesName == null)
    )
      return [{ item, point: linePoint }];
    if (item.payload?.series && item.payload.series === item.name)
      return [{ item, point: item.payload }];
    return [];
  });
  if (activeItems.length !== 1) return null;
  const { item: activeItem, point } = activeItems[0];
  const color =
    activeItem.color ||
    activeItem.payload?.stroke ||
    activeItem.payload?.fill ||
    "#334155";
  const unit = (field, gpsUnit) =>
    point.source === "GPS"
      ? gpsUnit
      : getRadarUnitInfo(field, point.units?.[field]).sourceLabel ||
        "unit not configured";
  const measurement = (value, field, gpsUnit) =>
    value == null ? null : `${value} ${unit(field, gpsUnit)}`;
  const additionalParameters = Object.entries(point.rawData || {}).filter(
    ([field, value]) =>
      value != null &&
      !knownRecordFieldNames.has(field.toLowerCase().replace(/[^a-z0-9]/g, "")),
  );
  return (
    <div
      className="max-h-80 max-w-xs overflow-auto rounded-lg border bg-white p-3 text-xs shadow-lg"
      style={{ borderColor: `${color}66` }}>
      <p className="flex items-center gap-2 font-semibold" style={{ color }}>
        <span
          aria-hidden="true"
          className="inline-block h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: color }}
        />
        {activeItem.name}: {activeItem.value}
      </p>
      {point.utcTimestamp && (
        <p className="mt-1 text-slate-600">
          UTC Timestamp: {point.utcTimestamp}
        </p>
      )}
      {!point.utcTimestamp && point.timestamp && (
        <p className="mt-1 text-slate-600">
          Timestamp (source): {point.timestamp}
        </p>
      )}
      {point.elapsedTime != null && (
        <p className="text-slate-600">
          Elapsed Time: {point.elapsedTime} sec
        </p>
      )}
      {point.trackId && (
        <p className="text-slate-600">Track ID: {point.trackId}</p>
      )}
      {point.recordNumber != null && (
        <p className="text-slate-600">Record Number: {point.recordNumber}</p>
      )}
      {point.latitude != null && point.longitude != null && (
        <p className="text-slate-600">
          Position: {point.latitude} {unit("latitude", "deg")},{" "}
          {point.longitude} {unit("longitude", "deg")}
        </p>
      )}
      {point.altitude != null && (
        <p className="text-slate-600">
          Altitude: {measurement(point.altitude, "altitude", "m")}
        </p>
      )}
      {point.east != null && point.north != null && point.up != null && (
        <p className="text-slate-600">
          ENU: {point.east}, {point.north}, {point.up} m
        </p>
      )}
      {point.range != null && point.rangeKm == null && (
        <p className="text-slate-600">
          Range: {measurement(point.range, "range", "m")}
        </p>
      )}
      {point.rangeKm != null && (
        <p className="text-slate-600">Range: {point.rangeKm} km</p>
      )}
      {point.azimuth != null && (
        <p className="text-slate-600">
          Azimuth: {measurement(point.azimuth, "azimuth", "deg")}
        </p>
      )}
      {point.elevation != null && (
        <p className="text-slate-600">
          Elevation: {measurement(point.elevation, "elevation", "deg")}
        </p>
      )}
      {point.height != null && (
        <p className="text-slate-600">
          Radar Height: {measurement(point.height, "height", "m")}
        </p>
      )}
      {point.snr != null && (
        <p className="text-slate-600">
          SNR: {measurement(point.snr, "snr", "unit not configured")}
        </p>
      )}
      {point.rcs != null && (
        <p className="text-slate-600">
          RCS: {measurement(point.rcs, "rcs", "unit not configured")}
        </p>
      )}
      {point.speed != null && (
        <p className="text-slate-600">
          Speed: {measurement(point.speed, "speed", "unit not configured")}
        </p>
      )}
      {point.heading != null && (
        <p className="text-slate-600">
          Heading: {measurement(point.heading, "heading", "deg")}
        </p>
      )}
      {point.pri != null && (
        <p className="text-slate-600">
          PRI: {measurement(point.pri, "pri", "unit not configured")}
        </p>
      )}
      {point.prf != null && (
        <p className="text-slate-600">
          PRF: {measurement(point.prf, "prf", "unit not configured")}
        </p>
      )}
      {additionalParameters.length > 0 && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <p className="font-semibold text-slate-700">
            Additional parameters
          </p>
          {additionalParameters.map(([field, value]) => (
            <p key={field} className="text-slate-600">
              {field}:{" "}
              {typeof value === "object" ? JSON.stringify(value) : String(value)}
            </p>
          ))}
        </div>
      )}
      {label != null && (
        <p className="mt-1 text-slate-500">X: {label}</p>
      )}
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
      name: "NMEA (.nmea, .log, .txt)",
      required: "Valid GGA fixes with UTC time, latitude, longitude, fix quality, and altitude. RMC date sentences are used when present.",
      optional: "RMC date is optional; time-only fixes are accepted. Speed, course, satellite count, and HDOP are not required.",
      units: "Coordinates use ddmm.mmmm / dddmm.mmmm with N/S/E/W; altitude unit M or F is normalized to meters; timestamps are UTC.",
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
      name: "CSV (.csv)",
      required: "A header row with Timestamp, Latitude, Longitude, and Altitude columns. Each data row needs all four values.",
      optional: "Additional columns are allowed and ignored. Column names are case-insensitive.",
      units: "Latitude/longitude are decimal degrees; altitude is meters; timestamp is ISO date-time or HH:mm:ss UTC.",
      example:
        "Timestamp,Latitude,Longitude,Altitude\n2026-12-08T12:00:00Z,26.7606,83.3732,80\n2026-12-08T12:00:01Z,26.7610,83.3740,82",
    },
    {
      name: "JSON (.json)",
      required: 'A top-level "records" array. Each record requires timestamp, latitude, longitude, and altitude.',
      optional: "Additional record properties are allowed and ignored.",
      units: "Latitude/longitude are decimal-degree numbers; altitude is meters; timestamps should be ISO 8601 UTC or HH:mm:ss.",
      example:
        '{\n  "records": [\n    {"timestamp":"2026-12-08T12:00:00Z","latitude":26.7606,"longitude":83.3732,"altitude":80},\n    {"timestamp":"2026-12-08T12:00:01Z","latitude":26.7610,"longitude":83.3740,"altitude":82}\n  ]\n}',
    },
    {
      name: "GPX (.gpx)",
      required: "A well-formed GPX document containing trkpt, rtept, or wpt elements; each point requires lat, lon, ele, and time.",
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
            timestamp, coordinate, or altitude are excluded and counted as invalid.
            Time-only logs are interpreted in UTC; records crossing midnight are
            unwrapped chronologically.
          </p>
        </div>
      </section>
    </div>
  );
}

function AnalysisTools() {
  const [gps, setGps] = useState({
    file: null,
    format: "",
    records: [],
    processed: [],
    reference: {
      sensorReference: "LRDE",
      latitude: "26.7606",
      longitude: "83.3732",
      altitude: "80",
    },
    start: "",
    end: "",
    totalCount: 0,
    invalidCount: 0,
    status: "Ready",
    error: "",
  });
  const [radar, setRadar] = useState({
    file: null,
    tracks: [],
    selected: [],
    rangeUnit: null,
    units: {},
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
    synchronization: null,
    warning: "",
    error: "",
  });
  const [activePlotMode, setActivePlotMode] = useState(null);
  const panGestureRef = useRef(null);
  const [offset, setOffset] = useState({
    range: 0,
    azimuth: 0,
    elevation: 0,
    time: 0,
    enabled: false,
  });
  const [radarSearch, setRadarSearch] = useState("");
  const [formatGuideOpen, setFormatGuideOpen] = useState(false);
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
      );
    } catch (error) {
      setRadar((current) => ({
        ...current,
        error: `Radar data could not be shared with Plot Generation: ${error.message}`,
      }));
    }
  }, [radar.tracks, radar.selected, radar.rangeUnit, radar.units]);
  const readGps = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      const parsed = parseGpsContent(file.name, content);
      setGps((current) => ({
        ...current,
        file,
        format: parsed.format,
        records: parsed.records,
        processed: [],
        totalCount: parsed.totalCount,
        invalidCount: parsed.invalidCount,
        start: "",
        end: "",
        status: `Parsed ${parsed.records.length} valid records`,
        error: parsed.records.length
          ? ""
          : `No valid GPS records found (${parsed.invalidCount} invalid).`,
      }));
      setGpsPage(0);
    } catch (error) {
      setGps((current) => ({
        ...current,
        file,
        format: "",
        records: [],
        processed: [],
        totalCount: 0,
        invalidCount: 0,
        status: "Parse failed",
        error: error.message || "The selected GPS file could not be read.",
      }));
    }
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

    const datasetStart = Date.parse(gps.records[0].timestamp);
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
        return calculateGpsParameters(
          { ...record, recordNumber: index + 1, elapsedSeconds },
          sensorReference,
        );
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
      saveGpsPlotDataset(createGpsPlotDataset(processed));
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
      const file = new File([content], "sample_gps.nmea", { type: "text/plain" });
      const parsed = parseGpsContent(file.name, content);
      setGps((current) => ({
        ...current,
        file,
        format: parsed.format,
        records: parsed.records,
        processed: [],
        totalCount: parsed.totalCount,
        invalidCount: parsed.invalidCount,
        start: "",
        end: "",
        status: `DEMO MODE: parsed ${parsed.records.length} valid records`,
        error: parsed.records.length ? "" : "GPS demo file contains no valid records.",
      }));
      setGpsPage(0);
    } catch (error) {
      setGps((current) => ({
        ...current,
        status: "Demo load failed",
        error: error.message || "GPS demo file could not be loaded.",
      }));
    }
  };
  const clearGps = () =>
    setGps((current) => ({
      ...current,
      file: null,
      format: "",
      records: [],
      processed: [],
      totalCount: 0,
      invalidCount: 0,
      start: "",
      end: "",
      status: "Ready",
      error: "",
    }));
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
      setRadar({
        file,
        tracks: parsed.tracks,
        selected: [],
        rangeUnit: parsed.rangeUnit,
        units: parsed.units,
        status: `Loaded ${parsed.tracks.length} tracks`,
        error: parsed.tracks.length
          ? ""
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
    setActivePlotMode(null);
    setPlot((current) => ({
      ...current,
      results: [],
      hiddenSeries: {},
      brushWindows: {},
      selectedPoint: null,
      synchronization: null,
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
      let synchronization = null;
      let synchronizationPlots = [];
      let warnings = [];
      if (mode === "GPS_RADAR_COMBINED") {
        const selectedSpecialPlots = new Set(
          selectedOptions
            .map(([id]) => id)
            .filter((id) => id === "gpsRadarGeographic" || id === "gpsRadarTimeRange"),
        );
        synchronization = buildGpsRadarOverlay(
          dataset.gpsRecords,
          dataset.radarTracks,
          gps.reference,
          radar.rangeUnit,
          GPS_RADAR_SYNC_TOLERANCE_SECONDS,
          offset,
          radar.units,
          {
            includeGeographic: selectedSpecialPlots.has("gpsRadarGeographic"),
            includeRange: selectedSpecialPlots.has("gpsRadarTimeRange"),
          },
        );
        dataset.gpsRecords = synchronization.synchronizedGpsRecords;
        dataset.radarTracks = synchronization.synchronizedRadarTracks;
        synchronizationPlots = synchronization.plots;
        warnings.push(...synchronization.warnings);
      }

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
      );
      warnings.push(...generated.unavailable);
      let results = [...generated.plots, ...synchronizationPlots];
      if (mode === "GPS_ONLY" && plot.selected.includes("gpsTrajectory")) {
        results.unshift(buildGpsTrajectoryPlot(dataset.gpsRecords));
      }
      if (!results.length && !warnings.length)
        warnings.push("No selected graphs contain sufficient valid data.");
      results = results.map((result) => ({ ...result, mode }));
      setPlot((current) => ({
        ...current,
        results,
        hiddenSeries: {},
        brushWindows: {},
        selectedPoint: null,
        synchronization: synchronization?.synchronization || null,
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
        warning: "",
        synchronization: null,
        error: error.message,
      }));
      setActivePlotMode(null);
    }
  };
  const plotRadar = () => runPlotMode("RADAR_ONLY");
  const plotGps = () => runPlotMode("GPS_ONLY");
  const plotCombined = () => runPlotMode("GPS_RADAR_COMBINED");
  const savePlotData = (format) => {
    if (!plot.results.length) return;
    if (format === "json") {
      downloadText(
        JSON.stringify(
          {
            metadata: {
              coordinateSystem: "WGS84",
              source: "EXTRACTED_GPS_AND_RADAR_DATA",
              plotMode: plot.results[0]?.mode || null,
              synchronization: plot.synchronization,
            },
            plots: plot.results.map((result) => ({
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
              records: result.points,
              statistics: result.statistics || undefined,
            })),
          },
          null,
          2,
        ),
        "analysis_plot_data.json",
        "application/json",
      );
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
    const rows = plot.results.flatMap((result) =>
      result.points.map((point) => [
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
      ]),
    );
    downloadText(
      [
        columns.map(csvCell).join(","),
        ...rows.map((row) => row.map(csvCell).join(",")),
      ].join("\r\n"),
      "analysis_plot_data.csv",
      "text/csv",
    );
  };
  const savePlotPng = async (plotId) => {
    const chartContainer = document.getElementById(`analysis-plot-${plotId}`);
    const chart = chartContainer?.querySelector("svg");
    if (!chart)
      return setPlot((current) => ({
        ...current,
        error: "The selected chart is not ready to export.",
      }));
    try {
      const bounds = chart.getBoundingClientRect();
      const width = Math.round(bounds.width);
      const height = Math.round(bounds.height);
      if (!width || !height) throw new Error("The chart has no drawable size.");
      const svgNamespace = "http://www.w3.org/2000/svg";
      const exportSvg = document.createElementNS(svgNamespace, "svg");
      exportSvg.setAttribute("xmlns", svgNamespace);
      exportSvg.setAttribute("width", String(width));
      exportSvg.setAttribute("height", String(height + 58));
      exportSvg.setAttribute("viewBox", `0 0 ${width} ${height + 58}`);

      const background = document.createElementNS(svgNamespace, "rect");
      background.setAttribute("width", "100%");
      background.setAttribute("height", "100%");
      background.setAttribute("fill", "#ffffff");
      exportSvg.appendChild(background);

      const heading = document.createElementNS(svgNamespace, "text");
      heading.setAttribute("x", String(width / 2));
      heading.setAttribute("y", "22");
      heading.setAttribute("text-anchor", "middle");
      heading.setAttribute("font-family", "Arial, sans-serif");
      heading.setAttribute("font-size", "16");
      heading.setAttribute("font-weight", "700");
      heading.setAttribute("fill", "#0f172a");
      heading.textContent =
        chartContainer.parentElement?.querySelector("h3")?.textContent?.trim() ||
        plotId;
      exportSvg.appendChild(heading);

      const description = document.createElementNS(svgNamespace, "text");
      description.setAttribute("x", String(width / 2));
      description.setAttribute("y", "42");
      description.setAttribute("text-anchor", "middle");
      description.setAttribute("font-family", "Arial, sans-serif");
      description.setAttribute("font-size", "10");
      description.setAttribute("fill", "#475569");
      description.textContent =
        chartContainer.parentElement?.querySelector("h3")
          ?.nextElementSibling?.textContent?.trim() || "";
      exportSvg.appendChild(description);

      const clone = chart.cloneNode(true);
      clone.setAttribute("x", "0");
      clone.setAttribute("y", "58");
      clone.setAttribute("width", String(width));
      clone.setAttribute("height", String(height));
      exportSvg.appendChild(clone);
      const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        new XMLSerializer().serializeToString(exportSvg),
      )}`;
      const image = new Image();
      image.src = svgUrl;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = width * 2;
      canvas.height = (height + 58) * 2;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the chart image.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.scale(2, 2);
      context.drawImage(image, 0, 0, width, height + 58);
      const png = await new Promise((resolve, reject) =>
        canvas.toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(new Error("Could not encode the chart as PNG.")),
          "image/png",
        ),
      );
      const url = URL.createObjectURL(png);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${plotId}.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setPlot((current) => ({
        ...current,
        error: `Could not save the chart as PNG: ${error.message}`,
      }));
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
    if (!point) return;
    setPlot((current) => ({
      ...current,
      selectedPoint: { plotId, point },
    }));
  };
  const selectNearestLinePoint = (
    event,
    result,
    series,
    selectedRange,
    xDomain,
    yDomain,
  ) => {
    const click = getSvgPlotClick(event);
    if (!click) return;
    const points = result.chartData
      .filter(
        (row) =>
          (row.seriesName == null || row.seriesName === series) &&
          row[series] != null &&
          isPointInXRange(row, selectedRange),
      )
      .map((row) => ({
        x: row.x,
        y: row[series],
        point: getLinePoint(row, series),
      }));
    const nearestPoint = findNearestPlotPoint(
      points,
      click.clickPoint,
      click.plotBounds,
      xDomain,
      yDomain,
    );
    selectPlotPoint(result.id, nearestPoint?.point);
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
  const zoomChartAtPointer = (event, plotId, data, chartDomain) => {
    const chart = event.currentTarget.querySelector("svg.recharts-surface");
    if (
      !chart ||
      event.target.closest?.("svg.recharts-surface") !== chart ||
      event.target.closest?.(".recharts-brush")
    )
      return;
    const plotBounds = chart
      .querySelector(".recharts-cartesian-grid")
      ?.getBoundingClientRect();
    if (
      !plotBounds ||
      event.clientX < plotBounds.left ||
      event.clientX > plotBounds.right ||
      !chartDomain
    )
      return;
    event.preventDefault();
    const fraction = Math.max(
      0,
      Math.min(1, (event.clientX - plotBounds.left) / plotBounds.width),
    );
    const anchorX =
      chartDomain[0] + fraction * (chartDomain[1] - chartDomain[0]);
    zoomPlot(plotId, data, event.deltaY < 0 ? 0.8 : 1.25, anchorX);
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
        if (!result.canceled)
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
    ? Date.parse(gps.records[0].timestamp)
    : null;
  const gpsDuration =
    gps.records.length > 1
      ? getElapsedSeconds(gps.records[gps.records.length - 1], gpsDatasetStart)
      : 0;
  const gpsTableRecords = gps.processed;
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
          className="section-accent-blue">
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <label className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-600">
              <Upload className="h-4 w-4 shrink-0" />
              <span className="truncate">{gps.file?.name || "Choose NMEA, IGC, CSV, JSON, or GPX file"}</span>
              <input
                type="file"
                accept=".nmea,.nme,.log,.txt,.igc,.csv,.json,.gpx"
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
                      gps.records.length ? gpsDuration.toFixed(3) : "Dataset end"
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
                    {gps.records.length ? `0–${gpsDuration.toFixed(3)} sec` : "Unavailable"}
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
                <span>Total records: <b>{gps.totalCount}</b></span>
                <span>Valid records: <b>{gps.records.length}</b></span>
                <span>Invalid / duplicate records: <b>{gps.invalidCount}</b></span>
                <span>Extracted records: <b>{gps.processed.length}</b></span>
                {gps.processed.length > 0 && (
                  <span className="sm:col-span-2">
                    Selected interval:{" "}
                    <b>
                      {gps.start === "" ? "0" : gps.start}–{gps.end === "" ? gpsDuration.toFixed(3) : gps.end} sec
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
          <div className="mt-4 overflow-hidden rounded-lg border border-slate-200">
            {gps.processed.length ? (
              <>
                <div className="max-h-80 overflow-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-[10px] uppercase tracking-wide text-slate-500">
                      <tr>
                        {["Record", "Timestamp", "Time (sec)", "Latitude", "Longitude", "Altitude (m)", "Range (km)", "Azimuth (deg)", "Elevation (deg)"].map((heading) => (
                          <th key={heading} className="px-3 py-2 font-semibold">{heading}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleGpsRecords.map((record, index) => (
                        <tr key={`${record.timestamp}-${index}`} className="text-slate-700">
                          <td className="px-3 py-2">{record.recordNumber}</td>
                          <td className="px-3 py-2">{record.timestamp}</td>
                          <td className="px-3 py-2">{record.elapsedSeconds.toFixed(3)}</td>
                          <td className="px-3 py-2">{record.latitude}</td>
                          <td className="px-3 py-2">{record.longitude}</td>
                          <td className="px-3 py-2">{record.altitude}</td>
                          <td className="px-3 py-2">{record.rangeKm.toFixed(3)}</td>
                          <td className="px-3 py-2">{record.azimuth.toFixed(3)}</td>
                          <td className="px-3 py-2">{record.elevation.toFixed(3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {gpsPageCount > 1 && (
                  <div className="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-xs text-slate-600">
                    <span>
                      Showing {gpsPage * gpsPageSize + 1}–{Math.min((gpsPage + 1) * gpsPageSize, gpsTableRecords.length)} of {gpsTableRecords.length}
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
          className="section-accent-orange">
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
              onClick={() => {
                setRadar({
                  file: null,
                  tracks: [],
                  selected: [],
                  rangeUnit: null,
                  units: {},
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
        className="section-accent-cyan">
        <div className="text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={
                plot.selected.length === plotOptions.length
              }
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
            onClick={() => {
              setActivePlotMode(null);
              setPlot((current) => ({
                ...current,
                results: [],
                hiddenSeries: {},
                brushWindows: {},
                selectedPoint: null,
                synchronization: null,
                warning: "",
                error: "",
              }));
            }}
            className={`${buttonClass} border border-slate-200 bg-white text-slate-600`}>
            <RotateCcw className="h-4 w-4" />
            Clear Plot
          </button>
        </div>
        {plot.error && (
          <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {plot.error}
          </p>
        )}
        {plot.synchronization && (
          <p
            role="status"
            className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
            Synchronized interval: {plot.synchronization.commonStart} to{" "}
            {plot.synchronization.commonEnd}. GPS records matched within{" "}
            {plot.synchronization.toleranceSeconds} sec:{" "}
            {plot.synchronization.matchedGpsRecords}/
            {plot.synchronization.gpsRecordsInWindow}; Radar records in range:{" "}
            {plot.synchronization.radarRecordsInWindow}.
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
            <button
              type="button"
              onClick={() =>
                setPlot((current) => ({ ...current, brushWindows: {} }))
              }
              className={`${buttonClass} border border-slate-200 bg-white text-slate-700`}>
              Reset Zoom
            </button>
            <button
              type="button"
              onClick={() => savePlotData("csv")}
              className={`${buttonClass} border border-slate-200 bg-white text-slate-700`}>
              <Download className="h-4 w-4" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => savePlotData("json")}
              className={`${buttonClass} border border-slate-200 bg-white text-slate-700`}>
              <FileDown className="h-4 w-4" />
              Export JSON
            </button>
            <p className="self-center text-xs text-slate-500">
              Drag brush handles to set the range, drag its selection to pan,
              use the mouse wheel to zoom, or Shift-drag the chart to pan.
              Click legend entries to toggle tracks.
            </p>
          </div>
        )}
        {plot.results.length > 0 && (
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            {plot.results.map((result) => {
              const chartData =
                result.kind === "scatter" ? result.points : result.chartData;
              const selectedRange = plot.brushWindows[result.id];
              const selectedPoint =
                plot.selectedPoint?.plotId === result.id
                  ? plot.selectedPoint.point
                  : null;
              const fullRange = getBrushXRange(chartData, {
                startIndex: 0,
                endIndex: chartData.length - 1,
              });
              const viewportRange = selectedRange || fullRange;
              const windowData = chartData.filter((point) =>
                isPointInXRange(point, selectedRange),
              );
              const visibleSeries = result.series.filter(
                (series) => !plot.hiddenSeries[`${result.id}:${series}`],
              );
              const plottedPoints =
                result.kind === "scatter"
                  ? windowData.filter((point) =>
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
              const yAxisLayout = calculateYAxisLayout(
                yDomain,
                formatAxisTick,
              );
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
                        {formatAxisTick(viewportRange.endX)} · {result.xAxisLabel}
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
                        {(result.statistics.trajectoryDistanceMeters / 1000).toFixed(3)}{" "}
                        km · altitude{" "}
                        {result.statistics.minimumAltitude === null
                          ? "unavailable"
                          : `${result.statistics.minimumAltitude}–${result.statistics.maximumAltitude} m`}
                        <br />
                        Start: {result.statistics.startPosition.timestamp} · End:{" "}
                        {result.statistics.endPosition.timestamp}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Zoom in ${result.title}`}
                      title="Zoom in"
                      onClick={() => zoomPlot(result.id, chartData, 0.8)}
                      className={`${buttonClass} border border-slate-200 bg-white text-slate-700`}>
                      <ZoomIn className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Zoom out ${result.title}`}
                      title="Zoom out"
                      onClick={() => zoomPlot(result.id, chartData, 1.25)}
                      className={`${buttonClass} border border-slate-200 bg-white text-slate-700`}>
                      <ZoomOut className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => savePlotPng(result.id)}
                      className={`${buttonClass} border border-slate-200 bg-white text-slate-700`}>
                      <FileDown className="h-4 w-4" />
                      Save PNG
                    </button>
                  </div>
                </div>
                <div
                  id={`analysis-plot-${result.id}`}
                  className="h-[440px] touch-pan-y rounded-lg bg-white p-2"
                  onPointerDown={(event) =>
                    beginChartPan(event, result.id, chartData)
                  }
                  onPointerMove={moveChartPan}
                  onPointerUp={endChartPan}
                  onPointerCancel={endChartPan}
                  onWheel={(event) =>
                    zoomChartAtPointer(event, result.id, chartData, xDomain)
                  }>
                  <ResponsiveContainer width="100%" height="100%">
                    {result.kind === "scatter" ? (
                      <ScatterChart data={result.points} margin={chartMargin}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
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
                          tickCount={6}
                          minTickGap={24}
                          tickMargin={yAxisLayout.tickMargin}
                          tickFormatter={formatAxisTick}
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
                        <Tooltip shared={false} content={<PlotTooltip />} />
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
                        <Legend
                          verticalAlign="bottom"
                          height={32}
                          onClick={(entry) =>
                            togglePlotSeries(
                              result.id,
                              entry.value || entry.dataKey,
                            )
                          }
                        />
                        {result.series.map((series, index) =>
                          plot.hiddenSeries[`${result.id}:${series}`] ? null : (
                            <Scatter
                              key={series}
                              data={result.points.filter(
                                (point) =>
                                  point.series === series &&
                                  isPointInXRange(point, selectedRange),
                              )}
                              dataKey="y"
                              name={series}
                              fill={plotColors[index % plotColors.length]}
                              onClick={(entry) =>
                                selectPlotPoint(result.id, entry?.payload)
                              }
                            />
                          ),
                        )}
                      </ScatterChart>
                    ) : (
                      <LineChart
                        data={result.chartData}
                        margin={chartMargin}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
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
                          tickCount={6}
                          minTickGap={24}
                          tickMargin={yAxisLayout.tickMargin}
                          tickFormatter={formatAxisTick}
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
                        <Tooltip shared={false} content={<PlotTooltip />} />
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
                        <Legend
                          verticalAlign="bottom"
                          height={32}
                          onClick={(entry) =>
                            togglePlotSeries(
                              result.id,
                              entry.value || entry.dataKey,
                            )
                          }
                        />
                        {result.series.map((series, index) =>
                          plot.hiddenSeries[`${result.id}:${series}`] ? null : (
                            <Line
                              key={series}
                              type="linear"
                              dataKey={series}
                              name={series}
                              stroke={plotColors[index % plotColors.length]}
                              activeDot={{ r: 4 }}
                              connectNulls
                              onClick={(event) =>
                                selectNearestLinePoint(
                                  event,
                                  result,
                                  series,
                                  selectedRange,
                                  xDomain,
                                  yDomain,
                                )
                              }
                              dot={(dotProps) => (
                                <g
                                  onClick={() =>
                                    selectPlotPoint(
                                      result.id,
                                      getLinePoint(dotProps.payload, series),
                                    )
                                  }>
                                  <circle
                                    cx={dotProps.cx}
                                    cy={dotProps.cy}
                                    r={7}
                                    fill="transparent"
                                    stroke="transparent"
                                    strokeWidth={4}
                                    pointerEvents="all"
                                  />
                                  {result.kind === "trajectory" && (
                                    <circle
                                      cx={dotProps.cx}
                                      cy={dotProps.cy}
                                      r={2}
                                      fill={dotProps.stroke}
                                      pointerEvents="none"
                                    />
                                  )}
                                </g>
                              )}
                            />
                          ),
                        )}
                      </LineChart>
                    )}
                  </ResponsiveContainer>
                </div>
                {selectedPoint && (
                  <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
                    <p className="mb-2 text-xs font-semibold text-slate-700">
                      Selected data point · click another point to update
                    </p>
                    <PlotTooltip
                      active
                      payload={[
                        {
                          value: selectedPoint.y,
                          name: selectedPoint.series,
                          payload: selectedPoint,
                          color:
                            plotColors[
                              Math.max(
                                0,
                                result.series.indexOf(selectedPoint.series),
                              ) % plotColors.length
                            ],
                        },
                      ]}
                      label={formatAxisTick(selectedPoint.x)}
                    />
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
        className="section-accent-violet">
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
    </div>
  );
}

export default AnalysisTools;
