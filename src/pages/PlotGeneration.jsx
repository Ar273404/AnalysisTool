import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  FileDown,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Brush,
  AreaChart,
  Area,
  ScatterChart,
  Scatter,
} from "recharts";
import {
  readGpsPlotDataset,
  readRadarPlotDataset,
} from "../services/gps/gpsPlotDatasetService";
import {
  convertRadarValue,
  getRadarAxisLabel,
  getRadarUnitInfo,
  getRadarUnitWarning,
} from "../services/radarUnitRegistry";
import { calculateYAxisLayout } from "../services/chartAxisLayout";

const plotTypes = ["Scatter", "Line", "Bar", "Area"];
const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-400";

function GraphTooltip({
  active,
  payload,
  coordinate,
  viewBox,
  xLabel,
  yLabel,
  formatX,
  formatY,
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0];
  const point = item.payload || {};
  const chartWidth = viewBox?.width ?? 0;
  const placeLeft =
    coordinate?.x != null && chartWidth
      ? coordinate.x > chartWidth / 2
      : false;
  const verticalOffset =
    coordinate?.y != null && coordinate.y < 48
      ? "translateY(0)"
      : "translateY(-50%)";

  return (
    <div
      className="graph-tooltip rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700"
      style={{
        width: "max-content",
        maxWidth: 260,
        borderColor: `${item.color || "#334155"}55`,
        boxShadow: "0 10px 28px rgba(15,23,42,.16)",
        marginLeft: placeLeft ? -14 : 14,
        transform: `${placeLeft ? "translateX(-100%)" : "translateX(0)"} ${verticalOffset}`,
      }}>
      <p className="flex items-center gap-2 font-semibold text-slate-900">
        <span
          className="inline-block h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: item.color || "#334155" }}
        />
        {item.name || yLabel}
      </p>
      {point.trackId && (
        <p className="mt-1.5 text-slate-600">Track ID: {point.trackId}</p>
      )}
      {point.timestamp && (
        <p className="mt-0.5 text-slate-600">Timestamp: {point.timestamp}</p>
      )}
      <p className="mt-1 text-slate-600">
        {xLabel}: {formatX(point.rawX ?? point.x)}
      </p>
      <p className="text-slate-600">
        {yLabel}: {formatY(point.rawY ?? point.y)}
      </p>
    </div>
  );
}

function parsePlotFile(content, fileName) {
  if (fileName.toLowerCase().endsWith(".json")) {
    const parsed = JSON.parse(content);
    const rows = Array.isArray(parsed)
      ? parsed
      : parsed && (Array.isArray(parsed.records) || Array.isArray(parsed.data))
        ? parsed.records || parsed.data
        : null;
    if (!rows || !rows.length || rows.some(isInvalidRow))
      throw new Error("JSON must contain a non-empty array of data objects.");
    return rows;
  }

  const lines = content
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (lines.length < 2) throw new Error("CSV must include a header and data rows.");
  const delimiter = detectDelimiter(lines[0]);
  const headers = parseDelimitedLine(lines[0], delimiter).map(
    (header, index) => header.trim() || `Column ${index + 1}`,
  );
  if (new Set(headers).size !== headers.length)
    throw new Error("CSV column names must be unique.");
  const rows = lines.slice(1).map((line, rowIndex) => {
    const values = parseDelimitedLine(line, delimiter);
    if (values.length !== headers.length)
      throw new Error(`CSV row ${rowIndex + 2} has a different number of values than the header.`);
    return Object.fromEntries(
      headers.map((header, index) => [header, values[index]?.trim() ?? ""]),
    );
  });
  if (rows.some(isInvalidRow))
    throw new Error("CSV contains a row that could not be read.");
  return rows;
}

function isInvalidRow(row) {
  return !row || typeof row !== "object" || Array.isArray(row);
}

function detectDelimiter(line) {
  const delimiters = [",", "\t", ";"];
  return delimiters.reduce((best, delimiter) =>
    countDelimiter(line, delimiter) > countDelimiter(line, best) ? delimiter : best,
  ",");
}

function countDelimiter(line, delimiter) {
  return parseDelimitedLine(line, delimiter).length;
}

function parseDelimitedLine(line, delimiter) {
  const values = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && line[index + 1] === '"' && quoted) {
      value += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === delimiter && !quoted) {
      values.push(value);
      value = "";
    } else {
      value += character;
    }
  }
  if (quoted) throw new Error("CSV contains an unterminated quoted value.");
  values.push(value);
  return values;
}

