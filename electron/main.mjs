/**
 * Orbit desktop shell (Electron main process).
 *
 * The UI is the same web app as the browser build, served from the packaged `dist/`
 * over a private, secure `app://orbit` origin (WebUSB and WebCodecs need a secure
 * context). The desktop build adds what a browser can't do:
 *   - an in-process TCP bridge, so Wi-Fi ADB and the adb server work with no setup
 *   - Google platform-tools (adb) download/start/stop, for vendor drivers and pairing codes
 *   - Windows USB driver inspection and Google USB driver install (pnputil, elevated)
 *   - a daily check for a newer Orbit release on GitHub (a notice only; nothing auto-installs)
 *   - a native-feeling window: overlay caption buttons, remembered size, single instance
 */
import { app, BrowserWindow, ipcMain, Menu, nativeTheme, protocol, screen, session, shell } from "electron";
import { readFile, writeFile } from "node:fs/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { startBridge } from "../dist/bridge/orbit-bridge.mjs";
import * as adbTools from "./adb-tools.mjs";
import * as drivers from "./drivers.mjs";
import * as updater from "./updater.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = join(HERE, "..", "dist");
const ORIGIN = "app://orbit";
const IS_WIN = process.platform === "win32";
const IS_MAC = process.platform === "darwin";

app.setAppUserModelId("dev.orbit.studio");
app.commandLine.appendSwitch("enable-features", "WebCodecs,PlatformHEVCDecoderSupport");

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true, corsEnabled: true } },
]);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

/* ---------------------------------------------------------------- state */
let win = null;
let bridge = null; // { url, port, close }
const STATE_FILE = () => join(app.getPath("userData"), "window.json");

function loadWindowState() {
  try {
    const s = JSON.parse(readFileSync(STATE_FILE(), "utf8"));
    // only restore bounds that are still on a connected display
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return s.x >= a.x - 40 && s.y >= a.y - 40 && s.x < a.x + a.width - 100 && s.y < a.y + a.height - 100;
    });
    return visible ? s : { width: s.width, height: s.height, maximized: s.maximized };
  } catch {
    return { width: 1440, height: 920 };
  }
}

// "move"/"resize" fire continuously while dragging; overlapping async writes to one file can interleave
// (or hit EBUSY on Windows), so coalesce them and write synchronously on close.
let saveTimer = null;
function saveWindowState(now = false) {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!win || win.isDestroyed()) return;
  if (!now) {
    saveTimer = setTimeout(() => saveWindowState(true), 400);
    return;
  }
  try {
    writeFileSync(STATE_FILE(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
  } catch {
    /* not worth bothering the user about */
  }
}

/* --------------------------------------------------------------- window */
const OVERLAY_HEIGHT = 44;

function createWindow() {
  const s = loadWindowState();
  // Never open larger than the screen: a 1920x1080 laptop at 150% scaling has only ~1280x680 DIPs to work with.
  const area = (Number.isFinite(s.x) ? screen.getDisplayNearestPoint({ x: s.x, y: s.y }) : screen.getPrimaryDisplay()).workArea;
  win = new BrowserWindow({
    x: s.x,
    y: s.y,
    width: Math.min(Math.max(s.width ?? 1440, 960), area.width),
    height: Math.min(Math.max(s.height ?? 920, 640), area.height),
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: "Orbit",
    backgroundColor: "#07080b",
    icon: IS_WIN ? undefined : join(HERE, "icon.png"),
    titleBarStyle: "hidden",
    // Windows/Linux get native caption buttons drawn over the page; the page leaves room for them.
    titleBarOverlay: IS_MAC ? undefined : { color: "#07080b", symbolColor: "#c9ccd6", height: OVERLAY_HEIGHT },
    trafficLightPosition: IS_MAC ? { x: 16, y: 18 } : undefined,
    webPreferences: {
      preload: join(HERE, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      // mirroring and audio keep running when Orbit is behind other windows
      backgroundThrottling: false,
    },
  });
  if (s.maximized) win.maximize();
  updater.attach(win);

  win.once("ready-to-show", () => win.show());
  for (const ev of ["resize", "move"]) win.on(ev, () => saveWindowState());
  win.on("close", () => saveWindowState(true));
  win.on("closed", () => (win = null));

  const wc = win.webContents;
  // External links open in the user's browser; the camera's clean-feed window stays in Orbit.
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) {
      void shell.openExternal(url);
      return { action: "deny" };
    }
    if (url === "" || url === "about:blank") {
      return {
        action: "allow",
        overrideBrowserWindowOptions: { title: "Orbit Camera", backgroundColor: "#000000", autoHideMenuBar: true, width: 1280, height: 720, icon: IS_WIN ? undefined : join(HERE, "icon.png") },
      };
    }
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, url) => {
    if (!url.startsWith(ORIGIN)) {
      e.preventDefault();
      if (/^https?:/i.test(url)) void shell.openExternal(url);
    }
  });
  wc.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    const mod = input.control || input.meta;
    if (input.key === "F12" || (mod && input.shift && input.key.toLowerCase() === "i")) {
      wc.toggleDevTools();
      e.preventDefault();
    } else if (input.key === "F11") {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    } else if (mod && (input.key === "=" || input.key === "+")) {
      wc.setZoomLevel(Math.min(wc.getZoomLevel() + 0.5, 3));
      e.preventDefault();
    } else if (mod && input.key === "-") {
      wc.setZoomLevel(Math.max(wc.getZoomLevel() - 0.5, -3));
      e.preventDefault();
    } else if (mod && input.key === "0") {
      wc.setZoomLevel(0);
      e.preventDefault();
    }
  });

  void win.loadURL(`${ORIGIN}/index.html`);
}

