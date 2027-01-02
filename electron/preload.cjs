const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("webtoonDesktop", {
  isDesktop: true,
  platform: process.platform,
  openApiKeysFile: () => ipcRenderer.invoke("open-api-keys-file"),
  reloadApiKeysFile: () => ipcRenderer.invoke("reload-api-keys-file"),
});
