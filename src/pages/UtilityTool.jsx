import { useState, useEffect, useRef } from "react";
import {
  Activity,
  Check,
  CircleStop,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Zap,
} from "lucide-react";
import { dwellGroups, getAllDwells, getDwellIdsFromNames, getDwellById } from "../config/dwellConfig";
import dwellMonitoringService from "../services/dwell/dwellMonitoringService";
import { recordReportOperation, reportApi } from "../services/reportWorkspaceClient";
import { historyCsv, historyRow, playStatus, selectHistory } from "../services/dwell/dwellHistory";
import { downloadText } from "../services/gps/gpsOutputService";
import RrmPacketInspector from "../components/RrmPacketInspector";

// 20 columns for the PRI Agility Monitoring table
const TABLE_COLUMNS = [
  { key: "dwellId", label: "Dwell ID", width: "80px" },
  { key: "dwellName", label: "Dwell Name", width: "150px" },
  { key: "dwellType", label: "Dwell Type", width: "90px" },
  { key: "dwellRequestId", label: "Dwell Request ID", width: "120px" },
  { key: "playStatus", label: "Play Status", width: "100px" },
  { key: "positionNo", label: "Position No.", width: "90px" },
  { key: "fenceNo", label: "Fence No.", width: "80px" },
  { key: "sectorNo", label: "Sector No.", width: "90px" },
  { key: "azimuth", label: "Azimuth", width: "90px" },
  { key: "elevation", label: "Elevation", width: "90px" },
  { key: "releaseTime", label: "Release Time", width: "100px" },
  { key: "deadline", label: "Deadline", width: "90px" },
  { key: "duration", label: "Duration (ms)", width: "100px" },
  { key: "sir", label: "SIR (dB)", width: "90px" },
  { key: "stmExecTime", label: "STM Exec Time", width: "110px" },
  { key: "opFreq", label: "Op Frequency", width: "100px" },
  { key: "pulses", label: "Pulses", width: "70px" },
  { key: "fillPulses", label: "Fill Pulses", width: "90px" },
  { key: "prt", label: "PRT", width: "80px" },
  { key: "pulseWidth", label: "Pulse Width", width: "90px" },
  { key: "rangeCells", label: "Range Cells", width: "100px" },
];

