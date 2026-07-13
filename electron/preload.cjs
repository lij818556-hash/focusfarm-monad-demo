const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopFarm", {
  setIgnoreMouse: (ignore) => ipcRenderer.send("farm:set-ignore-mouse", Boolean(ignore)),
  setState: (state) => ipcRenderer.send("farm:set-state", state),
  notify: (title, body) => ipcRenderer.send("farm:notify", { title, body }),
  getAutoLaunch: () => ipcRenderer.invoke("farm:get-auto-launch"),
  setAutoLaunch: (enabled) => ipcRenderer.invoke("farm:set-auto-launch", Boolean(enabled)),
  openChainPage: (payload) => ipcRenderer.invoke("farm:open-chain-page", payload),
  close: () => ipcRenderer.send("farm:close"),
});
