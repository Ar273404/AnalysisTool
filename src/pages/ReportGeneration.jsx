import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { subscribeWorkspaceChanges } from "../services/applicationSession";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  Eye,
  FileText,
  FolderOpen,
  LoaderCircle,
  Presentation,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  getReportApiUrl,
  reportApi,
} from "../services/reportWorkspaceClient";

const modules = [
  { id: "analysis-tools", label: "Analysis Tools", accent: "blue" },
  { id: "data-reader", label: "Data Reader", accent: "cyan" },
  { id: "utility-tool", label: "Utility Tool", accent: "violet" },
];

const sectionOptions = [
  "Cover Page",
  "Executive Summary",
  "Report Overview",
  "Analysis Tools Results",
  "GPS Analysis",
  "Radar Track Analysis",
  "Combined GPS and Radar Analysis",
  "Data Reader Results",
  "Channel-wise Monitoring Details",
  "Utility Tool Results",
  "Dwell Monitoring Details",
  "Tables and Statistics",
  "Observations",
  "Conclusion",
  "Appendix",
];

const initialForm = {
  title: "Engineering Analysis Report",
  date: new Date().toISOString().slice(0, 10),
  author: "",
  organization: "",
  description: "",
  format: "pdf",
  includeLogo: true,
  includeBelLogo: true,
  includeDrdoLogo: true,
  includeToc: true,
  includeExecutiveSummary: true,
};

function formatDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function moduleLabel(id) {
  return modules.find((item) => item.id === id)?.label || id;
}

