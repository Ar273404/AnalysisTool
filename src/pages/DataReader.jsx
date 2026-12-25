import { useEffect, useMemo, useRef, useState } from "react";
import { getApplicationSessionId, notifyWorkspaceChanged } from "../services/applicationSession";
import {
  ArrowDown,
  Check,
  CircleStop,
  Download,
  FileText,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";

const channels = [
  { id: "track", label: "Track (RDP to OWS)" },
  { id: "plot", label: "Plot (MBP to RDP)" },
  { id: "detection", label: "Detection (SP to MBP)" },
  { id: "dwellPlayedStatus", label: "Dwell Played Status (RRM to DEBUG)" },
  { id: "dwellRequest", label: "Dwell Request (RDP to RRM)" },
  { id: "spSyncError", label: "SP Sync Error (SP to DEBUG)" },
  { id: "stmSp", label: "STM_SP (STM to SP)" },
];
const HISTORY_LIMIT = 400;
const ERROR_TIMEOUT = 5000;

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function listenerStatusLabel(status, displayPaused = false) {
  if (status === "receiving") return displayPaused ? "Paused" : "Receiving";
  if (status === "waiting") return displayPaused ? "Paused" : "Listening";
  if (status === "starting") return "Starting";
  if (status === "error") return "Error";
  return "Stopped";
}

function DataReader() {
  const [selectedLogs, setSelectedLogs] = useState(channels.map(({ label }) => label));
  const [isRunning, setIsRunning] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [streamStatus, setStreamStatus] = useState({});
  const [channelConfig, setChannelConfig] = useState({});
  const [mode, setMode] = useState("");
  const [demoSenderRunning, setDemoSenderRunning] = useState(false);
  const [demoStats, setDemoStats] = useState(null);
  const [demoInterval, setDemoInterval] = useState(250);
  const [demoPayloadSize, setDemoPayloadSize] = useState(64);
  const [consoleChannels, setConsoleChannels] = useState([]);
  const [packets, setPackets] = useState({});
  const [droppedCounts, setDroppedCounts] = useState({});
  const [displayPaused, setDisplayPaused] = useState({});
  const [autoScroll, setAutoScroll] = useState({});
  const [search, setSearch] = useState({});
  const [expandedChannel, setExpandedChannel] = useState(null);
  const [completedChannels, setCompletedChannels] = useState([]);
  const [backendError, setBackendError] = useState("");
  const [notice, setNotice] = useState("");
  const [clock, setClock] = useState(Date.now());
  const errorTimer = useRef(null);
  const noticeTimer = useRef(null);
  const packetQueue = useRef(new Map());
  const pendingDroppedCounts = useRef(new Map());
  const pausedRef = useRef({});
  const autoScrollRef = useRef({});
  const consoleRefs = useRef({});
  const allSelected = selectedLogs.length === channels.length;
  const selectedIds = useMemo(
    () =>
      channels
        .filter(({ label }) => selectedLogs.includes(label))
        .map(({ id }) => id),
    [selectedLogs],
  );
  const [apiUrl, setApiUrl] = useState(
    window.electronAPI?.dataReaderApiUrl ||
      (window.electronAPI?.getDataReaderConfig ? "" : "http://127.0.0.1:47831"),
  );

  const showTemporaryError = (message) => {
    if (errorTimer.current) clearTimeout(errorTimer.current);
    setBackendError(message);
    errorTimer.current = setTimeout(() => {
      setBackendError("");
      errorTimer.current = null;
    }, ERROR_TIMEOUT);
  };

  const showNotice = (message) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = setTimeout(() => {
      setNotice("");
      noticeTimer.current = null;
    }, ERROR_TIMEOUT);
  };

  useEffect(
    () => () => {
      if (errorTimer.current) clearTimeout(errorTimer.current);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!window.electronAPI?.getDataReaderConfig) return undefined;
    let active = true;
    window.electronAPI
      .getDataReaderConfig()
      .then(({ apiUrl: configuredApiUrl }) => {
        if (active) setApiUrl(configuredApiUrl);
      })
      .catch((error) => {
        if (active) showTemporaryError(error.message);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!apiUrl) return undefined;
    let active = true;
    fetch(`${apiUrl}/api/data-reader/config`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Channel configuration is unavailable.");
        return result;
      })
      .then((result) => {
        if (!active) return;
        setMode(result.mode || "");
        setChannelConfig(
          Object.fromEntries((result.channels || []).map((item) => [item.id, item])),
        );
      })
      .catch((error) => {
        if (active) showTemporaryError(error.message);
      });

    const socket = new WebSocket(`${apiUrl.replace("http", "ws")}/ws`);
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === "packetBatch" && message.stream) {
          setStreamStatus((current) => ({
            ...current,
            [message.stream]: message,
          }));
          if (pausedRef.current[message.stream]) {
            pendingDroppedCounts.current.set(
              message.stream,
              (pendingDroppedCounts.current.get(message.stream) || 0) +
                message.packets.length,
            );
            return;
          }
          const queued = packetQueue.current.get(message.stream) || [];
          queued.push(...message.packets);
          if (queued.length > HISTORY_LIMIT) {
            const removed = queued.length - HISTORY_LIMIT;
            queued.splice(0, removed);
            pendingDroppedCounts.current.set(
              message.stream,
              (pendingDroppedCounts.current.get(message.stream) || 0) + removed,
            );
          }
          packetQueue.current.set(message.stream, queued);
        } else if (message.stream) {
          setStreamStatus((current) => ({
            ...current,
            [message.stream]: message,
          }));
          if (message.type === "receiverStopped" && message.files) {
            setCompletedChannels((current) =>
              current.includes(message.stream)
                ? current
                : [...current, message.stream],
            );
          }
        } else if (message.streams) {
          setStreamStatus((current) => ({ ...current, ...message.streams }));
          if (message.running !== undefined) setIsRunning(message.running);
        }
      } catch (error) {
        showTemporaryError(`Invalid backend status message: ${error.message}`);
      }
    };
    socket.onerror = () => showTemporaryError("Backend connection unavailable.");
    return () => {
      active = false;
      socket.close();
    };
  }, [apiUrl]);

  useEffect(() => {
    const timer = setInterval(() => {
      setClock(Date.now());
      const queuedPackets = new Map(packetQueue.current);
      const pendingDrops = new Map(pendingDroppedCounts.current);
      if (!queuedPackets.size && !pendingDrops.size) return;
      packetQueue.current.clear();
      pendingDroppedCounts.current.clear();
      if (queuedPackets.size) {
        setPackets((current) => {
          const next = { ...current };
          queuedPackets.forEach((batch, id) => {
            next[id] = [...(next[id] || []), ...batch].slice(-HISTORY_LIMIT);
          });
          return next;
        });
      }
      if (pendingDrops.size) {
        setDroppedCounts((current) => {
          const next = { ...current };
          pendingDrops.forEach((count, id) => {
            next[id] = (next[id] || 0) + count;
          });
          return next;
        });
      }
    }, 100);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    autoScrollRef.current = autoScroll;
  }, [autoScroll]);

  useEffect(() => {
    consoleChannels.forEach((id) => {
      if (autoScrollRef.current[id]) {
        const element = consoleRefs.current[id];
        if (element) element.scrollTop = element.scrollHeight;
      }
    });
  }, [packets, consoleChannels]);

  const toggleAll = () => {
    setSelectedLogs(allSelected ? [] : channels.map(({ label }) => label));
  };

  const toggleLog = (label) => {
    setSelectedLogs((current) =>
      current.includes(label)
        ? current.filter((selectedLog) => selectedLog !== label)
        : [...current, label],
    );
  };

  const startReader = async () => {
    setBackendError("");
    setNotice("");
    if (!apiUrl) {
      showTemporaryError("Backend configuration is not ready.");
      return;
    }
    if (!selectedIds.length) {
      showTemporaryError("Select at least one channel.");
      return;
    }
    setIsStarting(true);
    setConsoleChannels(selectedIds);
    setPackets({});
    setDroppedCounts({});
    setCompletedChannels([]);
    packetQueue.current.clear();
    pendingDroppedCounts.current.clear();
    try {
      const response = await fetch(`${apiUrl}/api/data-reader/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Application-Session": getApplicationSessionId() },
        body: JSON.stringify({ streams: selectedIds, format: "bin" }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Unable to start reader.");
      const statuses = Object.entries(result.streams || {});
      setStreamStatus((current) => ({
        ...current,
        ...Object.fromEntries(
          statuses.map(([id, value]) => [
            id,
            { ...current[id], ...value },
          ]),
        ),
      }));
      const activeIds = statuses
        .filter(([, value]) => ["starting", "waiting", "receiving"].includes(value.status))
        .map(([id]) => id);
      setIsRunning(activeIds.length > 0);
      const failedStream = statuses.find(([, value]) => value.status === "error");
      if (failedStream) showTemporaryError(failedStream[1].error);
      if (result.status === "error" && !failedStream)
        showTemporaryError("No selected channel could be started.");
    } catch (error) {
      showTemporaryError(error.message);
      setIsRunning(false);
    } finally {
      setIsStarting(false);
    }
  };

  const stopReader = async () => {
    setBackendError("");
    if (!apiUrl) {
      showTemporaryError("Backend configuration is not ready.");
      return;
    }
    try {
      const response = await fetch(`${apiUrl}/api/data-reader/stop`, {
        method: "POST",
        headers: { "X-Application-Session": getApplicationSessionId() },
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Unable to stop reader.");
      const stopped = Object.entries(result.streams || {});
      notifyWorkspaceChanged();
      setCompletedChannels((current) => [
        ...new Set([
          ...current,
          ...stopped.filter(([, value]) => value.files?.bin).map(([id]) => id),
        ]),
      ]);
      setStreamStatus((current) => ({
        ...current,
        ...Object.fromEntries(
          stopped.map(([id, value]) => [
            id,
            { ...current[id], ...value, status: "stopped" },
          ]),
        ),
      }));
      setIsRunning(false);
      setDemoSenderRunning(false);
      showNotice("Reader stopped. Channel recordings are ready to save.");
    } catch (error) {
      showTemporaryError(error.message);
    }
  };

  const saveChannel = async (id, format) => {
    try {
      if (!window.electronAPI?.saveDataReaderFile)
        throw new Error("Native save dialog is available in the desktop app.");
      const result = await window.electronAPI.saveDataReaderFile({
        stream: id,
        format,
      });
      if (!result.canceled) showNotice(`Saved recording: ${result.path}`);
    } catch (error) {
      showTemporaryError(error.message);
    }
  };

  const saveAll = async () => {
    const availableIds = selectedIds.filter((id) => completedChannels.includes(id));
    if (!availableIds.length) {
      showTemporaryError("Stop a recording before saving channel data.");
      return;
    }
    try {
      if (!window.electronAPI?.saveAllDataReaderFiles)
        throw new Error("Native folder picker is available in the desktop app.");
      const result = await window.electronAPI.saveAllDataReaderFiles(availableIds);
      if (!result.canceled)
        showNotice(`Saved ${result.paths.length} channel files to the selected folder.`);
    } catch (error) {
      showTemporaryError(error.message);
    }
  };

  useEffect(() => {
    if (!demoSenderRunning || !apiUrl) {
      setDemoStats(null);
      return undefined;
    }
    const poll = () =>
      fetch(`${apiUrl}/api/data-reader/status`)
        .then((response) => response.json())
        .then((status) => setDemoStats(status.demoSender))
        .catch(() => {});
    poll();
    const timer = setInterval(poll, 1000);
    return () => clearInterval(timer);
  }, [demoSenderRunning, apiUrl]);

  const postJson = async (route, body) => {
    const response = await fetch(`${apiUrl}/api/data-reader/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Application-Session": getApplicationSessionId() },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Backend request failed.");
    return result;
  };

  const stopChannel = async (id) => {
    try {
      const result = await postJson("stop", { streams: [id] });
      const value = result.streams?.[id];
      if (value?.files?.bin)
        setCompletedChannels((current) => [...new Set([...current, id])]);
      setStreamStatus((current) => ({
        ...current,
        [id]: { ...current[id], ...value, status: "stopped" },
      }));
      const remaining = consoleChannels.filter(
        (other) => other !== id && ["starting", "waiting", "receiving"].includes(streamStatus[other]?.status),
      );
      setIsRunning(remaining.length > 0);
      showNotice(`${channels.find((item) => item.id === id)?.label || id} stopped; other channels continue.`);
    } catch (error) {
      showTemporaryError(error.message);
    }
  };

  const toggleDemoSender = async () => {
    try {
      if (demoSenderRunning) {
        await postJson("demo-sender/stop", {});
        setDemoSenderRunning(false);
        showNotice("Demo sender stopped.");
        return;
      }
      const result = await postJson("demo-sender/start", {
        streams: selectedIds,
        intervalMs: Number(demoInterval),
        payloadSize: Number(demoPayloadSize),
      });
      const values = Object.values(result.streams || {});
      const failed = values.find((value) => value.status === "error");
      if (failed) showTemporaryError(failed.error);
      if (!values.some((value) => value.status === "running")) return;
      setDemoSenderRunning(true);
      if (!failed) showNotice("Demo sender started: packets are DEMO test data, not Radar core traffic.");
    } catch (error) {
      showTemporaryError(error.message);
    }
  };

  const setConsoleFlag = (setter, id, value) =>
    setter((current) => ({ ...current, [id]: value }));

  const togglePause = (id) => {
    const nextPaused = !displayPaused[id];
    pausedRef.current = { ...pausedRef.current, [id]: nextPaused };
    if (nextPaused) {
      const queued = packetQueue.current.get(id);
      if (queued?.length) {
        packetQueue.current.delete(id);
        pendingDroppedCounts.current.set(
          id,
          (pendingDroppedCounts.current.get(id) || 0) + queued.length,
        );
      }
    }
    setConsoleFlag(setDisplayPaused, id, nextPaused);
  };

  return (
    <div className="data-reader-page min-h-[calc(100vh-10rem)] py-8">
      <section className="dashboard-section section-accent-blue data-reader-card mx-auto w-full max-w-[1440px] overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_24px_60px_rgba(15,23,42,0.12)]">
        <div className="dashboard-section-heading relative overflow-hidden px-6 py-7 sm:px-10">
          <div className="absolute -right-16 -top-24 h-64 w-64 rounded-full border-[24px] border-blue-400/10" />
          <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div>
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.28em] text-blue-700">
                <Radio className="h-4 w-4" />
                Data Reader
              </div>
              <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
                Multicast data monitoring
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                Select configured channels to receive and record live UDP multicast packets.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {mode && (
                <span
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${mode === "DEMO" ? "border-amber-300 bg-amber-50 text-amber-800" : "border-emerald-300 bg-emerald-50 text-emerald-800"}`}
                  title={mode === "DEMO" ? "Dummy multicast addresses; not real Radar core traffic" : "Live Radar core multicast configuration"}>
                  Mode: {mode}
                </span>
              )}
              <div className="flex items-center gap-2 rounded-full border border-blue-200 bg-white/80 px-4 py-2 text-sm text-slate-700">
                <span
                  className={`h-2 w-2 rounded-full ${isRunning ? "animate-pulse bg-emerald-500" : "bg-slate-400"}`}
                />
                {isRunning ? "Live capture" : "Standby"}
              </div>
            </div>
          </div>
        </div>

        <div className="data-reader-content space-y-7 p-5 sm:p-8">
          <section>
            <div className="mb-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Channels</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Only selected channels start listeners. Multicast group, port and interface come from config/multicast-config.json ({mode || "…"} mode).
                </p>
              </div>
              <label className={`data-reader-select-all flex items-center gap-3 text-sm font-semibold text-slate-700 ${isRunning ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAll}
                  disabled={isRunning}
                  className="peer sr-only"
                />
                <span className="flex h-5 w-5 items-center justify-center rounded border border-slate-300 text-white transition-colors peer-checked:border-cyan-600 peer-checked:bg-cyan-600">
                  {allSelected && <Check className="h-3.5 w-3.5" />}
                </span>
                Select all channels
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {channels.map(({ id, label }, index) => {
                const isSelected = selectedLogs.includes(label);
                const config = channelConfig[id];
                const status = streamStatus[id]?.status || "stopped";
                return (
                  <label
                    key={id}
                    className={`data-reader-channel group flex min-w-0 items-start gap-3 rounded-2xl border p-4 transition-all ${
                      isSelected
                        ? "data-reader-channel-selected border-cyan-200 bg-cyan-50/70 shadow-sm"
                        : "border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-white"
                    } ${isRunning ? "cursor-not-allowed opacity-80" : "cursor-pointer"}`}>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={isRunning}
                      onChange={() => toggleLog(label)}
                      className="peer sr-only"
                    />
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${isSelected ? "border-cyan-600 bg-cyan-600 text-white" : "border-slate-300 bg-white text-transparent"}`}>
                      <Check className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-3">
                        <span className={`text-sm font-semibold leading-5 ${isSelected ? "text-slate-900" : "text-slate-600"}`}>
                          <span className="mr-2 text-xs font-bold text-slate-400">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          {label}
                        </span>
                        <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${status === "receiving" ? "bg-emerald-100 text-emerald-800" : status === "error" ? "bg-rose-100 text-rose-800" : status === "waiting" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-500"}`}>
                          {listenerStatusLabel(status, displayPaused[id])}
                        </span>
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {config ? `${config.source} → ${config.destination}` : ""}
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {config?.multicastAddress
                          ? `${config.multicastAddress}:${config.port || "?"}${config.interfaceAddress ? ` · interface ${config.interfaceAddress}` : ""}`
                          : "Multicast IP/port not configured"}
                      </span>
                      <span className={`mt-1 block text-xs font-medium ${config?.configurationError ? "text-rose-700" : "text-emerald-700"}`}>
                        {config
                          ? config.configurationError
                            ? `Config error: ${config.configurationError}`
                            : `Config valid (${config.mode})`
                          : "Loading multicast configuration…"}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </section>

          <div className="flex flex-col gap-4 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              {selectedLogs.length} of {channels.length} channels selected
              {isRunning && ` · ${consoleChannels.length} listener(s) started`}
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={stopReader}
                disabled={!isRunning}
                className="data-reader-stop inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none">
                <CircleStop className="h-4 w-4" />
                Stop reader
              </button>
              <button
                type="button"
                onClick={startReader}
                disabled={selectedLogs.length === 0 || isRunning || isStarting}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-cyan-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-cyan-600/20 transition-colors hover:bg-cyan-700 focus:outline-none focus:ring-2 focus:ring-cyan-300 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none sm:flex-none">
                <Play className="h-4 w-4 fill-current" />
                {isStarting ? "Starting…" : "Start reader"}
              </button>
              <button
                type="button"
                onClick={saveAll}
                disabled={isRunning || !selectedIds.some((id) => completedChannels.includes(id))}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none">
                <Download className="h-4 w-4" />
                Save all
              </button>
            </div>
          </div>

          {mode === "DEMO" && (
            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-xs text-slate-700">
              <span className="font-semibold text-amber-800">DEMO sender (test data only)</span>
              <label className="flex items-center gap-2">
                Interval (ms)
                <input
                  type="number"
                  min="10"
                  max="60000"
                  value={demoInterval}
                  disabled={demoSenderRunning}
                  onChange={(event) => setDemoInterval(event.target.value)}
                  className="w-20 rounded-lg border border-slate-200 px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-2">
                Payload (bytes)
                <input
                  type="number"
                  min="48"
                  max="1400"
                  value={demoPayloadSize}
                  disabled={demoSenderRunning}
                  onChange={(event) => setDemoPayloadSize(event.target.value)}
                  className="w-20 rounded-lg border border-slate-200 px-2 py-1"
                />
              </label>
              <button
                type="button"
                onClick={toggleDemoSender}
                disabled={!demoSenderRunning && (!isRunning || !selectedIds.length)}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50">
                {demoSenderRunning ? "Stop demo sender" : "Start demo sender"}
              </button>
              <span>Sender status: <b>{demoSenderRunning ? "Running" : "Stopped"}</b></span>
              <span>Packets sent: <b>{demoStats?.totalPacketsSent ?? 0}</b></span>
              <span>Sender rate: <b>{demoStats?.totalPacketsPerSecond ?? 0} pkt/s</b></span>
            </div>
          )}

          {backendError && (
            <p className="data-reader-error rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
              {backendError}
            </p>
          )}
          {notice && (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
              {notice}
            </p>
          )}

          {!!consoleChannels.length && (
            <section aria-label="Live channel consoles">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Live monitoring consoles</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Recording continues while a console display is paused or cleared.
                  </p>
                </div>
                {!isRunning && completedChannels.length > 0 && (
                  <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                    Recordings ready · TXT / CSV / JSON / raw BIN
                  </span>
                )}
              </div>
              <div className="grid gap-5 xl:grid-cols-2">
                {consoleChannels.map((id) => {
                  const channel = channels.find((item) => item.id === id);
                  const status = streamStatus[id] || {};
                  const config = channelConfig[id];
                  const isExpanded = expandedChannel === id;
                  const displayedPackets = packets[id] || [];
                  const query = (search[id] || "").trim().toLowerCase();
                  const matchingPackets = query
                    ? displayedPackets.filter((packet) =>
                        [
                          packet.timestamp,
                          packet.sourceIp,
                          packet.sourcePort,
                          packet.destinationIp,
                          packet.destinationPort,
                          packet.sequenceNumber,
                          packet.rawHex,
                          packet.status,
                          packet.decodedMessage,
                          packet.channel,
                        ]
                          .filter(Boolean)
                          .join(" ")
                          .toLowerCase()
                          .includes(query),
                      )
                    : displayedPackets;
                  const saved = completedChannels.includes(id);
                  return (
                    <article
                      key={id}
                      className={`data-reader-console dashboard-subsection min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white ${isExpanded ? "fixed inset-3 z-50 flex flex-col shadow-2xl" : ""}`}>
                      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-semibold text-slate-900">{channel?.label || id}</h3>
                            <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${status.status === "receiving" ? "bg-emerald-100 text-emerald-800" : status.status === "error" ? "bg-rose-100 text-rose-800" : status.status === "waiting" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                              {listenerStatusLabel(status.status, displayPaused[id])}
                            </span>
                          </div>
                          <p className="mt-1 break-all text-xs text-slate-500">
                            {config?.multicastAddress
                              ? `Multicast ${config.multicastAddress}:${config.port || "?"}`
                              : config?.configurationError || "Multicast configuration unavailable"}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => stopChannel(id)}
                            disabled={!["starting", "waiting", "receiving"].includes(status.status)}
                            title="Stop this channel"
                            className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                            aria-label="Stop this channel">
                            <CircleStop className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => togglePause(id)}
                            title={displayPaused[id] ? "Resume display" : "Pause display"}
                            className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                            aria-label={displayPaused[id] ? "Resume console display" : "Pause console display"}>
                            {displayPaused[id] ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPackets((current) => ({ ...current, [id]: [] }));
                              setDroppedCounts((current) => ({ ...current, [id]: 0 }));
                              packetQueue.current.delete(id);
                              pendingDroppedCounts.current.delete(id);
                            }}
                            title="Clear console view"
                            className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                            aria-label="Clear console view">
                            <Trash2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConsoleFlag(setAutoScroll, id, !autoScroll[id])}
                            title={`Auto-scroll ${autoScroll[id] ? "on" : "off"}`}
                            aria-pressed={Boolean(autoScroll[id])}
                            className={`rounded-lg border p-2 ${autoScroll[id] ? "border-cyan-200 bg-cyan-50 text-cyan-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                            aria-label={`Turn auto-scroll ${autoScroll[id] ? "off" : "on"}`}>
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedChannel(isExpanded ? null : id)}
                            title={isExpanded ? "Exit full screen" : "Expand console"}
                            className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                            aria-label={isExpanded ? "Exit expanded console" : "Expand console"}>
                            {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                          </button>
                        </div>
                      </header>

                      <div className="grid grid-cols-2 gap-3 px-4 py-3 text-xs sm:grid-cols-4">
                        <div><p className="text-slate-500">Packets</p><p className="mt-1 font-semibold text-slate-900">{status.packetCount || 0}</p></div>
                        <div><p className="text-slate-500">Total bytes</p><p className="mt-1 font-semibold text-slate-900">{formatBytes(status.bytes || 0)}</p></div>
                        <div><p className="text-slate-500">Packet rate</p><p className="mt-1 font-semibold text-slate-900">{status.packetsPerSecond || 0} pkt/s</p></div>
                        <div><p className="text-slate-500">Average size</p><p className="mt-1 font-semibold text-slate-900">{formatBytes(status.averagePacketSize || 0)}</p></div>
                        <div className="col-span-2 sm:col-span-4">
                          <p className="text-slate-500">Last packet (UTC)</p>
                          <p className="mt-1 font-mono text-slate-700">{status.lastPacketTime || "No packets received"}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 px-4 py-2">
                        <label className="relative min-w-[180px] flex-1">
                          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                          <input
                            type="search"
                            value={search[id] || ""}
                            onChange={(event) => setConsoleFlag(setSearch, id, event.target.value)}
                            placeholder="Search displayed packets"
                            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                            aria-label={`Search packets in ${channel?.label || id}`}
                          />
                        </label>
                        <span className="text-xs text-slate-500">
                          {displayPaused[id] ? "Display paused" : "Display live"} · {matchingPackets.length} shown
                        </span>
                      </div>

                      {droppedCounts[id] > 0 && (
                        <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
                          {droppedCounts[id]} packets are not in this console view (paused or display history limit); full recording remains saved.
                        </p>
                      )}
                      {status.error && (
                        <p className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">
                          {status.error}
                        </p>
                      )}

                      <div
                        ref={(element) => { consoleRefs.current[id] = element; }}
                        className={`data-reader-packet-list min-h-44 flex-1 overflow-auto bg-slate-950 p-3 font-mono text-[11px] text-slate-200 ${isExpanded ? "min-h-0" : "max-h-[420px]"}`}>
                        {!matchingPackets.length ? (
                          <p className="py-8 text-center text-slate-500">
                            {status.status === "error"
                              ? "Listener failed; see channel status above."
                              : query
                                ? "No displayed packets match this search."
                                : "Waiting for multicast packets…"}
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {matchingPackets.map((packet, index) => (
                              <div key={`${packet.timestamp}-${index}`} className="border-b border-slate-800 pb-3 last:border-0">
                                <div className="flex flex-wrap gap-x-3 gap-y-1 text-slate-400">
                                  <span>{packet.timestamp}</span>
                                  <span>{packet.sourceIp || "source unavailable"}:{packet.sourcePort ?? "?"}</span>
                                  <span>→ {packet.destinationIp || "destination unavailable"}:{packet.destinationPort ?? "?"}</span>
                                  {packet.sequenceNumber != null && <span>Seq {packet.sequenceNumber}</span>}
                                  <span>{packet.packetSizeBytes} bytes</span>
                                  <span className="text-amber-300">{packet.status}</span>
                                  {packet.demo && <span className="text-amber-300">DEMO DATA (not Radar traffic)</span>}
                                </div>
                                {packet.decodedMessage && <p className="mt-1 text-emerald-300">{packet.decodedMessage}</p>}
                                <p className="mt-1 break-all text-cyan-100">
                                  {packet.rawHex || "(empty packet)"}
                                  {packet.displayTruncated && <span className="ml-2 text-amber-300">[preview truncated; full packet recorded]</span>}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <footer className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                        <span className="text-xs text-slate-500">
                          Recording duration: {status.startTime ? `${Math.max(0, Math.floor((clock - Date.parse(status.startTime)) / 1000))} s` : "—"}
                        </span>
                        {saved ? (
                          <div className="flex flex-wrap gap-2">
                            {["txt", "csv", "json", "bin"].map((format) => (
                              <button
                                key={format}
                                type="button"
                                onClick={() => saveChannel(id, format)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold uppercase text-slate-700 hover:bg-slate-50">
                                <FileText className="h-3.5 w-3.5" />
                                {format}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">
                            {isRunning ? "Recording packets" : "No saved recording for this session"}
                          </span>
                        )}
                      </footer>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </section>
    </div>
  );
}

export default DataReader;
