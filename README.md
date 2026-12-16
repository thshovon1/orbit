# Orbit · Android Device Studio

A zero-install Android device workbench that runs in the browser. Orbit speaks the ADB protocol directly over **WebUSB**, so there is nothing to install: no desktop `adb`, no background service, and no drivers on macOS, Linux, ChromeOS or Android hosts. Install it as a PWA if you want an app icon.

It was built as a ground-up rethink of Windows-only Electron suites such as [DriverHub](https://github.com/aniketlab/DriverHub). Same job, different architecture: a ~200 KB (gzipped) web app instead of a 100+ MB Windows installer, and it works on Windows, macOS, Linux, ChromeOS and even from another Android phone.

## Features

| Area | What you get |
|---|---|
| **Overview** | Model, marketing name, SoC (offline code→name map), Android/API, security patch, bootloader and verified-boot state, A/B slot, kernel, fingerprint. Live battery (level, temperature, voltage, current, watts), CPU, memory, SoC temperature, storage and uptime. |
| **Mirror** | scrcpy 3.3.3 over hardware-accelerated WebCodecs (WebGL renderer). Multi-touch, wheel scroll, keyboard typing, Ctrl+V clipboard paste, Back/Home/Recents, volume, power, rotate, notification shade, phone-screen-off, show-touches overlay. Quality presets (Fast → Native) and 30–120 fps cap. PNG capture (download + clipboard), MP4/WebM recording, FPS/frames/skipped telemetry, fullscreen. Drop an APK to install it; drop any other file to send it to `/sdcard/Download`. |
| **Webcam** | Any phone camera (front, back, ultra-wide, external) as a studio webcam via scrcpy's camera source (Android 12+). Resolution, frame rate, aspect, phone mic. Live compositor: mirror, rotate, zoom and pan, exposure, contrast, saturation, warmth, soft vignette, lower-third name tag, framing grid. Photo (full-res PNG), recording with mic audio, picture-in-picture, and a clean-feed window to share into Zoom/Meet/Teams or capture in OBS Virtual Camera. |
| **Audio** | Device audio forwarding (Android 11+) in Mirror and mic audio in Webcam: Opus decoded with WebCodecs (raw PCM fallback), low-latency Web Audio scheduling with a self-correcting jitter buffer, volume, mute, spectrum meter, included in recordings. |
| **Wireless ADB** | Switch a USB phone to `adb tcpip`, then connect over Wi-Fi through a tiny zero-dependency bridge (`orbit-bridge.mjs`, one `node` command, token-protected, private networks only). Recent hosts remembered. |
| **Apps** | Virtualised list of every package: user, system, disabled, removed-for-user-0. ~180-entry offline knowledge base tiers each package Safe / Caution / Expert / Core / Unknown, with notes and vendor. Core packages cannot be removed. Batch disable / remove / restore with confirmation. **Per-device change journal with one-click "restore everything".** Details drawer: version, SDK levels, installer, install dates, UID, APK path, permissions; launch, force-stop, clear data. APK install with progress, including split APK sets and `.apks` / `.xapk` / `.apkm` bundles (picks the right ABI split, pushes XAPK OBB files). Back up any app as `.apk` or packed `.apks`. Runtime permission toggles. JSON export. |
| **Files** | Sync-protocol browser with places sidebar, editable breadcrumb path, sort, filter, virtualised list. Upload by picker or drag-and-drop with progress; download; rename; new folder; delete. In-app preview of images, video, audio and text. |
| **Shell** | Real PTY (ADB shell protocol v2) in xterm.js with resize, 10k scrollback, multiple tabs, restart and one-click snippets. Theme follows the app. |
| **Logcat** | Streams `logcat -v threadtime` into a 50k-line ring buffer, one render per animation frame. Minimum-level filter with counts, text or `/regex/` search, click a tag or PID to filter, pause, follow/jump-to-live, export. |
| **Performance** | CPU %, memory %, temperature and battery current as live single-series charts with crosshair tooltips. Per-core clock bars. Top-60 process table (CPU or memory sort, filter, force-stop). |
| **Toolbox** | Reboot to system / recovery / bootloader / fastbootd / sideload / Samsung download / Qualcomm EDL / power off (all confirmed). Animation scales, dark mode, font scale, density presets and reset, screen timeout. Show taps, pointer location, stay awake, layout bounds. Battery simulator (level / unplug / reset). Open a URL or type text on the device. Wireless ADB setup. |
| **System** | Edit the `global` / `secure` / `system` settings databases with search, labels for well-known keys and confirmation on sensitive namespaces; grouped, searchable system properties; hardware feature list. |
| **Fastboot** | Full fastboot over WebUSB: `getvar all` table, flash raw or sparse images to any partition and slot (A / B / both) with progress, boot an image without flashing, **flash an OEM factory zip** (Pixel style, with automatic reconnects and optional wipe), set the active slot, erase, bootloader lock/unlock with typed confirmation, reboot to system / bootloader / fastbootd / recovery, and a raw command console. One click from ADB to bootloader. |
| **Drivers & setup** | Browser readiness check, a phone-side checklist, a live USB inspector that identifies ADB, fastboot, MTP, Samsung Download, Qualcomm EDL and MediaTek modes and says what to do, and per-OS setup: a generated self-elevating PowerShell script that diagnoses Android devices and installs Google's USB driver with SHA-256 verification (Windows), generated udev rules for the vendors you pick (Linux), plus macOS, ChromeOS and Android host notes. Vendor notes for 17 OEMs and a troubleshooting FAQ. |
| **Device catalog** | 42,666 certified Android devices (55,121 model numbers, 3,919 brands) from Google Play's public device list, searchable offline by name, model number or codename, with the connected phone auto-identified. Per-device codenames, model variants, bootloader-unlock policy, boot-mode key combos, driver and firmware links. Loaded on demand (467 KB gzipped). |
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

The **Drivers & setup** page walks through all of this per OS and inspects what is plugged in.

### Wireless ADB

Browsers can't open TCP sockets, so Orbit ships a ~200-line WebSocket-to-TCP bridge with no dependencies:

```bash
node public/bridge/orbit-bridge.mjs          # prints ws://127.0.0.1:15037/?token=…
```

Paste that URL into **Toolbox → Wireless ADB** (or ⌘K → "Connect over Wi-Fi"), enter the phone's IP, and connect. The bridge only listens on localhost, requires its random token, and only dials private-network addresses unless started with `--any-host`. The phone must have been switched to TCP mode first (Orbit does this over USB with one click, equivalent to `adb tcpip 5555`).

### Device catalog data

`public/data/devices.tsv` is generated from Google Play's supported-devices CSV:

```bash
curl -o /tmp/supported_devices.csv https://storage.googleapis.com/play_public/supported_devices.csv
node scripts/build-device-db.mjs /tmp/supported_devices.csv
```

## Desktop app (Windows)

The same UI ships as a native Windows app (Electron) with what a browser can't do:

| | Browser | Desktop app |
|---|---|---|
| USB (ADB, fastboot) | WebUSB, needs a WinUSB driver | Same, plus Google's **adb server** for phones on vendor drivers (Samsung, Xiaomi …) |
| Windows drivers | Generated PowerShell script | **Windows USB drivers** card: lists every Android interface and its driver, installs Google's USB driver (SHA-256 checked, one UAC prompt), opens Device Manager |
| Platform-tools | Not needed | Downloads Google's platform-tools on request (checksum from Google's SDK index), start/stop the server |
| Wi-Fi ADB | Needs `orbit-bridge.mjs` running | Built in. Adds Android 11+ **pairing codes** |
| Window | Browser tab or PWA | Native caption buttons over the top bar, remembered size, single instance, F11 full screen, Ctrl ± zoom |

