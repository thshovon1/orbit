# Orbit · Android Device Studio

A zero-install Android device workbench that runs in the browser. Orbit speaks the ADB protocol directly over **WebUSB**, so there is nothing to install: no desktop `adb`, no background service, and no drivers on macOS, Linux, ChromeOS or Android hosts. Install it as a PWA if you want an app icon.

It was built as a ground-up rethink of Windows-only Electron suites such as [DriverHub](https://github.com/aniketlab/DriverHub). Same job, different architecture: a ~200 KB (gzipped) web app instead of a 100+ MB Windows installer.

## Features

| Area | What you get |
|---|---|
| **Overview** | Model, marketing name, SoC (offline code→name map), Android/API, security patch, bootloader and verified-boot state, A/B slot, kernel, fingerprint. Live battery (level, temperature, voltage, current, watts), CPU, memory, SoC temperature, storage and uptime. |
| **Mirror** | scrcpy 3.3.3 over hardware-accelerated WebCodecs (WebGL renderer). Multi-touch, wheel scroll, keyboard typing, Ctrl+V clipboard paste, Back/Home/Recents, volume, power, rotate, notification shade, phone-screen-off, show-touches overlay. Quality presets (Fast → Native) and 30–120 fps cap. PNG capture (download + clipboard), MP4/WebM recording, FPS/frames/skipped telemetry, fullscreen. Drop an APK to install it; drop any other file to send it to `/sdcard/Download`. |
| **Apps** | Virtualised list of every package: user, system, disabled, removed-for-user-0. ~180-entry offline knowledge base tiers each package Safe / Caution / Expert / Core / Unknown, with notes and vendor. Core packages cannot be removed. Batch disable / remove / restore with confirmation. **Per-device change journal with one-click "restore everything".** Details drawer: version, SDK levels, installer, install dates, UID, APK path, permissions; launch, force-stop, clear data. APK install with progress. JSON export. |
| **Files** | Sync-protocol browser with places sidebar, editable breadcrumb path, sort, filter, virtualised list. Upload by picker or drag-and-drop with progress; download; rename; new folder; delete. In-app preview of images, video, audio and text. |
| **Shell** | Real PTY (ADB shell protocol v2) in xterm.js with resize, 10k scrollback, multiple tabs, restart and one-click snippets. Theme follows the app. |
| **Logcat** | Streams `logcat -v threadtime` into a 50k-line ring buffer, one render per animation frame. Minimum-level filter with counts, text or `/regex/` search, click a tag or PID to filter, pause, follow/jump-to-live, export. |
| **Performance** | CPU %, memory %, temperature and battery current as live single-series charts with crosshair tooltips. Per-core clock bars. Top-60 process table (CPU or memory sort, filter, force-stop). |
| **Toolbox** | Reboot to system / recovery / bootloader / fastbootd / sideload / Samsung download / Qualcomm EDL / power off (all confirmed). Animation scales, dark mode, font scale, density presets and reset, screen timeout. Show taps, pointer location, stay awake, layout bounds. Battery simulator (level / unplug / reset). Open a URL or type text on the device. Hand-off to Wi-Fi ADB on port 5555. |
| **Everywhere** | ⌘K command palette, number-key navigation, multi-device switcher, toasts with live progress, dark / light / system theme, six accents, reduced motion, mobile layout with bottom nav, offline PWA. |
| **Demo device** | A fully simulated phone (virtual filesystem, packages, logcat, vitals, interactive rendered screen and a mini shell) so every screen can be explored and tested without hardware. |

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/ (relative paths; host anywhere)
```

WebUSB needs a Chromium-based browser (Chrome, Edge, Opera, Brave, Arc) and a secure context (HTTPS or `localhost`).

Connecting a phone:
1. Enable Developer options (tap Build number 7×), then turn on USB debugging.
2. If a desktop `adb` server is running, run `adb kill-server`: only one program can own the USB interface.
3. On **Windows**, the phone's ADB interface must use a WinUSB-based driver (the Google USB Driver works). Many OEM drivers are not WinUSB.
4. Click **Connect over USB**, pick the phone, tap **Allow** on the phone.

## Architecture

```
src/
  device/
    types.ts          DeviceClient: the one interface every page uses
    adb-device.ts     Real implementation on Tango ADB (WebUSB, sync, shell v2 PTY, scrcpy)
    demo-device.ts    Simulated implementation (and demo-screen.ts, the rendered phone UI)
    parse.ts          Parsers for getprop, dumpsys, /proc, df, top, logcat, pm
    knowledge.ts      Package tiers and labels; soc.ts maps SoC codes to names
  app/store.ts        Zustand: sessions, routing, toasts, settings, vitals sampler
  pages/*             One lazily loaded chunk per page
  shell/*             Sidebar, top bar, command palette, welcome screen
  ui/                 Component kit and SVG charts
```

Performance choices:
- Each page is its own chunk. The ADB stack only loads when you connect.
- One vitals sampler per device. The active device polls at the configured rate, background devices at a quarter of it, and polling stops while the tab is hidden. Each sample is a single batched shell round-trip.
- All long lists (apps, files, logcat) are virtualised. Logcat batches lines and renders at most once per frame.
- Video is decoded by the GPU via WebCodecs and drawn with WebGL.

## Honest limits

- **Not tested against physical hardware yet.** The real-device code is written against the Tango ADB 2.x and scrcpy 3.3.3 APIs and type-checks cleanly. Every page has been exercised end-to-end in Chromium against the demo device. Run it with a real phone before relying on it.
- Browsers cannot install Windows drivers, create a virtual webcam, or open raw TCP sockets. That rules out DriverHub's driver installer, its phone-as-webcam feature, and direct wireless ADB. Orbit sidesteps drivers on non-Windows hosts and hands off to desktop adb for Wi-Fi.
- Fastboot flashing, audio forwarding in Mirror, and a large offline device catalogue are not implemented yet.

See `THIRD_PARTY_NOTICES.md` for licenses of bundled components.
