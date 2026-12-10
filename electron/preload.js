const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  openFileDialog: () => ipcRenderer.invoke("dialog:openFile"),
  saveRadarTrackData: (data) =>
    ipcRenderer.invoke("dialog:saveRadarTrackData", data),
  getDataReaderConfig: () => ipcRenderer.invoke("app:getDataReaderConfig"),
  readBundledSample: (name) =>
    ipcRenderer.invoke("app:readBundledSample", name),
});
