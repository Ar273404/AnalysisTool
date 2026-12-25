const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  openFileDialog: () => ipcRenderer.invoke("dialog:openFile"),
  saveRadarTrackData: (data) =>
    ipcRenderer.invoke("dialog:saveRadarTrackData", data),
  saveDataReaderFile: (request) =>
    ipcRenderer.invoke("dialog:saveDataReaderFile", request),
  saveAllDataReaderFiles: (streamIds) =>
    ipcRenderer.invoke("dialog:saveAllDataReaderFiles", streamIds),
  getDataReaderConfig: () => ipcRenderer.invoke("app:getDataReaderConfig"),
  readBundledSample: (name) =>
    ipcRenderer.invoke("app:readBundledSample", name),
  openReport: (reportId) => ipcRenderer.invoke("reports:open", reportId),
  openReportFolder: (reportId) =>
    ipcRenderer.invoke("reports:openFolder", reportId),
  openReportWorkspace: () => ipcRenderer.invoke("reports:openWorkspace"),
});