Download `Orbit-Setup-<version>-x64.exe` and run it. It installs per user to `%LOCALAPPDATA%\Programs\Orbit` (no admin), adds Start menu and desktop shortcuts, and registers an uninstaller in Settings → Apps. Silent install: `Orbit-Setup.exe /S`. Needs 64-bit Windows 10 or 11. The installer isn't code-signed yet, so SmartScreen shows "Windows protected your PC": choose **More info → Run anyway**.

Every push to `main` also builds the installer on Windows with GitHub Actions: open **Actions → Windows installer**, pick the latest run, and download **Orbit-Setup-windows-x64** under Artifacts. To publish a release, use **Actions → Windows installer → Run workflow** with **Publish a GitHub release** ticked: it builds on Windows and creates release `v<version>` with the installer, its checksum and the notes in `docs/releases/`.

Build it yourself (on Windows, Linux or macOS; needs [NSIS 3](https://nsis.sourceforge.io) on PATH: `winget install NSIS.NSIS` or `apt install nsis`):

```bash
npm install
npm run dist:win     # release/Orbit-Setup-<version>-x64.exe (+ .sha256)
npm run desktop      # run the desktop app from source
```

`electron-builder` packages the app (`release/win-unpacked`), then `build/installer.nsi` makes the installer. The NSIS script writes its uninstaller at install time, so no Wine is needed on Linux/macOS. `npm run icons` regenerates the icon and installer artwork from `public/icon.svg`.

```
electron/
  main.mjs        Window, app:// protocol (secure origin for WebUSB/WebCodecs), USB chooser → in-app picker,
                  CSP, in-process bridge, IPC
  preload.cjs     window.orbitNative (typed in src/native.ts)
  adb-tools.mjs   Find / download (verified) / start / stop Google's adb
  drivers.mjs     Windows PnP device listing and Google USB driver install via pnputil
  util.mjs        Verified downloads, zip extraction, PowerShell runner
src/device/adb-server.ts   Tango AdbServerClient over the bridge (adb server engine, pairing)
```

## Tests

End-to-end suites in `tests/e2e/` drive the real build against the demo device and demo bootloader. They are plain Node scripts on Playwright (not a project dependency: `npm install -g playwright && npx playwright install chromium`, or have it on `NODE_PATH`).

```bash
npm run test:e2e                  # web: builds, serves dist/ with vite preview on :4306, runs Chromium
npm run test:desktop              # desktop: builds, launches the Electron app from source
xvfb-run -a npm run test:desktop  # Linux without a display
```

Each step prints `PASS`/`FAIL`; any failed step or console error makes the run exit non-zero. Screenshots go to `tests/e2e/.out/`. Fixtures (boot image, `.xapk` bundle, factory zip) are generated into a temp folder by `tests/e2e/fixtures.cjs`. Options: `ORBIT_E2E_PORT` (preview port), `ORBIT_E2E_ONLY=<regex>` (run matching steps), `ORBIT_E2E_HEADED=1` (web), `ORBIT_E2E_ADB=1` (desktop: also download Google platform-tools and start/stop a real adb server on port 5037; needs network). CI runs both suites on every push and pull request to `main` (`.github/workflows/e2e.yml`).

## Architecture

```
src/
  device/
    types.ts          DeviceClient: the one interface every page uses
    adb-device.ts     Real implementation on Tango ADB (WebUSB, sync, shell v2 PTY, scrcpy)
    demo-device.ts    Simulated implementation (and demo-screen.ts, demo-camera.ts)
    fastboot.ts       Fastboot client (android-fastboot over WebUSB) and a demo bootloader
    audio.ts          Opus/PCM decode and jitter-buffered Web Audio player
    ws-transport.ts   ADB packets over a WebSocket for wireless ADB through the bridge
    bundles.ts        .apks/.xapk/.apkm unpacking, ABI split selection, .apks packing
    catalog.ts        Lazy device-catalog loader, search and identification
    vendors.ts        OEM notes, USB IDs, udev and PowerShell generators
    parse.ts          Parsers for getprop, dumpsys, /proc, df, top, logcat, pm
    knowledge.ts      Package tiers and labels; soc.ts maps SoC codes to names
  app/store.ts        Zustand: sessions, routing, toasts, settings, vitals sampler
  pages/*             One lazily loaded chunk per page
  shell/*             Sidebar, top bar, command palette, welcome screen
  ui/                 Component kit and SVG charts
```

Performance choices:
- Each page is its own chunk. The ADB stack only loads when you connect, the fastboot stack only when you enter the bootloader, and the 1.6 MB device catalog only when the catalog or overview needs it.
- One vitals sampler per device. The active device polls at the configured rate, background devices at a quarter of it, and polling stops while the tab is hidden. Each sample is a single batched shell round-trip.
- All long lists (apps, files, logcat) are virtualised. Logcat batches lines and renders at most once per frame.
- Video is decoded by the GPU via WebCodecs and drawn with WebGL.

## Honest limits

- **Not tested against physical hardware yet.** The real-device code (ADB, scrcpy mirror/camera/audio, fastboot, wireless bridge) is written against the Tango ADB 2.x, scrcpy 3.3.3 and android-fastboot APIs and type-checks cleanly. Every page has been exercised end-to-end in Chromium against the demo device and demo bootloader, and the bridge has been tested against a TCP echo server. Expect fixes on first contact with real phones.
- **Webcam** is not a system camera driver: a browser can't register one. Share the clean-feed window into a meeting, or capture it in OBS and use OBS Virtual Camera.
- **Windows drivers:** in the browser, by a generated PowerShell script you run; in the desktop app, with one click (and a UAC prompt). Google's driver only matches some devices; vendor drivers work through the adb server engine. Samsung's own driver isn't WinUSB-based, so WebUSB can't use it; Zadig fixes that (the Drivers page explains).
- **Wireless ADB** in the browser needs the bridge (one `node` command) and the USB → tcpip hand-off. The desktop app has the bridge built in and also does Android 11+ pairing codes (through Google's adb server).
- **Desktop app:** built and tested on Linux with the same packaged files (all desktop flows pass under Xvfb, including downloading and running Google's adb), but **not yet run on Windows itself**. The Windows-only parts (driver listing and install via PowerShell/pnputil, the caption-button overlay, the installer) are unverified there. Not code-signed, no auto-update yet, x64 only.
- Qualcomm EDL, MediaTek BROM and Samsung Download (Odin) flashing are detected and explained, not performed.

See `THIRD_PARTY_NOTICES.md` for licenses of bundled components.
