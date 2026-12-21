const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("kb3c", {
  onHidAdded: (fn) => {
    ipcRenderer.on("hid-added", () => fn());
  },
  onUsage: (fn) => {
    ipcRenderer.on("usage", (_event, usage) => fn(usage));
  },
  onTask: (fn) => {
    ipcRenderer.on("task", (_event, task) => fn(task));
  },
  refreshUsage: () => ipcRenderer.invoke("usage-refresh"),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  openAtLogin: (enabled) => ipcRenderer.invoke("open-at-login", enabled),
  version: () => ipcRenderer.invoke("app-version"),
  versionCheck: () => ipcRenderer.invoke("version-check"),
  versionApply: () => ipcRenderer.invoke("version-apply")
});