/* ------------------------------------------------------------------ USB */
// navigator.usb.requestDevice() lands here; Orbit renders its own picker and answers.
let chooserSeq = 0;
const choosers = new Map(); // id -> { callback, devices, wc }

const GRANTS_FILE = () => join(app.getPath("userData"), "usb-grants.json");
const usbKey = (d) => `${d.vendorId}:${d.productId}:${d.serialNumber ?? ""}`;
let usbGrants = new Set();
function loadGrants() {
  try {
    usbGrants = new Set(JSON.parse(readFileSync(GRANTS_FILE(), "utf8")));
  } catch {
    usbGrants = new Set();
  }
}
function grant(device) {
  usbGrants.add(usbKey(device));
  void writeFile(GRANTS_FILE(), JSON.stringify([...usbGrants])).catch(() => {});
}

const summarize = (d) => ({
  deviceId: d.deviceId,
  vendorId: d.vendorId,
  productId: d.productId,
  productName: d.productName ?? "",
  manufacturerName: d.manufacturerName ?? "",
  serialNumber: d.serialNumber ?? "",
});

function wireUsb(ses) {
  const ours = (origin = "") => origin.startsWith(ORIGIN);
  ses.setPermissionCheckHandler((_wc, _permission, origin) => ours(origin));
  ses.setPermissionRequestHandler((_wc, _permission, cb, details) => cb(ours(details.requestingUrl)));
  // Like a browser: devices the user picked before stay granted (across restarts), nothing else.
  ses.setDevicePermissionHandler((d) => d.deviceType === "usb" && ours(d.origin) && usbGrants.has(usbKey(d.device)));

  ses.on("select-usb-device", (event, details, callback) => {
    event.preventDefault();
    const id = ++chooserSeq;
    choosers.set(id, { callback, devices: details.deviceList.slice(), wc: win?.webContents });
    win?.webContents.send("orbit:usb-choose", { id, devices: details.deviceList.map(summarize) });
  });
  const update = () => {
    for (const [id, c] of choosers) c.wc?.send("orbit:usb-choose", { id, devices: c.devices.map(summarize), update: true });
  };
  ses.on("usb-device-added", (_e, device) => {
    for (const c of choosers.values()) if (!c.devices.some((d) => d.deviceId === device.deviceId)) c.devices.push(device);
    update();
  });
  ses.on("usb-device-removed", (_e, device) => {
    for (const c of choosers.values()) c.devices = c.devices.filter((d) => d.deviceId !== device.deviceId);
    update();
  });
}