function normalizeRows(rows) {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (!columns.length) throw new Error("No columns were found in the selected data.");
  return {
    columns,
    rows: rows.map((row) =>
      Object.fromEntries(
        columns.map((column) => {
          const value = row[column];
          return [
            column,
            value == null || typeof value === "object"
              ? value == null
                ? ""
                : JSON.stringify(value)
              : value,
          ];
        }),
      ),
    ),
  };
}

function gpsDatasetRows(dataset) {
  if (!Array.isArray(dataset.records) || !dataset.records.length)
    throw new Error("No extracted GPS records are available to plot.");
  return normalizeRows(
    dataset.records.map((record) => ({
      Record: record.recordNumber,
      Timestamp: record.timestamp,
      "Time (sec)": record.elapsedTime,
      Latitude: record.latitude,
      Longitude: record.longitude,
      "Altitude (m)": record.altitude,
      "East (m)": record.east,
      "North (m)": record.north,
      "Up (m)": record.up,
      "Range (m)": record.range,
      "Range (km)": record.rangeKm,
      "Azimuth (deg)": record.azimuth,
      "Elevation (deg)": record.elevation,
    })),
  );
}

function radarDatasetRows(dataset) {
  if (!Array.isArray(dataset.tracks) || !dataset.tracks.length)
    throw new Error("No extracted Radar tracks are available to plot.");
  const selectedIds = new Set(
    Array.isArray(dataset.selectedTrackIds) ? dataset.selectedTrackIds : [],
  );
  if (!selectedIds.size)
    throw new Error("Select at least one Radar track in Analysis Tools first.");
  const tracks = dataset.tracks.filter((track) => selectedIds.has(track.trackId));
  const records = tracks.flatMap((track) =>
    track.records.map((record) => ({ ...record, trackId: track.trackId })),
  );
  if (!records.length)
    throw new Error("The selected Radar tracks contain no records.");
  const units = {
    ...(dataset.metadata?.units || {}),
    range:
      dataset.metadata?.units?.range || dataset.metadata?.rangeUnit || null,
  };
  const fields = [
    ["range", "Range"],
    ["azimuth", "Azimuth"],
    ["elevation", "Elevation"],
    ["height", "Radar Height"],
    ["snr", "SNR"],
    ["rcs", "RCS"],
    ["speed", "Speed"],
    ["heading", "Heading"],
    ["pri", "PRI"],
  ];
  const unitWarnings = fields.flatMap(([field]) =>
    records.some((record) => record[field] != null)
      ? [getRadarUnitWarning(field, units[field])].filter(Boolean)
      : [],
  );
  const timeFor = (timestamp) =>
    typeof timestamp === "string" &&
    /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp)
      ? Date.parse(timestamp)
      : NaN;
  const timestampValues = records
    .map((record) => timeFor(record.timestamp))
    .filter(Number.isFinite);
  const firstTimestamp = timestampValues.length
    ? timestampValues.reduce((earliest, timestamp) =>
        Math.min(earliest, timestamp),
      )
    : null;
  const dataRows = records.map((record) => {
    const timestamp = timeFor(record.timestamp);
    const row = {
        "Track ID": record.trackId,
        "Record Number": record.recordNumber,
        Timestamp: record.timestamp,
        "Time (sec)":
          firstTimestamp !== null && Number.isFinite(timestamp)
            ? (timestamp - firstTimestamp) / 1000
            : "",
        "Source Record (JSON)": JSON.stringify(record.rawData || record),
      };
    fields.forEach(([field, name]) => {
      const info = getRadarUnitInfo(field, units[field]);
      const displayLabel = getRadarAxisLabel(field, units[field], name);
      const rawLabel = info.configured
        ? `Source ${name} (${info.sourceLabel})`
        : `Source ${name} (unit not configured)`;
      const converted = convertRadarValue(field, record[field], units[field]);
      row[displayLabel] = converted ?? record[field];
      row[rawLabel] = record[field];
    });
    return row;
  });
  return {
    ...normalizeRows(dataRows),
    unitWarnings,
  };
}

