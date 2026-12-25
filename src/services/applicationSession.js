let sessionId;
let ownerId;
let backendUrl;
let initialization;
let gpsDataset = null;
let radarDataset = null;
const listeners = new Set();
const workspaceListeners = new Set();

export function getApplicationSessionId() {
  if (!sessionId) {
    sessionId = `Session_${new Date().toISOString().replace(/[-:.TZ]/g, "")}_${crypto.randomUUID()}`;
  }
  return sessionId;
}

export function getSessionDataset(kind) {
  return kind === "gps" ? gpsDataset : radarDataset;
}

export function setSessionDataset(kind, dataset) {
  if (kind === "gps") gpsDataset = dataset;
  else if (kind === "radar") radarDataset = dataset;
  else throw new Error(`Unknown session dataset: ${kind}`);
  listeners.forEach((listener) => listener());
}

export function subscribeSessionDatasets(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyWorkspaceChanged() {
  workspaceListeners.forEach((listener) => listener());
}

export function subscribeWorkspaceChanges(listener) {
  workspaceListeners.add(listener);
  return () => workspaceListeners.delete(listener);
}

export function beginApplicationSession() {
  if (!initialization) {
    initialization = (async () => {
      try {
        window.sessionStorage.removeItem("analysis-tool.gps-extracted-dataset");
        window.sessionStorage.removeItem("analysis-tool.radar-extracted-dataset");
        window.sessionStorage.removeItem("engineering-analysis.report-session-id");
      } catch (error) {
        console.warn("Could not remove legacy temporary session data:", error);
      }
      const config = window.electronAPI?.getDataReaderConfig
        ? await window.electronAPI.getDataReaderConfig()
        : { apiUrl: "http://127.0.0.1:47831" };
      backendUrl = config.apiUrl;
      ownerId = config.applicationOwnerId || crypto.randomUUID();
      for (let attempt = 0; ; attempt++) {
        const response = await fetch(`${backendUrl}/api/session/begin`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: getApplicationSessionId(), ownerId }),
        });
        const result = await response.json();
        if (response.ok) break;
        if (response.status === 404 && result.error === "Not found.") {
          throw new Error("The backend does not support session management. Restart the Electron application and its backend.");
        }
        if (attempt < 10 && result.error === "Another application session owns the active backend services.") {
          await new Promise((resolve) => setTimeout(resolve, 200));
          continue;
        }
        throw new Error(result.error || `Session initialization failed (${response.status}).`);
      }
    })().catch((error) => {
      initialization = null;
      throw error;
    });
  }
  return initialization;
}

export function endApplicationSession() {
  if (!backendUrl || !ownerId || !sessionId) return;
  const body = JSON.stringify({ sessionId, ownerId });
  fetch(`${backendUrl}/api/session/end`, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body,
    keepalive: true,
  }).then(async (response) => {
    if (!response.ok) {
      const result = await response.json();
      console.error("Could not stop the application session:", result.error);
    }
  }).catch((error) => console.error("Could not stop the application session:", error));
}
