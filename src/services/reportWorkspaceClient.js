import { getApplicationSessionId, notifyWorkspaceChanged } from "./applicationSession";

let apiUrlPromise;

export async function getReportApiUrl() {
  if (!apiUrlPromise) {
    apiUrlPromise = window.electronAPI?.getDataReaderConfig
      ? window.electronAPI.getDataReaderConfig().then(({ apiUrl }) => apiUrl)
      : Promise.resolve("http://127.0.0.1:47831");
  }
  try {
    return await apiUrlPromise;
  } catch (error) {
    apiUrlPromise = null;
    throw error;
  }
}

export async function reportApi(path, options = {}) {
  const baseUrl = await getReportApiUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      "X-Application-Session": getApplicationSessionId(),
      ...options.headers,
    },
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Report service returned an invalid response (${response.status}).`);
  }
  if (!response.ok) {
    if (
      response.status === 404 &&
      ["/api/report-workspace/operations", "/api/report-workspace/reports", "/api/report-workspace/preview"].includes(path) &&
      result?.error === "Not found."
    ) {
      throw new Error(
        `The backend at ${baseUrl} does not support Report Workspace. Restart the Electron application and its backend, then retry.`,
      );
    }
    throw new Error(result?.error || `Report request failed (${response.status}).`);
  }
  if (options.method === "POST" &&
      (path === "/api/report-workspace/operations" ||
       /^\/api\/report-workspace\/operations\/[^/]+\/plots\/[^/]+\/image$/.test(path) ||
       path === "/api/rrm-live/stop")) {
    notifyWorkspaceChanged();
  }
  return result;
}

export function recordReportOperation(operation) {
  return reportApi("/api/report-workspace/operations", {
    method: "POST",
    body: JSON.stringify({ ...operation, sessionId: operation.sessionId || getApplicationSessionId() }),
  });
}

