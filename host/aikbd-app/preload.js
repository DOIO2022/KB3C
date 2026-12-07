const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("aikbd", {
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
  openAtLogin: (enabled) => ipcRenderer.invoke("open-at-login", enabled)
});