ipcMain.on("orbit:usb-chosen", (_e, { id, deviceId }) => {
  const c = choosers.get(id);
  if (!c) return;
  choosers.delete(id);
  const picked = deviceId && c.devices.find((d) => d.deviceId === deviceId);
  if (picked) grant(picked);
  c.callback(picked ? deviceId : "");
});

/* ------------------------------------------------------------------ IPC */
const progress = (task) => (p) => win?.webContents.send("orbit:progress", { task, ...p });

const handlers = {
  "orbit:info": () => ({
    platform: process.platform,
    arch: process.arch,
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    bridgeUrl: bridge?.url ?? null,
    userData: app.getPath("userData"),
  }),
  "orbit:adb-status": () => adbTools.status(),
  "orbit:adb-download": () => adbTools.download(progress("adb-download")),
  "orbit:adb-start": () => adbTools.startServer(),
  "orbit:adb-kill": () => adbTools.killServer(),
  "orbit:adb-remove": () => adbTools.removeDownloaded(),
  "orbit:drivers-list": (_e, vids) => drivers.listDevices(vids),
  "orbit:drivers-install-google": () => drivers.installGoogleDriver(progress("google-driver")),
  "orbit:open-device-manager": () => drivers.openDeviceManager(),
  "orbit:open-external": (_e, url) => {
    if (typeof url === "string" && /^https:\/\//i.test(url)) return shell.openExternal(url);
  },
  "orbit:show-folder": (_e, which) => {
    if (which === "userData") return shell.openPath(app.getPath("userData"));
    if (which === "adb") return adbTools.status().then((s) => s.path && shell.showItemInFolder(s.path));
  },
  ...updater.handlers,
};
for (const [ch, fn] of Object.entries(handlers)) {
  ipcMain.handle(ch, async (e, ...args) => {
    if (!e.senderFrame?.url.startsWith(ORIGIN)) throw new Error("Not allowed");
    return fn(e, ...args);
  });
}

ipcMain.on("orbit:titlebar", (_e, { color, symbolColor }) => {
  if (!win || IS_MAC) return;
  try {
    win.setTitleBarOverlay({ color, symbolColor, height: OVERLAY_HEIGHT });
    win.setBackgroundColor(color);
  } catch {
    /* overlay not available on this platform */
  }
});

/* ------------------------------------------------------------------ app */
app.on("second-instance", () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.on("window-all-closed", () => {
  if (!IS_MAC) app.quit();
});

app.on("activate", () => {
  if (!win) createWindow();
});

app.on("before-quit", () => bridge?.close());

app.whenReady().then(async () => {
  if (!IS_MAC) Menu.setApplicationMenu(null);
  nativeTheme.themeSource = "system";

  protocol.handle("app", async (req) => {
    const u = new URL(req.url);
    if (u.host !== "orbit") return new Response("Not found", { status: 404 });
    let p;
    try {
      p = decodeURIComponent(u.pathname);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    if (p === "/" || p === "") p = "/index.html";
    const file = normalize(join(DIST, p));
    if (!file.startsWith(DIST + sep)) return new Response("Forbidden", { status: 403 });
    try {
      const body = await readFile(file);
      return new Response(body, {
        headers: {
          "content-type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
          "cache-control": "no-cache",
          // Orbit runs no remote code: only its own files, plus outgoing fetches it makes itself.
          "content-security-policy":
            "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self' ws://127.0.0.1:* https://dl.google.com https://storage.googleapis.com; worker-src 'self' blob:; font-src 'self'",
        },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });

  try {
    // Wi-Fi ADB and the adb server are both plain TCP; the page reaches them through this.
    bridge = await startBridge({ port: 0, listen: "127.0.0.1" });
  } catch (e) {
    console.error("Bridge failed to start:", e);
  }

  loadGrants();
  wireUsb(session.defaultSession);
  createWindow();
});