function ReportGeneration() {
  const [form, setForm] = useState(initialForm);
  const [selectedModules, setSelectedModules] = useState([]);
  const [selectedSections, setSelectedSections] = useState(sectionOptions);
  const [operations, setOperations] = useState([]);
  const [selectedOperations, setSelectedOperations] = useState([]);
  const [plotSelections, setPlotSelections] = useState({});
  const [plotDescriptions, setPlotDescriptions] = useState({});
  const [history, setHistory] = useState([]);
  const [historyDetails, setHistoryDetails] = useState(null);
  const [lastReport, setLastReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeTab, setActiveTab] = useState("configure");
  const refreshSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    setLoading(true);
    setError("");
    try {
      const [savedOperations, savedReports] = await Promise.all([
        reportApi("/api/report-workspace/operations"),
        reportApi("/api/report-workspace/reports"),
      ]);
      if (sequence !== refreshSequence.current) return;
      setOperations(savedOperations);
      setHistory(savedReports);
      setSelectedOperations((current) =>
        current.filter((id) => savedOperations.some((operation) => operation.id === id)),
      );
    } catch (requestError) {
      if (sequence === refreshSequence.current) setError(requestError.message);
    } finally {
      if (sequence === refreshSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => subscribeWorkspaceChanges(refresh), [refresh]);

  const visibleOperations = useMemo(
    () => operations.filter((operation) => selectedModules.includes(operation.module)),
    [operations, selectedModules],
  );
  const selectedOperationRecords = useMemo(
    () => operations.filter((operation) => selectedOperations.includes(operation.id)),
    [operations, selectedOperations],
  );
  const savedPlots = useMemo(() => operations
    .filter((operation) => operation.module === "analysis-tools")
    .flatMap((operation) => (operation.plots || [])
      .filter((plot) => plot.imageName)
      .map((plot) => ({ operation, plot }))), [operations]);
  const groupedOperations = useMemo(() => {
    return visibleOperations.reduce((groups, operation) => {
      const sessionId = operation.sessionId || "Unassigned session";
      if (!groups[sessionId]) groups[sessionId] = [];
      groups[sessionId].push(operation);
      return groups;
    }, {});
  }, [visibleOperations]);
  const applicableSections = sectionOptions.filter((section) => {
    if (
      [
        "Cover Page",
        "Executive Summary",
        "Report Overview",
        "Tables and Statistics",
        "Observations",
        "Conclusion",
        "Appendix",
      ].includes(section)
    ) {
      return true;
    }
    if (
      [
        "Analysis Tools Results",
        "GPS Analysis",
        "Radar Track Analysis",
        "Combined GPS and Radar Analysis",
      ].includes(section)
    ) {
      return selectedModules.includes("analysis-tools");
    }
    if (
      ["Data Reader Results", "Channel-wise Monitoring Details"].includes(section)
    ) {
      return selectedModules.includes("data-reader");
    }
    if (["Utility Tool Results", "Dwell Monitoring Details"].includes(section)) {
      return selectedModules.includes("utility-tool");
    }
    return false;
  });

  const changeForm = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
  };
  const toggleModule = (moduleId) => {
    const next = selectedModules.includes(moduleId)
      ? selectedModules.filter((item) => item !== moduleId)
      : [...selectedModules, moduleId];
    setSelectedModules(next);
    setSelectedOperations((selected) =>
      selected.filter((id) =>
        operations.some(
          (operation) => operation.id === id && next.includes(operation.module),
        ),
      ),
    );
  };
  const toggleOperation = (operationId) => {
    const operation = operations.find((item) => item.id === operationId);
    if (!selectedOperations.includes(operationId)) {
      setPlotSelections((current) => ({ ...current, [operationId]: (operation?.plots || []).filter((plot) => plot.imageName && !plot.imageError).map((plot) => plot.id) }));
    }
    setSelectedOperations((current) =>
      current.includes(operationId)
        ? current.filter((item) => item !== operationId)
        : [...current, operationId],
    );
  };
  const toggleSection = (section) => {
    setSelectedSections((current) =>
      current.includes(section)
        ? current.filter((item) => item !== section)
        : [...current, section],
    );
  };
  const selectSession = (sessionOperations, checked) => {
    const ids = sessionOperations.map((operation) => operation.id);
    setSelectedOperations((current) =>
      checked
        ? [...new Set([...current, ...ids])]
        : current.filter((id) => !ids.includes(id)),
    );
    if (checked) {
      setPlotSelections((current) => {
        const next = { ...current };
        sessionOperations.forEach((operation) => {
          if (!selectedOperations.includes(operation.id)) next[operation.id] = (operation.plots || []).filter((plot) => plot.imageName && !plot.imageError).map((plot) => plot.id);
        });
        return next;
      });
    }
  };
  const togglePlot = (operationId, plotId) => {
    setPlotSelections((current) => {
      const selected = current[operationId] || [];
      return { ...current, [operationId]: selected.includes(plotId) ? selected.filter((id) => id !== plotId) : [...selected, plotId] };
    });
  };
  const toggleGalleryPlot = (operation, plot) => {
    if (!selectedOperations.includes(operation.id)) {
      setSelectedModules((current) => [...new Set([...current, operation.module])]);
      setSelectedOperations((current) => [...new Set([...current, operation.id])]);
      setPlotSelections((current) => ({ ...current, [operation.id]: [plot.id] }));
      return;
    }
    togglePlot(operation.id, plot.id);
  };
  const selectAllSavedPlots = () => {
    setSelectedModules((current) => [...new Set([...current, "analysis-tools"])]);
    setSelectedOperations((current) => [...new Set([...current, ...savedPlots.map(({ operation }) => operation.id)])]);
    setPlotSelections((current) => {
      const next = { ...current };
      const initialized = new Set();
      for (const { operation, plot } of savedPlots) {
        if (!selectedOperations.includes(operation.id) && !initialized.has(operation.id)) next[operation.id] = [];
        initialized.add(operation.id);
        next[operation.id] = [...new Set([...(next[operation.id] || []), plot.id])];
      }
      return next;
    });
  };
  const clearPlotSelection = () => {
    setPlotSelections({});
  };

  const requestPayload = () => ({
    operationIds: selectedOperations,
    plotSelections,
    plotDescriptions,
    configuration: {
      ...form,
      sections: selectedSections,
    },
  });

  const handleGenerate = async () => {
    if (!selectedOperations.length) {
      setError("Select at least one saved operation before generating a report.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    setLastReport(null);
    try {
      const payload = requestPayload();
      const validated = await reportApi("/api/report-workspace/preview", {
        method: "POST", body: JSON.stringify(payload),
      });
      const missing = validated.operations.flatMap((operation) => (operation.plots || []).filter((plot) => plot.imageError));
      if (missing.length) throw new Error(missing.map((plot) => plot.imageError).join(" "));
      const report = await reportApi("/api/report-workspace/reports", {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          imageVersions: Object.fromEntries(validated.operations.map((operation) => [
            operation.id,
            Object.fromEntries((operation.plots || []).map((plot) => [plot.id, plot.imageName])),
          ])),
        }),
      });
      setHistory((current) => [report, ...current.filter((item) => item.id !== report.id)]);
      setLastReport(report);
      setNotice([
        `${report.outputName} generated successfully.`,
        ...(report.warnings || []),
        `Location relative to report workspace: ${report.location}`,
      ].join(" "));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const openReport = async (report, folder = false) => {
    if (folder && window.electronAPI?.openReportFolder) {
      await window.electronAPI.openReportFolder(report.id);
      return;
    }
    if (!folder && window.electronAPI?.openReport) {
      await window.electronAPI.openReport(report.id);
      return;
    }
    const apiUrl = await getReportApiUrl();
    window.open(`${apiUrl}/api/report-workspace/reports/${report.id}/download`, "_blank", "noopener");
  };

  const handleDelete = async (report) => {
    if (!window.confirm(`Delete "${report.name}"? Original source data will remain untouched.`)) {
      return;
    }
    setError("");
    try {
      await reportApi(`/api/report-workspace/reports/${report.id}`, { method: "DELETE" });
      setHistory((current) => current.filter((item) => item.id !== report.id));
      setLastReport((current) => current?.id === report.id ? null : current);
      setHistoryDetails((current) => current?.id === report.id ? null : current);
      setNotice("Generated report deleted. Source sessions were not changed.");
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const showHistoryDetails = async (report) => {
    if (historyDetails?.id === report.id) {
      setHistoryDetails(null);
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = await reportApi(`/api/report-workspace/reports/${report.id}/preview`, {
        method: "POST",
      });
      setHistoryDetails({ ...result, id: report.id });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const regenerateReport = async (report) => {
    setError("");
    setBusy(true);
    try {
      const generated = await reportApi(`/api/report-workspace/reports/${report.id}/regenerate`, { method: "POST" });
      setHistory((current) => [generated, ...current.filter((item) => item.id !== generated.id)]);
      setNotice(`${generated.outputName} regenerated from saved report sources.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const openWorkspace = async () => {
    try {
      if (!window.electronAPI?.openReportWorkspace) {
        throw new Error("Open Workspace is available in the desktop application.");
      }
      await window.electronAPI.openReportWorkspace();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const handleReset = () => {
    setForm({ ...initialForm, date: new Date().toISOString().slice(0, 10) });
    setSelectedModules([]);
    setSelectedOperations([]);
    setPlotSelections({});
    setPlotDescriptions({});
    setSelectedSections(sectionOptions);
    setLastReport(null);
    setError("");
    setNotice("");
  };

  const selectedPlotCount = selectedOperationRecords.reduce((count, operation) => {
    return count + (plotSelections[operation.id]?.length || 0);
  }, 0);
  const selectedPlotRecords = selectedOperationRecords.flatMap((operation) =>
    (operation.plots || []).filter((plot) => (plotSelections[operation.id] || []).includes(plot.id)));
  const selectedTracks = new Set(selectedPlotRecords.flatMap((plot) => plot.tracks || []));
  const knownRecordCounts = selectedPlotRecords.filter((plot) => Number.isInteger(plot.recordCount));
  const selectedRecordCount = knownRecordCounts.reduce((sum, plot) => sum + plot.recordCount, 0);
  const sourceFiles = [...new Set(selectedOperationRecords.flatMap((operation) => operation.inputFiles || []))];

  return (
    <div className="space-y-5">
      <section className="dashboard-section section-accent-cyan overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-panel dark:border-slate-800 dark:bg-slate-950">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-gradient-to-r from-slate-50 to-white px-6 py-5 dark:border-slate-800 dark:from-slate-900 dark:to-slate-950">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-100 text-cyan-800 dark:bg-cyan-400/10 dark:text-cyan-300">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-cyan-700 dark:text-cyan-300">
                Report Workspace
              </p>
              <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">
                Report Generation
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Local workspace · {operations.length} saved operations
          </div>
        </header>

        <nav className="flex gap-2 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          {[
            ["configure", "Build report"],
            ["history", `Report history (${history.length})`],
          ].map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                activeTab === tab
                  ? "bg-slate-900 text-white dark:bg-cyan-400 dark:text-slate-950"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}>
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={openWorkspace}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            <FolderOpen className="h-4 w-4" />
            Open workspace
          </button>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="ml-auto inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </nav>

        {(error || notice) && (
          <div
            role={error ? "alert" : "status"}
            className={`mx-5 mt-4 flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
              error
                ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
                : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
            }`}>
            {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{error || notice}</span>
          </div>
        )}

        {activeTab === "configure" ? (
          <div>
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Build Report</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Configure report metadata, select source data, and generate professional PDF or PowerPoint documents.</p>
            </div>
            <div className="grid items-start gap-5 p-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.8fr)]">
            <div className="space-y-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900/60 shadow-sm">
                <div className="mb-6 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Report Configuration</h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Set report metadata and export format.</p>
                  </div>
                  <select
                    value={form.format}
                    onChange={(event) => changeForm("format", event.target.value)}
                    aria-label="Report format"
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
                    <option value="pdf">PDF</option>
                    <option value="pptx">PowerPoint</option>
                  </select>
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <label className="space-y-2">
                    <span className="block text-sm font-semibold text-slate-700 dark:text-slate-300">Report Title</span>
                    <input
                      type="text"
                      value={form.title}
                      onChange={(event) => changeForm("title", event.target.value)}
                      placeholder="Enter report title"
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="block text-sm font-semibold text-slate-700 dark:text-slate-300">Prepared By</span>
                    <input
                      type="text"
                      value={form.author}
                      onChange={(event) => changeForm("author", event.target.value)}
                      placeholder="Engineer or analyst name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="block text-sm font-semibold text-slate-700 dark:text-slate-300">Report Date</span>
                    <input
                      type="date"
                      value={form.date}
                      onChange={(event) => changeForm("date", event.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="block text-sm font-semibold text-slate-700 dark:text-slate-300">Organization / Department</span>
                    <input
                      type="text"
                      value={form.organization}
                      onChange={(event) => changeForm("organization", event.target.value)}
                      placeholder="Organization name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-2 sm:col-span-2">
                    <span className="block text-sm font-semibold text-slate-700 dark:text-slate-300">Description (Optional)</span>
                    <textarea
                      value={form.description}
                      onChange={(event) => changeForm("description", event.target.value)}
                      placeholder="Add any additional details about this report..."
                      rows={3}
                      className="w-full resize-y rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </label>
                </div>
                <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-700">
                  <h3 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">Report Options</h3>
                  <div className="space-y-3">
                    {[
                      ["includeToc", "Include Table of Contents"],
                      ["includeExecutiveSummary", "Include Executive Summary"],
                      ["includeLogo", "Include Logo"],
                    ].map(([key, label]) => (
                      <label key={key} className="flex items-center gap-3 rounded-lg border border-transparent p-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form[key]}
                          onChange={(event) => changeForm(key, event.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-cyan-600 focus:ring-cyan-500 dark:border-slate-600"
                        />
                        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</span>
                      </label>
                    ))}
                  </div>
                  {form.includeLogo && (
                    <div className="mt-4 pl-7 space-y-3 border-l-2 border-cyan-200 dark:border-cyan-800">
                      {[
                        ["includeBelLogo", "BEL Logo"],
                        ["includeDrdoLogo", "DRDO Logo"]
                      ].map(([key, label]) => (
                        <label key={key} className="flex items-center gap-3 rounded-lg border border-transparent p-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form[key]}
                            onChange={(event) => changeForm(key, event.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-cyan-600 focus:ring-cyan-500 dark:border-slate-600"
                          />
                          <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</span>
                        </label>
                      ))}
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Default BEL and DRDO logos are used. Local paths can be overridden in environment configuration.</p>
                    </div>
                  )}
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900/60 shadow-sm">
                <div className="mb-6">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Source Modules</h2>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Select modules to include. Only operations from selected modules will be available for inclusion in your report.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  {modules.map((module) => {
                    const checked = selectedModules.includes(module.id);
                    const count = operations.filter((operation) => operation.module === module.id).length;
                    return (
                      <label key={module.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border-2 p-4 transition-all ${
                        checked
                          ? "border-cyan-400 bg-cyan-50 dark:border-cyan-500 dark:bg-cyan-950/30"
                          : "border-slate-200 bg-white hover:border-cyan-200 dark:border-slate-700 dark:bg-slate-900/40 dark:hover:border-slate-600"
                      }`}>
                        <span className="flex items-center gap-3 text-sm font-semibold text-slate-800 dark:text-slate-100">
                          <input type="checkbox" checked={checked} onChange={() => toggleModule(module.id)} className="h-4 w-4 rounded accent-cyan-600 dark:accent-cyan-500" />
                          {module.label}
                        </span>
                        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          checked
                            ? "bg-cyan-200 text-cyan-800 dark:bg-cyan-800 dark:text-cyan-100"
                            : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                        }`}>{count}</span>
                      </label>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900/60 shadow-sm">
                <div className="mb-6 flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Saved Sessions and Operations</h2>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Select an entire session or individual operations to include in your report.</p>
                  </div>
                  <span className="rounded-full bg-cyan-100 px-4 py-2 text-sm font-semibold text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-200">{selectedOperations.length} selected</span>
                </div>
                {!loading && operations.length === 0 ? (
                  <div className="rounded-xl border-2 border-dashed border-slate-300 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">No operations available. Start a new analysis to generate report data.</div>
                ) : !selectedModules.length ? (
                  <div className="rounded-xl border-2 border-dashed border-slate-300 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">Select one or more modules above to browse available operations.</div>
                ) : loading ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading operations…</div>
                ) : !visibleOperations.length ? (
                  <div className="rounded-xl border-2 border-dashed border-slate-300 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">No saved operations available for the selected modules.</div>
                ) : (
                  <div className="max-h-[500px] space-y-3 overflow-y-auto pr-2">
                    {Object.entries(groupedOperations).map(([sessionId, sessionOperations]) => {
                      const allChecked = sessionOperations.every((operation) => selectedOperations.includes(operation.id));
                      return (
                        <details key={sessionId} open className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                          <summary className="flex cursor-pointer list-none items-center gap-3 bg-slate-50 px-4 py-3 hover:bg-slate-100 dark:bg-slate-800/60 dark:hover:bg-slate-800">
                            <input type="checkbox" checked={allChecked} onChange={(event) => selectSession(sessionOperations, event.target.checked)} onClick={(event) => event.stopPropagation()} className="h-4 w-4 accent-cyan-600" aria-label={`Select all in ${sessionId}`} />
                            <span className="min-w-0 flex-1 truncate font-semibold text-slate-800 dark:text-slate-100">{sessionId}</span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">{sessionOperations.length} operations</span>
                            <ChevronDown className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                          </summary>
                          <div className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-950/40">
                            {sessionOperations.map((operation) => (
                              <div key={operation.id} className="px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                <label className="flex cursor-pointer items-start gap-3">
                                  <input type="checkbox" checked={selectedOperations.includes(operation.id)} onChange={() => toggleOperation(operation.id)} className="mt-1 h-4 w-4 accent-cyan-600" />
                                  <span className="min-w-0 flex-1">
                                    <span className="flex flex-wrap items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
                                      {operation.operation}
                                      {operation.mode === "DEMO" && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-400/10 dark:text-amber-300">DEMO</span>}
                                      <span className="rounded-full bg-cyan-100 px-2 py-0.5 text-[10px] font-medium text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-200">{moduleLabel(operation.module)}</span>
                                    </span>
                                    <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{operation.description || operation.inputFiles?.join(", ") || "Saved output"}</span>
                                    <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{formatDate(operation.createdAt)}</span>
                                  </span>
                                </label>
                                {selectedOperations.includes(operation.id) && (operation.plots || []).map((plot) => (
                                  <div key={plot.id} className="ml-7 mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-900/60">
                                    <label className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
                                      <input type="checkbox" checked={(plotSelections[operation.id] || []).includes(plot.id)} onChange={() => togglePlot(operation.id, plot.id)} className="accent-cyan-600" />
                                      {plot.title}
                                    </label>
                                    {plot.imageError && <p className="mt-2 text-amber-700 dark:text-amber-300">{plot.imageError}</p>}
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        </details>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Saved Analysis Plots</h2>
                    <p className="mt-1 text-xs text-slate-500">Select saved images independently of other operations.</p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <button type="button" onClick={selectAllSavedPlots} disabled={!savedPlots.length} className="rounded border border-cyan-600 px-2 py-1 text-cyan-700 disabled:opacity-50">Select All</button>
                    <button type="button" onClick={clearPlotSelection} disabled={!savedPlots.length} className="rounded border border-slate-300 px-2 py-1 disabled:opacity-50">Deselect All</button>
                    <button type="button" onClick={clearPlotSelection} disabled={!savedPlots.length} className="rounded border border-slate-300 px-2 py-1 disabled:opacity-50">Clear Selection</button>
                  </div>
                </div>
                {!savedPlots.length ? (
                  <p className="mt-4 text-sm text-slate-500">No saved plots available. Please generate plots in Analysis Tools and click Save PNG or Save All Plots.</p>
                ) : (
                  <div className="mt-4 space-y-2">
                    {savedPlots.map(({ operation, plot }) => (
                      <article key={`${operation.id}:${plot.id}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700">
                        <label className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300">
                          <input type="checkbox" checked={selectedOperations.includes(operation.id) && (plotSelections[operation.id] || []).includes(plot.id)}
                            onChange={() => toggleGalleryPlot(operation, plot)} className="accent-cyan-600" aria-label={`Select saved plot ${plot.title} ${plot.id}`} />
                          <span className="font-semibold text-slate-900 dark:text-white">{plot.title}</span>
                          <span>{plot.source || "Unknown source"}</span>
                          <span>{plot.tracks?.length ?? 0} tracks</span>
                          <span>{plot.recordCount ?? "Unavailable"} records</span>
                        </label>
                        {plot.imageError && <p className="mt-1 text-amber-700 dark:text-amber-300">{plot.imageError}</p>}
                        <details className="mt-1">
                          <summary className="cursor-pointer text-cyan-700">View Plot Description</summary>
                          <label className="mt-2 block text-slate-600 dark:text-slate-300">
                            Description for this report
                            <textarea aria-label={`Description for ${plot.title} ${plot.id}`} maxLength={400} rows={3}
                              value={plotDescriptions[operation.id]?.[plot.id] ?? plot.description ?? ""}
                              onChange={(event) => {
                                const value = event.target.value;
                                setPlotDescriptions((current) => ({ ...current, [operation.id]: { ...current[operation.id], [plot.id]: value } }));
                              }}
                              className="mt-1 w-full rounded border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-950" />
                          </label>
                        </details>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900/60 shadow-sm">
                <div className="mb-6">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Report Sections</h2>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Select which sections to include in your report. Only applicable sections are available for the selected modules.</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {sectionOptions.map((section) => (
                    <label key={section} className={`flex items-center gap-3 rounded-lg border px-4 py-3 transition-colors cursor-pointer ${
                      !applicableSections.includes(section)
                        ? "opacity-50 border-slate-200 bg-slate-50 cursor-not-allowed dark:border-slate-700 dark:bg-slate-900/40"
                        : selectedSections.includes(section)
                        ? "border-cyan-300 bg-cyan-50 dark:border-cyan-900/50 dark:bg-cyan-950/30"
                        : "border-slate-200 hover:border-cyan-200 dark:border-slate-700 dark:hover:border-slate-600"
                    }`}>
                      <input
                        type="checkbox"
                        checked={selectedSections.includes(section)}
                        disabled={!applicableSections.includes(section)}
                        onChange={() => toggleSection(section)}
                        className="h-4 w-4 rounded border-slate-300 text-cyan-600 focus:ring-cyan-500 dark:border-slate-600 dark:accent-cyan-500"
                      />
                      <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{section}</span>
                    </label>
                  ))}
                </div>
              </section>
            </div>

            <aside className="lg:sticky lg:top-4">
              <section aria-label="Report Summary" className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900/60 shadow-sm">
                <div className="mb-5 flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300">
                    <FileText className="h-5 w-5" />
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Report Summary</h2>
                </div>
                <div className="mb-4 rounded-lg border border-cyan-200 bg-cyan-50 p-3 dark:border-cyan-900/40 dark:bg-cyan-950/20">
                  <p className="text-sm font-semibold text-cyan-900 dark:text-cyan-200 break-words">{form.title || "Untitled report"}</p>
                </div>
                <dl className="space-y-3 text-sm">
                  {[
                    ["Prepared by", form.author || "Not specified"],
                    ["Organization / Department", form.organization || "Not specified"],
                    ["Report date", form.date || "Not specified"],
                    ["Source modules", selectedModules.map(moduleLabel).join(", ") || "None selected"],
                    ["Selected operations", selectedOperationRecords.length],
                    ["Selected plots", selectedPlotCount],
                    ["Selected plot tracks", selectedPlotRecords.length ? selectedTracks.size : selectedOperationRecords.length ? "Unavailable" : "0"],
                    ["Selected records", selectedPlotRecords.length
                      ? `${selectedRecordCount}${knownRecordCounts.length < selectedPlotRecords.length ? " (partial)" : ""}`
                      : selectedOperationRecords.length ? "Unavailable" : "0"],
                    ["Selected output sections", selectedSections.filter((section) => applicableSections.includes(section) && (section !== "Executive Summary" || form.includeExecutiveSummary)).join(", ") || "None selected"],
                  ].map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 dark:border-slate-700">
                      <dt className="text-slate-500 dark:text-slate-400 font-medium">{label}</dt>
                      <dd className="break-words font-semibold text-slate-800 dark:text-slate-200 text-right max-w-xs">{value}</dd>
                    </div>
                  ))}
                </dl>
                {selectedPlotRecords.length > 0 && <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 italic">Track and record counts describe selected plots only. Record counts may overlap.</p>}
                <div className="mt-5 border-t border-slate-200 pt-4 text-xs leading-5 text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  <p className="font-semibold text-slate-900 dark:text-white">Data Provenance</p>
                  <p className="mt-1 break-words">{sourceFiles.length ? `Source files: ${sourceFiles.join(", ")}` : "No source files listed for the selected operations."}</p>
                  <p className="mt-1">{selectedOperationRecords.some((operation) => operation.mode === "DEMO") ? "Includes DEMO data. " : ""}Selected saved outputs are stored locally.</p>
                </div>
                <div className="mt-5 flex flex-wrap gap-2">
                  <button type="button" onClick={handleReset} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors">
                    <Trash2 className="h-4 w-4" /> Clear
                  </button>
                  <button type="button" onClick={handleGenerate} disabled={busy || !selectedOperations.length} className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-cyan-700 dark:hover:bg-cyan-800 transition-colors">
                    {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : form.format === "pptx" ? <Presentation className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                    Generate {form.format === "pptx" ? "PowerPoint" : "PDF"}
                  </button>
                </div>
                {lastReport?.status === "completed" && (
                  <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-200">
                    <p className="font-semibold">Most recently generated report</p>
                    <p className="mt-2 break-all text-sm">{lastReport.outputName}</p>
                    <p className="mt-1 text-xs break-all">Location: {lastReport.location}</p>
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={() => openReport(lastReport).catch((requestError) => setError(requestError.message))} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 text-xs dark:bg-emerald-700 dark:hover:bg-emerald-800">{lastReport.format === "pptx" ? "Open Presentation" : "Open Report"}</button>
                      <button type="button" onClick={() => setHistoryDetails(null)} className="rounded-lg bg-slate-200 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-300 text-xs dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600">Dismiss</button>
                    </div>
                  </div>
                )}
              </section>
            </aside>
            </div>
          </div>
        ) : (
          <section className="p-5">
            <div className="mb-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Generated reports</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Reports persist in the local Report Workspace; deleting a report does not delete its source data.</p>
            </div>
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading report history…</div>
            ) : history.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 py-12 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">No reports have been generated yet.</div>
            ) : (
              <>
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                    <tr><th className="px-4 py-3">Report</th><th className="px-4 py-3">Format</th><th className="px-4 py-3">Generated</th><th className="px-4 py-3">Modules</th><th className="px-4 py-3">Size</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-950">
                    {history.map((report) => (
                      <tr key={report.id} className="text-slate-700 dark:text-slate-300">
                        <td className="px-4 py-3"><p className="font-semibold text-slate-900 dark:text-white">{report.name}</p><p className="text-xs text-slate-500">{report.outputName}</p><p className="text-[10px] text-slate-400">Workspace: {report.location}</p></td>
                        <td className="px-4 py-3 uppercase">{report.format}</td>
                        <td className="px-4 py-3">{formatDate(report.createdAt)}</td>
                        <td className="px-4 py-3">{report.modules.map(moduleLabel).join(", ")}</td>
                        <td className="px-4 py-3">{formatBytes(report.size)}</td>
                        <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${report.status === "completed" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-300" : "bg-rose-100 text-rose-800 dark:bg-rose-400/10 dark:text-rose-300"}`}>{report.status}</span></td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1">
                            <button type="button" title="Open report" onClick={() => openReport(report).catch((requestError) => setError(requestError.message))} disabled={report.status !== "completed"} className="rounded-md p-2 text-cyan-700 hover:bg-cyan-50 disabled:opacity-40 dark:text-cyan-300 dark:hover:bg-slate-800"><Eye className="h-4 w-4" /></button>
                            <button type="button" title="Open containing folder" onClick={() => openReport(report, true).catch((requestError) => setError(requestError.message))} className="rounded-md p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"><FolderOpen className="h-4 w-4" /></button>
                            <button type="button" title="View saved report source details" onClick={() => showHistoryDetails(report)} disabled={busy} className="rounded-md p-2 text-indigo-600 hover:bg-indigo-50 disabled:opacity-40 dark:text-indigo-300 dark:hover:bg-slate-800"><FileText className="h-4 w-4" /></button>
                            <button type="button" title="Regenerate report" onClick={() => regenerateReport(report)} className="rounded-md p-2 text-cyan-700 hover:bg-cyan-50 dark:text-cyan-300 dark:hover:bg-slate-800"><RefreshCw className="h-4 w-4" /></button>
                            <button type="button" title="Delete report" onClick={() => handleDelete(report)} className="rounded-md p-2 text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-slate-800"><Trash2 className="h-4 w-4" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {historyDetails && (
                <section className="mt-4 rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-700" aria-label="Saved report source details">
                  <h3 className="font-semibold text-slate-900 dark:text-white">{historyDetails.title} · Source details</h3>
                  <p className="mt-1 text-slate-500">{historyDetails.operationCount} operations · {historyDetails.plotCount} plots</p>
                  {historyDetails.operations.map((operation) => (
                    <div key={operation.id} className="mt-3 border-t border-slate-100 pt-2 dark:border-slate-800">
                      <p className="font-medium">{operation.operation} · {moduleLabel(operation.module)} · {operation.mode}</p>
                      {operation.inputFiles?.length > 0 && <p className="break-words text-xs text-slate-500">Input: {operation.inputFiles.join(", ")}</p>}
                      {(operation.plots || []).map((plot) => <p key={plot.id} className="text-xs text-slate-600 dark:text-slate-300">{plot.title} · {plot.description}</p>)}
                      {operation.configuration && <details className="text-xs"><summary className="cursor-pointer text-cyan-700">Operation configuration</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(operation.configuration, null, 2)}</pre></details>}
                    </div>
                  ))}
                  {historyDetails.warnings?.length > 0 && <p className="mt-2 text-xs text-amber-700">{historyDetails.warnings.join(" ")}</p>}
                </section>
              )}
              </>
            )}
          </section>
        )}
      </section>
    </div>
  );
}

export default ReportGeneration;
