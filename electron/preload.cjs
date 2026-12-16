// Orbit desktop preload: a small, typed bridge to the main process (see src/native.ts).
const { contextBridge, ipcRenderer } = require("electron");

const invoke = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);
const subscribe = (ch) => (cb) => {
  const f = (_e, data) => cb(data);
  ipcRenderer.on(ch, f);
  return () => ipcRenderer.off(ch, f);
};

contextBridge.exposeInMainWorld("orbitNative", {
  platform: process.platform,
  info: invoke("orbit:info"),
  setTitleBar: (color, symbolColor) => ipcRenderer.send("orbit:titlebar", { color, symbolColor }),
  onUsbChoose: subscribe("orbit:usb-choose"),
  chooseUsb: (id, deviceId) => ipcRenderer.send("orbit:usb-chosen", { id, deviceId }),
  onProgress: subscribe("orbit:progress"),
  adb: {
    status: invoke("orbit:adb-status"),
    download: invoke("orbit:adb-download"),
    start: invoke("orbit:adb-start"),
    kill: invoke("orbit:adb-kill"),
    remove: invoke("orbit:adb-remove"),
  },
  drivers: {
    list: invoke("orbit:drivers-list"),
    installGoogle: invoke("orbit:drivers-install-google"),
    openDeviceManager: invoke("orbit:open-device-manager"),
  },
  update: {
    check: invoke("orbit:update-check"),
    setAuto: invoke("orbit:update-auto"),
    onAvailable: subscribe("orbit:update-available"),
  },
  openExternal: invoke("orbit:open-external"),
  showFolder: invoke("orbit:show-folder"),
});