function UtilityTool() {
  const allDwells = getAllDwells();
  const allDwellNames = allDwells.map((d) => d.name);

  const [selectedDwells, setSelectedDwells] = useState(allDwellNames);
  const [mode, setMode] = useState(null); // "DEMO" or "LIVE"
  const [isRunning, setIsRunning] = useState(false);
  const [dwellOutputs, setDwellOutputs] = useState({}); // keyed by dwellId
  const [receivingStatus, setReceivingStatus] = useState({});
  const [stats, setStats] = useState({ packetCount: 0 });
  const [reportError, setReportError] = useState("");
  const [busy, setBusy] = useState(false);
  const [liveConfig, setLiveConfig] = useState({ group: "225.0.0.1", port: 51355, interfaceAddress: "", interfaces: [], saveRawPackets: false });
  const [history, setHistory] = useState([]);
  const [historyLimit, setHistoryLimit] = useState(1000);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historySort, setHistorySort] = useState("timestamp");
  const monitoringStartedAt = useRef(null);
  const liveSession = useRef(false);
  const mounted = useRef(false);
  const historyRef = useRef([]);
  const sessionHistoryRef = useRef([]);
  const historyLimitRef = useRef(1000);

  const allSelected = selectedDwells.length === allDwellNames.length;
  const selectedDwellIds = getDwellIdsFromNames(selectedDwells).filter(id => id !== null);

  // Setup listeners
  useEffect(() => {
    mounted.current = true;
    const handlePacketReceived = (data) => {
      setReceivingStatus((current) => ({
        ...current,
        [data.dwell.id]: {
          isReceiving: true,
          lastPacketTime: data.timestamp,
          playStatus: data.decoded.uDwellPlayedStatus,
        },
      }));
      setStats(dwellMonitoringService.getStats());
    };

    const handleDwellUpdated = (data) => {
      const dwellId = data.dwell.id;
      setDwellOutputs((current) => ({
        ...current,
        [dwellId]: {
          dwell: data.dwell,
          decoded: data.decoded,
          timestamp: data.timestamp,
        },
      }));
      const row = historyRow(data);
      historyRef.current = [...historyRef.current, row].slice(-historyLimitRef.current);
      sessionHistoryRef.current = [...sessionHistoryRef.current, row].slice(-historyLimitRef.current);
      setHistory(historyRef.current);
      setStats(dwellMonitoringService.getStats());
    };

    const handleModeChanged = (data) => {
      setMode(data.mode);
    };

    dwellMonitoringService.on("packet-received", handlePacketReceived);
    dwellMonitoringService.on("dwell-updated", handleDwellUpdated);
    dwellMonitoringService.on("mode-changed", handleModeChanged);

    return () => {
      mounted.current = false;
      dwellMonitoringService.off("packet-received", handlePacketReceived);
      dwellMonitoringService.off("dwell-updated", handleDwellUpdated);
      dwellMonitoringService.off("mode-changed", handleModeChanged);
      if (liveSession.current) {
        liveSession.current = false;
        reportApi("/api/rrm-live/stop", { method: "POST" }).catch((error) =>
          console.error("Could not stop and save RRM LIVE session:", error),
        );
      }
      if (dwellMonitoringService.getMode() === "DEMO") dwellMonitoringService.stop();
    };
  }, []);

  useEffect(() => {
    if (mode !== "LIVE") return undefined;
    let cancelled = false;
    reportApi("/api/rrm-live/config").then((config) => {
      if (!cancelled) setLiveConfig((current) => ({
        ...current,
        interfaces: config.interfaces,
        interfaceAddress: current.interfaceAddress || config.interfaceAddress,
      }));
    }).catch((error) => {
      if (!cancelled) setReportError(`Cannot load RRM network interfaces: ${error.message}`);
    });
    return () => { cancelled = true; };
  }, [mode]);

  useEffect(() => {
    if (!isRunning || mode !== "LIVE") return undefined;
    let cancelled = false;
    const poll = async () => {
      try {
        const status = await reportApi("/api/rrm-live/status");
        if (cancelled) return;
        setStats(status);
        if (status.error) setReportError(`RRM capture stopped: ${status.error}. Press Stop to finalize.`);
      } catch (error) {
        if (!cancelled) setReportError(`Cannot read RRM receiver status: ${error.message}`);
      }
    };
    poll();
    const timer = setInterval(poll, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isRunning, mode]);

  const toggleDwell = (dwellName) => {
    setSelectedDwells((current) =>
      current.includes(dwellName)
        ? current.filter((value) => value !== dwellName)
        : [...current, dwellName],
    );
  };

  const handleModeChange = (newMode) => {
    if (isRunning) {
      dwellMonitoringService.stop();
      setIsRunning(false);
    }
    setMode(newMode);
    setDwellOutputs({});
    setReceivingStatus({});
    historyRef.current = [];
    sessionHistoryRef.current = [];
    setHistory([]);
  };

  const handleStart = async () => {
    if (selectedDwellIds.length === 0) {
      alert("Please select at least one Dwell");
      return;
    }
    if (!mode) {
      alert("Please select DEMO or LIVE mode");
      return;
    }

    setBusy(true);
    try {
      monitoringStartedAt.current = new Date().toISOString();
      setReportError("");
      setDwellOutputs({});
      setReceivingStatus({});
      setStats({ packetCount: 0 });
      if (mode === "DEMO") {
        sessionHistoryRef.current = [];
        dwellMonitoringService.startDemo(selectedDwellIds);
      } else {
        await reportApi("/api/rrm-live/start", {
          method: "POST",
          body: JSON.stringify({
            selectedDwellIds,
            settings: {
              group: liveConfig.group,
              port: Number(liveConfig.port),
              interfaceAddress: liveConfig.interfaceAddress,
              saveRawPackets: liveConfig.saveRawPackets,
            },
          }),
        });
        if (!mounted.current) {
          await reportApi("/api/rrm-live/stop", { method: "POST" });
          return;
        }
        liveSession.current = true;
      }
      setIsRunning(true);
    } catch (error) {
      setReportError(`Could not start monitoring: ${error.message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    if (!isRunning) return;
    if (mode === "LIVE") {
      setBusy(true);
      liveSession.current = false;
      try {
        const result = await reportApi("/api/rrm-live/stop", { method: "POST" });
        setStats(result);
        setIsRunning(false);
        setReportError(result.warning ? `LIVE capture was incomplete: ${result.warning}` : "");
        return true;
      } catch (error) {
        liveSession.current = true;
        setReportError(`Could not finalize LIVE monitoring: ${error.message}`);
        return false;
      } finally {
        setBusy(false);
      }
      return;
    }
    const stoppedAt = new Date().toISOString();
    const sessionMode = "DEMO";
    const finalStats = dwellMonitoringService.getStats();
    const dwellRecords = selectedDwellIds.map((dwellId) => {
      const dwell = getDwellById(dwellId);
      const decoded = dwellMonitoringService.getLastPacket(dwellId);
      const status = dwellMonitoringService.getStatus(dwellId);
      return {
        dwellId,
        dwellName: dwell?.name || "Unknown Dwell",
        selected: true,
        receiving: Boolean(status?.isReceiving),
        playStatus:
          status?.playStatus === 0
            ? "Played"
            : status?.playStatus === 1
              ? "Abort"
              : null,
        lastPacketTime: status?.lastPacketTime || null,
        fields: decoded || null,
      };
    });
    dwellMonitoringService.stop();
    setIsRunning(false);
    recordReportOperation({
      module: "utility-tool",
      operation: "Signal and PRI monitoring session",
      description: "Saved a clearly identified DEMO/SIMULATED monitoring session.",
      mode: sessionMode,
      configuration: {
        selectedDwells: selectedDwellIds.map((id) => {
          const dwell = getDwellById(id);
          return { id, name: dwell?.name || "Unknown Dwell" };
        }),
      },
      data: {
        startTime: monitoringStartedAt.current,
        stopTime: stoppedAt,
        packetCount: finalStats.packetCount,
        receivingDwellCount: finalStats.receivingDwellCount,
        dwells: dwellRecords,
        packetHistory: sessionHistoryRef.current,
        packetHistoryCount: sessionHistoryRef.current.length,
        allRecordsIncluded: true,
        warnings: finalStats.warnings || [],
      },
      warnings: [],
    }).catch((error) => {
      setReportError(`Monitoring stopped, but its report data could not be saved: ${error.message}`);
    });
  };

  const handleClearAll = () => {
    setSelectedDwells([]);
    setDwellOutputs({});
    setReceivingStatus({});
  };

  const getTableCellValue = (dwellId, columnKey) => {
    const data = dwellOutputs[dwellId];
    if (!data) return "Waiting...";

    const decoded = data.decoded;
    switch (columnKey) {
      case "dwellId":
        return dwellId;
      case "dwellName":
        return data.dwell.name;
      case "dwellType":
        return decoded.uDwellType;
      case "dwellRequestId":
        return decoded.uDwellReqId ?? "—";
      case "playStatus":
        return playStatus(decoded.uDwellPlayedStatus);
      case "positionNo":
        return decoded.uPositionNo;
      case "fenceNo":
        return decoded.uFenceNo;
      case "sectorNo":
        return decoded.uSectorNo;
      case "azimuth":
        return decoded.fAzimuth.toFixed(2) + "°";
      case "elevation":
        return decoded.fElevation.toFixed(2) + "°";
      case "releaseTime":
        return decoded.uRelsTm;
      case "deadline":
        return decoded.uDedlin;
      case "duration":
        return decoded.fDwellDurtnMiliSec.toFixed(1);
      case "sir":
        return decoded.fSIRDb.toFixed(2);
      case "stmExecTime":
        return decoded.uStmExecutionTm;
      case "opFreq":
        return decoded.uOperationalFreq;
      case "pulses":
        return decoded.auNoOfPulses[0];
      case "fillPulses":
        return decoded.auNoOfFillPulses[0];
      case "prt":
        return decoded.auPrtInRngeCells[0];
      case "pulseWidth":
        return decoded.auPulseWidthInRangeCells[0];
      case "rangeCells":
        return decoded.auNoOfRangeCells[0];
      default:
        return "—";
    }
  };

  const getPlayStatusColor = (dwellId) => {
    const data = dwellOutputs[dwellId];
    if (!data) return "text-slate-500";
    return data.decoded.uDwellPlayedStatus === 0 ? "text-green-600 font-semibold" : data.decoded.uDwellPlayedStatus === 1 ? "text-red-600 font-semibold" : "text-slate-500";
  };

  const visibleHistory = selectHistory(history, historyQuery, historySort);
  const historyColumns = [{ key: "timestamp", label: "Received", width: "180px" }, ...TABLE_COLUMNS];

  return (
    <div className="utility-page min-h-screen space-y-5 py-4 bg-white dark:bg-slate-950">
      {/* Signal Monitor Section - Always Dark */}
      <section className="dashboard-frame section-accent-cyan utility-console overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-lg">
        <div className="dashboard-section-heading-dark flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-5 py-4 text-white sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.28em] text-cyan-300">
                Utility Tool
              </p>
              <h1 className="text-xl font-semibold">Signal monitor</h1>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-300">
            <span
              className={`h-2 w-2 rounded-full ${isRunning ? "animate-pulse bg-emerald-400" : "bg-slate-500"}`}
            />
            {isRunning ? (mode === "LIVE" && stats.error ? "Receiver stopped — finalize session" : "Monitoring active") : "Ready to monitor"}
            {mode && (
              <span className={`ml-2 px-2 py-1 rounded text-xs font-semibold ${
                mode === "DEMO" ? "bg-amber-500/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"
              }`}>
                {mode} MODE
              </span>
            )}
          </div>
        </div>

        {mode === "LIVE" && (
          <div className="grid gap-3 rounded-xl border border-white/10 bg-white/5 p-4 text-xs text-slate-200 sm:grid-cols-2 lg:grid-cols-4">
            <label>Multicast IP
              <input aria-label="Multicast IP" value={liveConfig.group} disabled={isRunning || busy}
                onChange={(event) => setLiveConfig({ ...liveConfig, group: event.target.value })}
                className="mt-1 w-full rounded border border-slate-600 bg-slate-900 p-2 text-white" />
            </label>
            <label>UDP port
              <input aria-label="UDP port" type="number" min="1" max="65535" value={liveConfig.port} disabled={isRunning || busy}
                onChange={(event) => setLiveConfig({ ...liveConfig, port: event.target.value })}
                className="mt-1 w-full rounded border border-slate-600 bg-slate-900 p-2 text-white" />
            </label>
            <label>Ethernet interface
              <select aria-label="Ethernet interface" value={liveConfig.interfaceAddress} disabled={isRunning || busy}
                onChange={(event) => setLiveConfig({ ...liveConfig, interfaceAddress: event.target.value })}
                className="mt-1 w-full rounded border border-slate-600 bg-slate-900 p-2 text-white">
                <option value="">Select interface</option>
                {liveConfig.interfaces.map((entry) => <option key={`${entry.name}-${entry.address}`} value={entry.address}>{entry.name} ({entry.address})</option>)}
              </select>
            </label>
            <div><span>Byte order</span><p className="mt-1 rounded border border-slate-600 bg-slate-900 p-2">Big Endian</p></div>
            <label className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
              <input type="checkbox" checked={liveConfig.saveRawPackets} disabled={isRunning || busy}
                onChange={(event) => setLiveConfig({ ...liveConfig, saveRawPackets: event.target.checked })} />
              Save full raw datagrams for debugging (may contain sensitive data)
            </label>
          </div>
        )}

        <div className="space-y-6 px-5 py-5 sm:px-6">
          {/* Mode Selection */}
          <div className="flex gap-3 pb-4 border-b border-white/10">
            <button
              type="button"
              onClick={() => handleModeChange("DEMO")}
              disabled={isRunning || busy}
              className={`flex-1 px-4 py-2 rounded-lg font-semibold text-sm transition-colors ${
                mode === "DEMO"
                  ? "bg-amber-500 text-slate-950"
                  : "border border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
              } disabled:opacity-50 disabled:cursor-not-allowed`}>
              DEMO MODE
            </button>
            <button
              type="button"
              onClick={() => handleModeChange("LIVE")}
              disabled={isRunning || busy}
              className={`flex-1 px-4 py-2 rounded-lg font-semibold text-sm transition-colors ${
                mode === "LIVE"
                  ? "bg-emerald-500 text-slate-950"
                  : "border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
              } disabled:opacity-50 disabled:cursor-not-allowed`}>
              LIVE MODE
            </button>
          </div>

          {/* Dwell Selection */}
          <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {dwellGroups.map((group) => (
              <div key={group.label} className="rounded-lg bg-white/5 p-4 backdrop-blur-sm border border-white/10">
                <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.22em] text-cyan-400">
                  {group.label}
                </p>
                <div className="space-y-2.5">
                  {group.dwells.map((dwell) => {
                    const checked = selectedDwells.includes(dwell.name);
                    const hasId = dwell.id !== null;
                    const isReceiving = hasId && receivingStatus[dwell.id]?.isReceiving;

                    return (
                      <div key={dwell.name}>
                        <label className="flex cursor-pointer items-start gap-2 text-xs leading-4 text-slate-200 transition-colors hover:text-white group">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDwell(dwell.name)}
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-cyan-400"
                            disabled={isRunning || busy}
                          />
                          <span className="text-slate-300 group-hover:text-slate-100">
                            {dwell.name}
                            {hasId ? (
                              <span className="ml-1 text-cyan-400 font-semibold">(ID: {dwell.id})</span>
                            ) : (
                              <span className="ml-1 text-slate-500 italic">(ID: pending)</span>
                            )}
                          </span>
                        </label>
                        {isReceiving && (
                          <div className="ml-5 flex items-center gap-1.5 text-[10px] text-emerald-300">
                            <Zap className="h-2.5 w-2.5 animate-pulse" />
                            <span>Receiving</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Control Buttons */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-4 border-t border-white/10">
            <button
              type="button"
              onClick={handleClearAll}
              disabled={isRunning || busy}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-50 disabled:cursor-not-allowed">
              <RotateCcw className="h-3.5 w-3.5" />
              Clear all
            </button>
            <button
              type="button"
              onClick={handleStart}
              disabled={selectedDwellIds.length === 0 || !mode || isRunning || busy}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-400 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed">
              <Play className="h-3.5 w-3.5 fill-current" />
              Start
            </button>
            <button
              type="button"
              onClick={handleStop}
              disabled={!isRunning || busy}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-rose-400/30 bg-rose-400/10 px-4 py-2 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-400/20 disabled:opacity-50 disabled:cursor-not-allowed">
              <CircleStop className="h-3.5 w-3.5" />
              Stop
            </button>
            {mode === "LIVE" && (
              <button type="button" disabled={!isRunning || busy}
                onClick={async () => { if (await handleStop()) await handleStart(); }}
                className="rounded-lg border border-cyan-400/30 px-4 py-2 text-xs font-semibold text-cyan-200 disabled:opacity-50">
                Reconnect
              </button>
            )}
          </div>
          {mode === "LIVE" && (
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-300">
              <span>Status: {isRunning ? (stats.error ? "Stopped unexpectedly" : stats.running === false ? "Starting" : "Listening") : "Stopped"}</span>
              <span>Total datagrams: {stats.packetCount || 0}</span>
              <span>Valid: unverified</span>
              <span>Invalid: unverified</span>
              <span>Last received: {stats.lastPacketTime ? new Date(stats.lastPacketTime).toLocaleString() : "—"}</span>
            </div>
          )}
        </div>
      </section>

      {/* PRI Agility Monitoring - Horizontal Table (Light/Dark Theme) */}
      {reportError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
          {reportError}
        </p>
      )}
      {mode === "LIVE" && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          LIVE datagrams are unclassified. Dwell identification, packet validation and parameter decoding require verification against the RRM sender.
        </p>
      )}
      {mode === "LIVE" && <RrmPacketInspector />}
      <section className="dashboard-section section-accent-emerald utility-monitor overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-lg">
        <div className="dashboard-section-heading flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-white/10 px-5 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-600 dark:text-cyan-400">
              <Activity className="h-4 w-4" /> Live data table
            </div>
            <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">
              PRI Agility monitoring
            </h2>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <div className={`h-2 w-2 rounded-full ${mode === "DEMO" ? "bg-amber-400" : "bg-emerald-400"}`} />
            {mode ? `${mode} MODE${isRunning ? " – Active" : " – Ready"}` : "No mode selected"}
            {isRunning && (
              <span className="ml-2 px-2 py-1 rounded bg-blue-500/20 text-blue-600 dark:text-blue-300 font-semibold">
                {stats.packetCount} packets
              </span>
            )}
          </div>
        </div>

        {selectedDwellIds.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 px-5 text-center">
            <Activity className="h-8 w-8 text-slate-400 dark:text-slate-500" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">No dwells selected</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Select at least one dwell to begin monitoring</p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-250px)] border-t border-slate-200 dark:border-slate-800">
            <table className="w-full border-collapse text-sm bg-white dark:bg-slate-950">
              {/* Sticky Header */}
              <thead className="sticky top-0 z-10 bg-gradient-to-r from-cyan-100 to-blue-100 dark:from-cyan-900 dark:to-blue-900">
                <tr>
                  {TABLE_COLUMNS.map((col) => (
                    <th
                      key={col.key}
                      style={{ minWidth: col.width }}
                      className="border border-slate-300 dark:border-slate-700 px-3 py-3 text-left text-xs font-bold text-cyan-700 dark:text-cyan-200 uppercase tracking-wider bg-cyan-50 dark:bg-slate-800">
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selectedDwellIds.map((dwellId, idx) => {
                  const dwell = getDwellById(dwellId);
                  if (!dwell) return null;

                  return (
                    <tr
                      key={dwellId}
                      className={`border-b border-slate-200 dark:border-slate-700 ${
                        idx % 2 === 0 ? "bg-white dark:bg-slate-950" : "bg-slate-50 dark:bg-slate-900/50"
                      } hover:bg-slate-100 dark:hover:bg-slate-800/50 transition-colors`}>
                      {TABLE_COLUMNS.map((col) => {
                        const value = getTableCellValue(dwellId, col.key);
                        const isPlayStatus = col.key === "playStatus";

                        return (
                          <td
                            key={`${dwellId}-${col.key}`}
                            style={{ minWidth: col.width }}
                            className={`border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs font-mono ${
                              isPlayStatus
                                ? getPlayStatusColor(dwellId)
                                : dwellOutputs[dwellId]
                                  ? "text-slate-900 dark:text-slate-200"
                                  : "text-slate-500 dark:text-slate-500"
                            }`}>
                            {value}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-5 py-3 text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2">
          <Check className="h-3.5 w-3.5 text-emerald-500" />
          {isRunning
            ? mode === "LIVE"
              ? `LIVE • ${stats.packetCount || 0} datagrams received • Dwell matching unavailable`
              : `DEMO mode active • ${stats.packetCount} packets received • ${selectedDwellIds.length} dwells monitored`
            : "System ready. Select mode and start monitoring."}
        </div>
      </section>
      <section className="dashboard-section rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-end gap-3">
          <div className="mr-auto">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Packet history {mode === "DEMO" ? "— DEMO" : ""}</h2>
            <p className="text-xs text-slate-500">Latest selected-Dwell records; LIVE records await verified decoding.</p>
          </div>
          <label className="text-xs text-slate-600 dark:text-slate-300">Search
            <input aria-label="Search packet history" value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)}
              className="ml-2 rounded border border-slate-300 bg-transparent p-2 dark:border-slate-700" />
          </label>
          <label className="text-xs text-slate-600 dark:text-slate-300">Sort
            <select aria-label="Sort packet history" value={historySort} onChange={(event) => setHistorySort(event.target.value)}
              className="ml-2 rounded border border-slate-300 bg-transparent p-2 dark:border-slate-700 dark:bg-slate-900">
              <option value="timestamp">Time</option><option value="dwellId">Dwell ID</option><option value="positionNo">Position</option><option value="fenceNo">Fence</option><option value="playStatus">Play status</option>
            </select>
          </label>
          <label className="text-xs text-slate-600 dark:text-slate-300">Keep records
            <input aria-label="History retention limit" type="number" min="1" max="10000" value={historyLimit}
              onChange={(event) => {
                const limit = Number(event.target.value);
                if (!Number.isInteger(limit) || limit < 1 || limit > 10000) return;
                historyLimitRef.current = limit;
                setHistoryLimit(limit);
                historyRef.current = historyRef.current.slice(-limit);
                sessionHistoryRef.current = sessionHistoryRef.current.slice(-limit);
                setHistory(historyRef.current);
              }}
              className="ml-2 w-24 rounded border border-slate-300 bg-transparent p-2 dark:border-slate-700" />
          </label>
          <button type="button" onClick={() => { historyRef.current = []; sessionHistoryRef.current = []; setHistory([]); }}
            className="rounded border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:text-white">Clear history</button>
          <button type="button" disabled={!visibleHistory.length} onClick={() => downloadText(historyCsv(visibleHistory, historyColumns), "demo-dwell-history.csv", "text/csv;charset=utf-8")}
            className="rounded bg-cyan-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Export CSV</button>
        </div>
        {visibleHistory.length === 0 ? <p className="py-6 text-sm text-slate-500">No matching decoded records.</p> : (
          <div className="mt-4 max-h-80 overflow-auto">
            <table className="border-collapse text-xs text-slate-700 dark:text-slate-200">
              <thead><tr>{historyColumns.map((column) => <th key={column.key} style={{ minWidth: column.width }} className="border border-slate-300 p-2 text-left dark:border-slate-700">{column.label}</th>)}</tr></thead>
              <tbody>{visibleHistory.map((row, index) => <tr key={`${row.timestamp}-${row.dwellId}-${index}`}>
                {historyColumns.map((column) => <td key={column.key} className="border border-slate-200 p-2 dark:border-slate-800">{row[column.key] ?? "—"}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default UtilityTool;