function getColumnKind(rows, column) {
  const values = rows
    .map((row) => row[column])
    .filter((value) => value != null && String(value).trim() !== "");
  if (!values.length) return "empty";
  if (values.every((value) => Number.isFinite(Number(value)))) return "number";
  if (values.every((value) => Number.isFinite(Date.parse(value)))) return "date";
  return "category";
}

function formatNumber(value) {
  return Number(value).toLocaleString(undefined, {
    maximumSignificantDigits: 8,
  });
}

function concatenateBytes(chunks) {
  const result = new Uint8Array(
    chunks.reduce((length, chunk) => length + chunk.length, 0),
  );
  let offset = 0;
  chunks.forEach((chunk) => {
    result.set(chunk, offset);
    offset += chunk.length;
  });
  return result;
}

function createImagePdf(jpegBytes, imageWidth, imageHeight) {
  const encoder = new TextEncoder();
  const pageWidth = 841.89;
  const pageHeight = 595.28;
  const margin = 24;
  const scale = Math.min(
    (pageWidth - margin * 2) / imageWidth,
    (pageHeight - margin * 2) / imageHeight,
  );
  const drawWidth = imageWidth * scale;
  const drawHeight = imageHeight * scale;
  const drawX = (pageWidth - drawWidth) / 2;
  const drawY = (pageHeight - drawHeight) / 2;
  const content = encoder.encode(
    `q\n${drawWidth} 0 0 ${drawHeight} ${drawX} ${drawY} cm\n/Im0 Do\nQ`,
  );
  const objects = [
    encoder.encode("<< /Type /Catalog /Pages 2 0 R >>"),
    encoder.encode("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    encoder.encode(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    ),
    concatenateBytes([
      encoder.encode(
        `<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
      ),
      jpegBytes,
      encoder.encode("\nendstream"),
    ]),
    concatenateBytes([
      encoder.encode(`<< /Length ${content.length} >>\nstream\n`),
      content,
      encoder.encode("\nendstream"),
    ]),
  ];

  const chunks = [encoder.encode("%PDF-1.4\n")];
  const offsets = [0];
  let byteLength = chunks[0].length;
  objects.forEach((object, index) => {
    offsets.push(byteLength);
    const wrappedObject = concatenateBytes([
      encoder.encode(`${index + 1} 0 obj\n`),
      object,
      encoder.encode("\nendobj\n"),
    ]);
    chunks.push(wrappedObject);
    byteLength += wrappedObject.length;
  });

  const crossReferenceOffset = byteLength;
  const crossReference = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    String(crossReferenceOffset),
    "%%EOF",
  ].join("\n");
  chunks.push(encoder.encode(`${crossReference}\n`));
  return new Blob(chunks, { type: "application/pdf" });
}

function PlotGeneration() {
  const [plotType, setPlotType] = useState("Scatter");
  const [title, setTitle] = useState("Data Analysis");
  const [xLabel, setXLabel] = useState("");
  const [yLabel, setYLabel] = useState("");
  const [dataset, setDataset] = useState({ fileName: "", columns: [], rows: [] });
  const [gpsDatasetAvailable, setGpsDatasetAvailable] = useState(false);
  const [radarDatasetAvailable, setRadarDatasetAvailable] = useState(false);
  const [xField, setXField] = useState("");
  const [yField, setYField] = useState("");
  const [generated, setGenerated] = useState(false);
  const [error, setError] = useState("");
  const [isSavingPdf, setIsSavingPdf] = useState(false);
  const [seriesVisible, setSeriesVisible] = useState(true);
  const chartRef = useRef(null);

  const loadExtractedGps = (savedDataset) => {
    try {
      const source = savedDataset || readGpsPlotDataset();
      if (!source) throw new Error("No extracted GPS dataset is available.");
      const parsed = gpsDatasetRows(source);
      setDataset({
        ...parsed,
        fileName: `Extracted GPS data (${parsed.rows.length} records)`,
      });
      setGpsDatasetAvailable(true);
      setXField("Time (sec)");
      setYField("Range (km)");
      setPlotType("Line");
      setTitle("GPS Analysis");
      setGenerated(false);
      setError("");
    } catch (loadError) {
      setError(loadError.message);
      setGenerated(false);
    }
  };

  const loadExtractedRadar = (savedDataset) => {
    try {
      const source = savedDataset || readRadarPlotDataset();
      if (!source) throw new Error("No extracted Radar dataset is available.");
      const parsed = radarDatasetRows(source);
      const kinds = Object.fromEntries(
        parsed.columns.map((column) => [
          column,
          getColumnKind(parsed.rows, column),
        ]),
      );
      const initialY = parsed.columns.find(
        (column) =>
          column !== "Time (sec)" &&
          column !== "Record Number" &&
          !column.startsWith("Source ") &&
          kinds[column] === "number",
      );
      if (!initialY)
        throw new Error("The extracted Radar data has no numeric values to plot.");
      const initialX =
        kinds["Time (sec)"] === "number"
          ? "Time (sec)"
          : parsed.columns.find(
              (column) =>
                column !== initialY && kinds[column] === "number",
            ) || initialY;
      setDataset({
        ...parsed,
        fileName: `Extracted Radar data (${parsed.rows.length} records)`,
      });
      setXField(initialX);
      setYField(initialY);
      setPlotType("Line");
      setTitle("Radar Analysis");
      setGenerated(false);
      setError("");
    } catch (loadError) {
      setError(loadError.message);
      setGenerated(false);
    }
  };

  useEffect(() => {
    let hasGpsDataset = false;
    try {
      const savedDataset = readGpsPlotDataset();
      hasGpsDataset = Boolean(savedDataset?.records?.length);
      setGpsDatasetAvailable(hasGpsDataset);
      if (savedDataset) loadExtractedGps(savedDataset);
    } catch (loadError) {
      setError(`Could not load extracted GPS data: ${loadError.message}`);
    }
    try {
      const savedDataset = readRadarPlotDataset();
      setRadarDatasetAvailable(Boolean(savedDataset?.tracks?.length));
      if (!hasGpsDataset && savedDataset) loadExtractedRadar(savedDataset);
    } catch (loadError) {
      setError(`Could not load extracted Radar data: ${loadError.message}`);
    }
  }, []);

  const columnKinds = useMemo(
    () =>
      Object.fromEntries(
        dataset.columns.map((column) => [
          column,
          getColumnKind(dataset.rows, column),
        ]),
      ),
    [dataset],
  );
  const numericColumns = dataset.columns.filter(
    (column) => columnKinds[column] === "number",
  );
  const xKind = columnKinds[xField];
  const chartData = useMemo(() => {
    if (!xField || !yField) return [];
    const data = dataset.rows.flatMap((row) => {
      const rawX = row[xField];
      const rawY = row[yField];
      if (
        rawX == null ||
        String(rawX).trim() === "" ||
        rawY == null ||
        String(rawY).trim() === "" ||
        !Number.isFinite(Number(rawY))
      )
        return [];
      const x =
        xKind === "number"
          ? Number(rawX)
          : xKind === "date"
            ? Date.parse(rawX)
            : String(rawX);
      if (typeof x === "number" && !Number.isFinite(x)) return [];
      return [
        {
          x,
          y: Number(rawY),
          rawX,
          rawY,
          timestamp: row.Timestamp || null,
          trackId: row["Track ID"] || null,
          sourceRow: row,
        },
      ];
    });
    if (xKind === "number" || xKind === "date")
      data.sort((first, second) => first.x - second.x);
    return data;
  }, [dataset, xField, xKind, yField]);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      if (!/\.(csv|json)$/i.test(file.name))
        throw new Error("Choose a CSV or JSON data file.");
      const parsed = normalizeRows(parsePlotFile(await file.text(), file.name));
      const kinds = Object.fromEntries(
        parsed.columns.map((column) => [
          column,
          getColumnKind(parsed.rows, column),
        ]),
      );
      const numeric = parsed.columns.filter(
        (column) => kinds[column] === "number",
      );
      if (!numeric.length)
        throw new Error("The file must contain at least one numeric column to plot.");
      const initialY = numeric[numeric.length > 1 ? 1 : 0];
      let initialX =
        parsed.columns.find(
          (column) => column !== initialY && kinds[column] !== "empty",
        ) || "";
      let recordIndexColumn = "";
      if (!initialX) {
        recordIndexColumn = "Record";
        while (parsed.columns.includes(recordIndexColumn))
          recordIndexColumn = `_${recordIndexColumn}`;
        parsed.columns.push(recordIndexColumn);
        parsed.rows = parsed.rows.map((row, index) => ({
          ...row,
          [recordIndexColumn]: index + 1,
        }));
        kinds[recordIndexColumn] = "number";
        initialX = recordIndexColumn;
      }
      setDataset({ ...parsed, fileName: file.name });
      setXField(initialX);
      setYField(initialY);
      setPlotType(
        kinds[initialX] === "number" && initialX !== recordIndexColumn
          ? "Scatter"
          : "Line",
      );
      setGenerated(false);
      setError("");
    } catch (fileError) {
      setError(fileError.message);
      setGenerated(false);
    } finally {
      event.target.value = "";
    }
  };

  const generatePlot = () => {
    if (!dataset.rows.length) {
      setError("Import a CSV or JSON data file before generating a plot.");
      return;
    }
    if (!xField || !yField) {
      setError("Select an X-axis and a numeric Y-axis column.");
      return;
    }
    if (plotType === "Scatter" && xKind !== "number") {
      setError("Scatter plots require a numeric X-axis column.");
      return;
    }
    if (!chartData.length) {
      setError("No rows contain valid values for the selected axes.");
      return;
    }
    setError("");
    setSeriesVisible(true);
    setGenerated(true);
  };

  const clearPlot = () => {
    setDataset({ fileName: "", columns: [], rows: [] });
    setXField("");
    setYField("");
    setGenerated(false);
    setError("");
    setSeriesVisible(true);
  };

  const savePlotPng = async () => {
    const chart = chartRef.current?.querySelector("svg");
    if (!chart) {
      setError("The chart is not ready to export. Generate it again and retry.");
      return;
    }
    try {
      const bounds = chart.getBoundingClientRect();
      const width = Math.round(bounds.width);
      const height = Math.round(bounds.height);
      if (!width || !height) throw new Error("The chart has no drawable size.");
      const clone = chart.cloneNode(true);
      const svgNamespace = "http://www.w3.org/2000/svg";
      const exportSvg = document.createElementNS(svgNamespace, "svg");
      exportSvg.setAttribute("xmlns", svgNamespace);
      exportSvg.setAttribute("width", String(width));
      exportSvg.setAttribute("height", String(height + 56));
      exportSvg.setAttribute("viewBox", `0 0 ${width} ${height + 56}`);

      const background = document.createElementNS(svgNamespace, "rect");
      background.setAttribute("width", "100%");
      background.setAttribute("height", "100%");
      background.setAttribute("fill", "#ffffff");
      exportSvg.appendChild(background);

      const heading = document.createElementNS(svgNamespace, "text");
      heading.setAttribute("x", String(width / 2));
      heading.setAttribute("y", "24");
      heading.setAttribute("text-anchor", "middle");
      heading.setAttribute("font-family", "Arial, sans-serif");
      heading.setAttribute("font-size", "18");
      heading.setAttribute("font-weight", "700");
      heading.setAttribute("fill", "#0f172a");
      heading.textContent = title || "Data Analysis";
      exportSvg.appendChild(heading);

      const subtitle = document.createElementNS(svgNamespace, "text");
      subtitle.setAttribute("x", String(width / 2));
      subtitle.setAttribute("y", "44");
      subtitle.setAttribute("text-anchor", "middle");
      subtitle.setAttribute("font-family", "Arial, sans-serif");
      subtitle.setAttribute("font-size", "12");
      subtitle.setAttribute("fill", "#475569");
      subtitle.textContent = `${xLabel || xField} vs ${yLabel || yField}`;
      exportSvg.appendChild(subtitle);

      clone.setAttribute("x", "0");
      clone.setAttribute("y", "56");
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
      canvas.height = (height + 56) * 2;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the chart image.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.scale(2, 2);
      context.drawImage(image, 0, 0, width, height + 56);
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
      link.download = "plot.png";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (exportError) {
      setError(`Could not save the plot as PNG: ${exportError.message}`);
    }
  };

  const savePlotPdf = async () => {
    const chart = chartRef.current?.querySelector("svg");
    if (!chart) {
      setError("The chart is not ready to export. Generate it again and retry.");
      return;
    }

    setIsSavingPdf(true);
    try {
      const bounds = chart.getBoundingClientRect();
      const width = Math.round(bounds.width);
      const height = Math.round(bounds.height);
      if (!width || !height)
        throw new Error("The chart has no drawable size.");

      const svgNamespace = "http://www.w3.org/2000/svg";
      const exportSvg = document.createElementNS(svgNamespace, "svg");
      exportSvg.setAttribute("xmlns", svgNamespace);
      exportSvg.setAttribute("width", String(width));
      exportSvg.setAttribute("height", String(height + 56));
      exportSvg.setAttribute("viewBox", `0 0 ${width} ${height + 56}`);

      const background = document.createElementNS(svgNamespace, "rect");
      background.setAttribute("width", "100%");
      background.setAttribute("height", "100%");
      background.setAttribute("fill", "#ffffff");
      exportSvg.appendChild(background);

      const heading = document.createElementNS(svgNamespace, "text");
      heading.setAttribute("x", String(width / 2));
      heading.setAttribute("y", "24");
      heading.setAttribute("text-anchor", "middle");
      heading.setAttribute("font-family", "Arial, sans-serif");
      heading.setAttribute("font-size", "18");
      heading.setAttribute("font-weight", "700");
      heading.setAttribute("fill", "#0f172a");
      heading.textContent = title || "Data Analysis";
      exportSvg.appendChild(heading);

      const subtitle = document.createElementNS(svgNamespace, "text");
      subtitle.setAttribute("x", String(width / 2));
      subtitle.setAttribute("y", "44");
      subtitle.setAttribute("text-anchor", "middle");
      subtitle.setAttribute("font-family", "Arial, sans-serif");
      subtitle.setAttribute("font-size", "12");
      subtitle.setAttribute("fill", "#475569");
      subtitle.textContent = `${xLabel || xField} vs ${yLabel || yField} · ${plotType} plot`;
      exportSvg.appendChild(subtitle);

      const chartClone = chart.cloneNode(true);
      chartClone.setAttribute("x", "0");
      chartClone.setAttribute("y", "56");
      chartClone.setAttribute("width", String(width));
      chartClone.setAttribute("height", String(height));
      exportSvg.appendChild(chartClone);

      const svgBlob = new Blob(
        [new XMLSerializer().serializeToString(exportSvg)],
        { type: "image/svg+xml;charset=utf-8" },
      );
      const svgUrl = URL.createObjectURL(svgBlob);
      const image = new Image();
      image.src = svgUrl;
      try {
        await image.decode();
      } finally {
        URL.revokeObjectURL(svgUrl);
      }

      const pixelRatio = 3;
      const canvas = document.createElement("canvas");
      canvas.width = width * pixelRatio;
      canvas.height = (height + 56) * pixelRatio;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the chart image.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.scale(pixelRatio, pixelRatio);
      context.drawImage(image, 0, 0, width, height + 56);

      const jpegData = canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
      const jpegBytes = Uint8Array.from(atob(jpegData), (character) =>
        character.charCodeAt(0),
      );
      const pdf = createImagePdf(jpegBytes, canvas.width, canvas.height);
      const pdfUrl = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      const safeTitle =
        (title || "plot").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() ||
        "plot";
      link.href = pdfUrl;
      link.download = `${safeTitle}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 1000);
    } catch (exportError) {
      setError(`Could not save the plot as PDF: ${exportError.message}`);
    } finally {
      setIsSavingPdf(false);
    }
  };

  const axisValue = (value) =>
    xKind === "date"
      ? new Date(value).toLocaleString()
      : xKind === "number"
        ? formatNumber(value)
        : value;

  const renderChart = () => {
    const minY = chartData.reduce(
      (minimum, point) => Math.min(minimum, point.y),
      Infinity,
    );
    const maxY = chartData.reduce(
      (maximum, point) => Math.max(maximum, point.y),
      -Infinity,
    );
    const barDomain =
      minY === 0 && maxY === 0
        ? [-1, 1]
        : [Math.min(0, minY), Math.max(0, maxY)];
    const yAxisLayout = calculateYAxisLayout(
      plotType === "Bar" ? barDomain : [minY, maxY],
      formatNumber,
    );
    const common = (
      <>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <Tooltip
          shared={false}
          content={
            <GraphTooltip
              xLabel={xLabel || xField}
              yLabel={yLabel || yField}
              formatX={axisValue}
              formatY={formatNumber}
            />
          }
        />
        <Legend onClick={() => setSeriesVisible((visible) => !visible)} />
        <Brush dataKey="x" height={20} />
      </>
    );
    const xAxis = (
      <XAxis
        dataKey="x"
        height={68}
        type={xKind === "category" ? "category" : "number"}
        domain={xKind === "category" ? undefined : ["auto", "auto"]}
        tickFormatter={xKind === "category" ? undefined : axisValue}
        tickMargin={8}
        name={xLabel || xField}
        stroke="#64748b"
        label={{
          value: xLabel || xField,
          position: "insideBottom",
          offset: -36,
          fill: "#64748b",
          fontSize: 12,
          fontWeight: 600,
        }}
      />
    );
    const yAxis = (
      <YAxis
        width={yAxisLayout.width}
        type="number"
        domain={plotType === "Bar" ? barDomain : ["auto", "auto"]}
        tickMargin={yAxisLayout.tickMargin}
        tickFormatter={formatNumber}
        name={yLabel || yField}
        stroke="#64748b"
        label={{
          value: yLabel || yField,
          angle: -90,
          position: "left",
          offset: yAxisLayout.labelOffset,
          fill: "#64748b",
          fontSize: 12,
          fontWeight: 600,
        }}
      />
    );
    const margin = {
      top: 16,
      right: 24,
      bottom: 58,
      left: yAxisLayout.leftMargin,
    };

    switch (plotType) {
      case "Bar":
        return (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={margin}>
              {common}
              {xAxis}
              {yAxis}
              <Bar
                dataKey="y"
                name={yLabel || yField}
                fill="#3b82f6"
                hide={!seriesVisible}
              />
            </BarChart>
          </ResponsiveContainer>
        );
      case "Area":
        return (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={margin}>
              {common}
              {xAxis}
              {yAxis}
              <Area
                type="linear"
                dataKey="y"
                name={yLabel || yField}
                stroke="#7c3aed"
                fill="#c4b5fd"
                fillOpacity={0.35}
                dot={false}
                activeDot={{ r: 4 }}
                hide={!seriesVisible}
              />
            </AreaChart>
          </ResponsiveContainer>
        );
      case "Line":
        return (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={margin}>
              {common}
              {xAxis}
              {yAxis}
              <Line
                type="linear"
                dataKey="y"
                name={yLabel || yField}
                stroke="#2563eb"
                strokeWidth={2}
                dot={{ r: 2 }}
                activeDot={{ r: 5 }}
                hide={!seriesVisible}
              />
            </LineChart>
          </ResponsiveContainer>
        );
      default:
        return (
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={margin}>
              {common}
              {xAxis}
              {yAxis}
              <Scatter
                data={chartData}
                dataKey="y"
                name={yLabel || yField}
                fill="#059669"
                hide={!seriesVisible}
              />
            </ScatterChart>
          </ResponsiveContainer>
        );
    }
  };

  return (
    <div className="space-y-6">
      <section className="dashboard-section section-accent-cyan rounded-3xl border border-slate-200 bg-white p-6 shadow-panel">
        <div className="dashboard-section-heading dashboard-panel-heading mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-slate-500">
              Module
            </p>
            <h1 className="text-2xl font-semibold text-slate-900">
              Plot Generation
            </h1>
          </div>
        </div>

        <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
          <div className="dashboard-subsection section-accent-blue space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            {gpsDatasetAvailable && (
              <button
                type="button"
                onClick={() => loadExtractedGps()}
                className="w-full rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 hover:bg-emerald-100">
                Load extracted GPS data (no re-upload)
              </button>
            )}
            {radarDatasetAvailable && (
              <button
                type="button"
                onClick={() => loadExtractedRadar()}
                className="w-full rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-medium text-blue-800 hover:bg-blue-100">
                Load extracted Radar data (no re-upload)
              </button>
            )}
            <div>
              <label
                htmlFor="plot-file"
                className="mb-1 block text-sm font-medium text-slate-700">
                Data file (CSV or JSON)
              </label>
              <input
                id="plot-file"
                type="file"
                accept=".csv,.json,text/csv,application/json"
                onChange={handleFile}
                className={`${inputClass} file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-blue-700`}
              />
              {dataset.fileName && (
                <p className="mt-1 truncate text-xs text-slate-500">
                  {dataset.fileName} · {dataset.rows.length} rows
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="plot-x-field"
                className="mb-1 block text-sm font-medium text-slate-700">
                X-axis data
              </label>
              <select
                id="plot-x-field"
                value={xField}
                onChange={(event) => {
                  const selectedX = event.target.value;
                  setXField(selectedX);
                  if (columnKinds[selectedX] !== "number" && plotType === "Scatter")
                    setPlotType("Line");
                  setGenerated(false);
                }}
                disabled={!dataset.columns.length}
                className={inputClass}>
                {dataset.columns.length ? (
                  dataset.columns.map((column) => (
                    <option key={column} value={column}>
                      {column}
                    </option>
                  ))
                ) : (
                  <option value="">Import data first</option>
                )}
              </select>
            </div>
            <div>
              <label
                htmlFor="plot-y-field"
                className="mb-1 block text-sm font-medium text-slate-700">
                Y-axis data (numeric)
              </label>
              <select
                id="plot-y-field"
                value={yField}
                onChange={(event) => {
                  setYField(event.target.value);
                  setGenerated(false);
                }}
                disabled={!numericColumns.length}
                className={inputClass}>
                {numericColumns.length ? (
                  numericColumns.map((column) => (
                    <option key={column} value={column}>
                      {column}
                    </option>
                  ))
                ) : (
                  <option value="">No numeric columns found</option>
                )}
              </select>
            </div>
            <div>
              <label
                htmlFor="plot-type"
                className="mb-1 block text-sm font-medium text-slate-700">
                Plot type
              </label>
              <select
                id="plot-type"
                value={plotType}
                onChange={(event) => {
                  setPlotType(event.target.value);
                  setGenerated(false);
                }}
                className={inputClass}>
                {plotTypes.map((type) => (
                  <option
                    key={type}
                    value={type}
                    disabled={type === "Scatter" && xKind !== "number"}>
                    {type}
                    {type === "Scatter" && xKind !== "number"
                      ? " (numeric X-axis required)"
                      : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="plot-title"
                className="mb-1 block text-sm font-medium text-slate-700">
                Title
              </label>
              <input
                id="plot-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label
                htmlFor="plot-x-label"
                className="block text-sm font-medium text-slate-700">
                X-axis label
                <input
                  id="plot-x-label"
                  value={xLabel}
                  onChange={(event) => setXLabel(event.target.value)}
                  placeholder={xField || "X axis"}
                  className={`${inputClass} mt-1`}
                />
              </label>
              <label
                htmlFor="plot-y-label"
                className="block text-sm font-medium text-slate-700">
                Y-axis label
                <input
                  id="plot-y-label"
                  value={yLabel}
                  onChange={(event) => setYLabel(event.target.value)}
                  placeholder={yField || "Y axis"}
                  className={`${inputClass} mt-1`}
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={generatePlot}
                disabled={!dataset.rows.length}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                <Sparkles className="h-4 w-4" />
                Generate Plot
              </button>
              <button
                type="button"
                onClick={clearPlot}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:border-slate-300">
                <RotateCcw className="h-4 w-4" />
                Clear Data
              </button>
              <button
                type="button"
                onClick={savePlotPng}
                disabled={!generated}
                className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-medium text-blue-700 hover:border-blue-300 disabled:cursor-not-allowed disabled:opacity-50">
                <FileDown className="h-4 w-4" />
                Save Plot as PNG
              </button>
              <button
                type="button"
                onClick={savePlotPdf}
                disabled={!generated || isSavingPdf}
                className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-medium text-blue-700 hover:border-blue-300 disabled:cursor-not-allowed disabled:opacity-50">
                <FileDown className="h-4 w-4" />
                {isSavingPdf ? "Saving PDF..." : "Save Plot as PDF"}
              </button>
            </div>
            {error && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}
            {!!dataset.unitWarnings?.length && (
              <p
                role="status"
                className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                {dataset.unitWarnings.join(" ")}
              </p>
            )}
          </div>

          <div className="dashboard-subsection section-accent-emerald rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  {title || "Data Analysis"}
                </h2>
                <p className="text-sm text-slate-500">
                  {xLabel || xField || "X axis"} vs {yLabel || yField || "Y axis"}
                  {generated && ` · ${chartData.length} plotted points`}
                </p>
              </div>
              <div className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs uppercase tracking-[0.2em] text-slate-500">
                {plotType} Plot
              </div>
            </div>
            <div
              ref={chartRef}
              className="flex h-[480px] w-full items-center justify-center rounded-2xl border border-slate-200 bg-white p-4">
              {generated ? (
                renderChart()
              ) : (
                <p className="max-w-sm text-center text-sm text-slate-500">
                  Import a CSV or JSON file, choose the columns to analyze, then
                  generate a plot from your measurements.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default PlotGeneration;
