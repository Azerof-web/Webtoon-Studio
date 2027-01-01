const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("webtoonDesktop", {
  isDesktop: true,
  platform: process.platform,
});
