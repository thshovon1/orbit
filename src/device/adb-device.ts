import { Adb, AdbDaemonTransport, LinuxFileType } from "@yume-chan/adb";
import type { AdbSync } from "@yume-chan/adb";
import { AdbDaemonWebUsbDevice, AdbDaemonWebUsbDeviceManager } from "@yume-chan/adb-daemon-webusb";
import AdbWebCredentialStore from "@yume-chan/adb-credential-web";
import { AdbScrcpyClient, AdbScrcpyExitedError, AdbScrcpyOptionsLatest } from "@yume-chan/adb-scrcpy";
import {
  AndroidKeyCode,
  AndroidKeyEventAction,
  AndroidMotionEventAction,
  AndroidScreenPowerMode,
  DefaultServerPath,
  ScrcpyControlMessageType,
  ScrcpyControlMessageTypeMap,
  ScrcpyInstanceId,
  ScrcpyPointerId,
  ScrcpySetClipboardControlMessage,
} from "@yume-chan/scrcpy";
import { BitmapVideoFrameRenderer, WebCodecsVideoDecoder, WebGLVideoFrameRenderer } from "@yume-chan/scrcpy-decoder-webcodecs";
import { AudioPlayer, audioDecoderSupported, pumpAudio } from "./audio";
import { buildBridgeUrl, openWsConnection } from "./ws-transport";
import {
  parseBattery,
  parseCameraLine,
  parsePermissions,
  parseSettings,
  parseCpuStat,
  parseDf,
  parseGetprop,
  parseLogLine,
  parseMeminfo,
  parsePackageDump,
  parseTop,
  sections,
  shellQuote,
} from "./parse";
import { socName } from "./soc";
import type {
  ApkFile,
  AppPackage,
  CameraInfo,
  CameraOptions,
  CameraSession,
  MirrorStats,
  PermissionState,
  SystemSetting,
  VideoSession,
  DeviceClient,
  DeviceInfo,
  FileEntry,
  LogLine,
  MirrorOptions,
  MirrorSession,
  NavKey,
  PackageAction,
  Progress,
  Pty,
  RebootMode,
  Vitals,
} from "./types";

const credentialStore = new AdbWebCredentialStore("Orbit Device Studio");

export const webUsbSupported = () => typeof navigator !== "undefined" && "usb" in navigator && !!AdbDaemonWebUsbDeviceManager.BROWSER;

export class DeviceBusyError extends Error {
  constructor() {
    super("The device is in use by another program — most likely a desktop `adb` server. Run `adb kill-server` and try again.");
  }
}

/** Ask the browser for a USB device (needs a user gesture). */
export async function pickUsbDevice(): Promise<AdbDaemonWebUsbDevice | undefined> {
  const m = AdbDaemonWebUsbDeviceManager.BROWSER;
  if (!m) throw new Error("WebUSB is not available. Use Chrome, Edge, Opera or another Chromium browser over HTTPS.");
  return m.requestDevice();
}

/** Devices the user has already granted permission to in a past session. */
export async function knownUsbDevices(): Promise<AdbDaemonWebUsbDevice[]> {
  const m = AdbDaemonWebUsbDeviceManager.BROWSER;
  if (!m) return [];
  return m.getDevices();
}

export async function connectUsb(device: AdbDaemonWebUsbDevice): Promise<AdbDeviceClient> {
  let connection;
  try {
    connection = await device.connect();
  } catch (e) {
    if (e instanceof AdbDaemonWebUsbDevice.DeviceBusyError) throw new DeviceBusyError();
    // On Windows another program holding the device (adb.exe) already makes open() fail with
    // "SecurityError: Access denied", before the library's claimInterface check is reached.
    if (e instanceof DOMException && e.name === "SecurityError" && /access denied/i.test(e.message)) throw new DeviceBusyError();
    throw e;
  }
  const transport = await AdbDaemonTransport.authenticate({ serial: device.serial, connection, credentialStore });
  return new AdbDeviceClient(new Adb(transport), device.name, "usb");
}

/** Wireless ADB (adb tcpip) through the Orbit Bridge WebSocket relay. */
export async function connectTcp(bridge: string, host: string, port = 5555): Promise<AdbDeviceClient> {
  const ws = await openWsConnection(buildBridgeUrl(bridge, host, port));
  try {
    const transport = await AdbDaemonTransport.authenticate({ serial: `${host}:${port}`, connection: ws.connection, credentialStore });
    return new AdbDeviceClient(new Adb(transport), `${host}:${port}`, "tcp");
  } catch (e) {
    ws.close();
    throw e;
  }
}

const SCRCPY_VERSION = "3.3.3";
let serverBytes: Promise<Uint8Array> | undefined;

const enc = new TextEncoder();

async function readAll(stream: ReadableStream<Uint8Array>, onChunk?: (n: number) => void): Promise<Uint8Array[]> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    onChunk?.(value.byteLength);
  }
  return chunks;
}

export class AdbDeviceClient implements DeviceClient {
  readonly id: string;
  readonly serial: string;
  readonly disconnected: Promise<void>;
  #sdk = 0;

  constructor(
    readonly adb: Adb,
    readonly usbName: string,
    readonly transport: "usb" | "tcp" | "adb",
  ) {
    this.serial = adb.serial;
    this.id = `${transport}:${adb.serial}`;
    this.disconnected = adb.disconnected;
  }

  async shell(command: string): Promise<string> {
    const sp = this.adb.subprocess.shellProtocol;
    if (sp?.isSupported) {
      const r = await sp.spawnWaitText(command);
      return r.stdout + (r.stderr ? r.stderr : "");
    }
    return this.adb.subprocess.noneProtocol.spawnWaitText(command);
  }

  async info(): Promise<DeviceInfo> {
    const out = await this.shell(
      [
        "echo @@props; getprop",
        "echo @@kernel; uname -r",
        "echo @@wm; wm size; wm density",
        "echo @@mem; head -n 1 /proc/meminfo",
        "echo @@cpu; ls -d /sys/devices/system/cpu/cpu[0-9]* | wc -l",
        "echo @@su; (command -v su || ls /system/xbin/su /sbin/su) 2>/dev/null",
      ].join("; "),
    );
    const s = sections(out);
    const p = parseGetprop(s.props ?? "");
    this.#sdk = Number(p["ro.build.version.sdk"]) || 0;
    const wm = s.wm ?? "";
    const size = /Override size:\s*(\d+)x(\d+)/.exec(wm) ?? /Physical size:\s*(\d+)x(\d+)/.exec(wm);
    const dens = /Override density:\s*(\d+)/.exec(wm) ?? /Physical density:\s*(\d+)/.exec(wm);
    const lockState = p["ro.boot.flash.locked"] ?? p["ro.boot.verifiedbootstate"];
    const socModel = p["ro.soc.model"] || p["ro.board.platform"] || p["ro.hardware.chipname"] || p["ro.hardware"] || "";
    return {
      manufacturer: p["ro.product.manufacturer"] || p["ro.product.vendor.manufacturer"] || "Unknown",
      brand: p["ro.product.brand"] || "",
      model: p["ro.product.model"] || p["ro.product.vendor.model"] || this.usbName,
      marketName: p["ro.product.marketname"] || p["ro.config.marketing_name"] || p["ro.product.vendor.marketname"] || p["ro.product.model"] || this.usbName,
      codename: p["ro.product.device"] || p["ro.build.product"] || "",
      androidVersion: p["ro.build.version.release_or_codename"] || p["ro.build.version.release"] || "?",
      sdk: this.#sdk,
      securityPatch: p["ro.build.version.security_patch"] || "",
      buildId: p["ro.build.display.id"] || p["ro.build.id"] || "",
      fingerprint: p["ro.build.fingerprint"] || "",
      abi: p["ro.product.cpu.abi"] || "",
      socModel,
      socName: socName(p["ro.soc.model"], p["ro.board.platform"], p["ro.hardware.chipname"], p["ro.hardware"]),
      hardware: p["ro.hardware"] || "",
      kernel: (s.kernel ?? "").trim(),
      serial: this.serial,
      screen: { width: Number(size?.[1] ?? 0), height: Number(size?.[2] ?? 0), density: Number(dens?.[1] ?? 0) },
      bootloaderLocked: lockState === undefined ? null : lockState === "1" || lockState === "green",
      slot: p["ro.boot.slot_suffix"] || null,
      verifiedBoot: p["ro.boot.verifiedbootstate"] || null,
      totalRamKb: parseMeminfo(s.mem ?? "").totalKb,
      cpuCores: Number((s.cpu ?? "").trim()) || 0,
      // shell() appends stderr after stdout, i.e. into this last section; only count a real su path.
      rooted: /\/su\s*$/m.test(s.su ?? ""),
    };
  }

  async vitals(): Promise<Vitals> {
    const out = await this.shell(
      [
        "echo @@stat; head -n 1 /proc/stat",
        "echo @@mem; cat /proc/meminfo",
        "echo @@bat; dumpsys battery",
        "echo @@cur; cat /sys/class/power_supply/battery/current_now 2>/dev/null",
        "echo @@df; df -k /data",
        "echo @@up; cat /proc/uptime",
        "echo @@freq; cat /sys/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_cur_freq 2>/dev/null",
        'echo @@therm; for z in /sys/class/thermal/thermal_zone*; do echo "$(cat $z/type 2>/dev/null) $(cat $z/temp 2>/dev/null)"; done',
        "echo @@fg; dumpsys activity activities 2>/dev/null | grep -m1 -E 'topResumedActivity|mResumedActivity'",
      ].join("; "),
    );
    const s = sections(out);
    let thermal: number | null = null;
    for (const line of (s.therm ?? "").split("\n")) {
      const [type, raw] = line.trim().split(/\s+/);
      if (!type || !raw || !/cpu|soc|tsens|mtktscpu|ap|big|little|gpu/i.test(type)) continue;
      let t = Number(raw);
      if (!Number.isFinite(t)) continue;
      if (t > 1000) t /= 1000;
      if (t > 5 && t < 130) thermal = Math.max(thermal ?? 0, t);
    }
    const fg = /([a-zA-Z][\w.]+)\/[\w.$]+/.exec(s.fg ?? "")?.[1] ?? null;
    return {
      at: Date.now(),
      cpu: parseCpuStat(s.stat ?? "cpu 0 0 0 0"),
      mem: parseMeminfo(s.mem ?? ""),
      battery: parseBattery(s.bat ?? "", s.cur),
      storage: parseDf(s.df ?? ""),
      uptimeSec: Number((s.up ?? "0").trim().split(/\s+/)[0]) || 0,
      coreFreqsMhz: (s.freq ?? "").split("\n").map((l) => Number(l.trim()) / 1000).filter((n) => Number.isFinite(n) && n > 0),
      thermalC: thermal,
      foreground: fg,
    };
  }

  async processes() {
    const out = await this.shell("top -b -n 1 -m 60 -o PID,USER,%CPU,%MEM,RES,ARGS 2>/dev/null");
    return parseTop(out);
  }

  async openPty(): Promise<Pty> {
    const sp = this.adb.subprocess.shellProtocol;
    const proc = sp?.isSupported ? await sp.pty({ terminalType: "xterm-256color" }) : await this.adb.subprocess.noneProtocol.pty();
    const writer = proc.input.getWriter();
    // Output that arrives before onData is attached (the first prompt) is buffered, not dropped.
    let dataCb: ((d: Uint8Array) => void) | undefined;
    let exitCb: (() => void) | undefined;
    let exited = false;
    const pending: Uint8Array[] = [];
    (async () => {
      const reader = proc.output.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (dataCb) dataCb(value);
          else pending.push(value);
        }
      } catch {
        /* closed */
      }
      exited = true;
      exitCb?.();
    })();
    return {
      write: (d) => void writer.write(enc.encode(d)).catch(() => {}),
      resize: (cols, rows) => {
        if ("resize" in proc) void (proc as { resize(r: number, c: number): Promise<void> }).resize(rows, cols).catch(() => {});
      },
      onData: (cb) => {
        dataCb = cb as (d: Uint8Array) => void;
        pending.splice(0).forEach((c) => cb(c));
      },
      onExit: (cb) => {
        exitCb = cb;
        if (exited) cb();
      },
      kill: () => void Promise.resolve(proc.kill()).catch(() => {}),
    };
  }

  logcat(onLines: (lines: LogLine[]) => void, onError?: (e: unknown) => void): () => void {
    let stopped = false;
    let kill: (() => void) | undefined;
    (async () => {
      const proc = await this.adb.subprocess.noneProtocol.spawn(["logcat", "-v", "threadtime", "-T", "400"]);
      kill = () => void Promise.resolve(proc.kill()).catch(() => {});
      if (stopped) return kill();
      const reader = proc.output.getReader();
      const dec = new TextDecoder();
      let rest = "";
      let batch: LogLine[] = [];
      const flush = setInterval(() => {
        if (batch.length) {
          onLines(batch);
          batch = [];
        }
      }, 120);
      try {
        while (!stopped) {
          const { done, value } = await reader.read();
          if (done) break;
          rest += dec.decode(value, { stream: true });
          const lines = rest.split("\n");
          rest = lines.pop() ?? "";
          for (const l of lines) {
            const parsed = parseLogLine(l.replace(/\r$/, ""));
            if (parsed) batch.push(parsed);
          }
        }
      } finally {
        clearInterval(flush);
        if (batch.length) onLines(batch);
      }
    })().catch((e) => !stopped && onError?.(e));
    return () => {
      stopped = true;
      kill?.();
    };
  }

  async packages(): Promise<AppPackage[]> {
    const out = await this.shell(
      "echo @@all; pm list packages -f -u; echo @@inst; pm list packages; echo @@sys; pm list packages -s; echo @@dis; pm list packages -d; echo @@uid; pm list packages -U",
    );
    const s = sections(out);
    const names = (txt = "") => new Set(txt.split("\n").map((l) => l.replace(/^package:/, "").trim().split(/\s/)[0]).filter(Boolean));
    const inst = names(s.inst);
    const sys = names(s.sys);
    const dis = names(s.dis);
    const uids = new Map<string, number>();
    for (const l of (s.uid ?? "").split("\n")) {
      const m = /^package:(\S+)\s+uid:(\d+)/.exec(l.trim());
      if (m) uids.set(m[1], Number(m[2]));
    }
    const res: AppPackage[] = [];
    for (const raw of (s.all ?? "").split("\n")) {
      const l = raw.trim().replace(/^package:/, "");
      const i = l.lastIndexOf("=");
      if (i < 0) continue;
      const name = l.slice(i + 1);
      const path = l.slice(0, i);
      const system = sys.has(name) || /^\/(system|product|vendor|system_ext|odm|apex)\//.test(path);
      res.push({ name, path, system, enabled: !dis.has(name), installed: inst.has(name), uid: uids.get(name) });
    }
    return res.sort((a, b) => a.name.localeCompare(b.name));
  }

  async packageDetails(name: string) {
    return parsePackageDump(name, await this.shell(`dumpsys package ${shellQuote(name)}`));
  }

  async packageAction(name: string, action: PackageAction, system = true): Promise<string> {
    const q = shellQuote(name);
    const cmd: Record<PackageAction, string> = {
      disable: `pm disable-user --user 0 ${q}`,
      enable: `pm enable ${q}`,
      uninstall: system ? `pm uninstall -k --user 0 ${q}` : `pm uninstall --user 0 ${q}`,
      restore: `cmd package install-existing ${q} 2>/dev/null || pm install-existing ${q}`,
      "force-stop": `am force-stop ${q} && echo Stopped`,
      "clear-data": `pm clear ${q}`,
      launch: `monkey -p ${q} -c android.intent.category.LAUNCHER 1`,
    };
    const out = (await this.shell(cmd[action])).trim();
    if (/Failure|Exception|Error:|not found|No activities found/i.test(out)) throw new Error(out.split("\n").slice(-2).join(" "));
    return out;
  }

  async #withSync<T>(fn: (sync: AdbSync) => Promise<T>): Promise<T> {
    const sync = await this.adb.sync();
    try {
      return await fn(sync);
    } finally {
      await sync.dispose();
    }
  }

  #progressStream(file: File, onProgress?: (p: Progress) => void) {
    let sent = 0;
    const total = file.size;
    return file.stream().pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, c) {
          sent += chunk.byteLength;
          onProgress?.({ sent, total });
          c.enqueue(chunk);
        },
      }),
    );
  }

  async installApk(file: File, onProgress?: (p: Progress) => void): Promise<string> {
    const tmp = `/data/local/tmp/orbit_${Date.now()}.apk`;
    await this.#withSync((sync) => sync.write({ filename: tmp, file: this.#progressStream(file, onProgress) as never, permission: 0o644 }));
    try {
      const out = (await this.shell(`pm install -r -t ${tmp}`)).trim();
      if (!/Success/.test(out)) throw new Error(out || "Install failed");
      return out;
    } finally {
      void this.shell(`rm -f ${tmp}`).catch(() => {});
    }
  }

  async ls(path: string): Promise<FileEntry[]> {
    const entries = await this.#withSync((sync) => sync.readdir(path));
    const base = path.endsWith("/") ? path : path + "/";
    return entries
      .filter((e) => e.name !== "." && e.name !== "..")
      .map((e) => ({
        name: e.name,
        path: base + e.name,
        type: e.type === LinuxFileType.Directory ? "dir" : e.type === LinuxFileType.Link ? "link" : "file",
        size: Number(e.size),
        mtime: Number(e.mtime) * 1000,
        mode: e.permission,
      }));
  }

  async pull(path: string, onProgress?: (p: Progress) => void): Promise<Blob> {
    return this.#withSync(async (sync) => {
      const st = await sync.lstat(path).catch(() => undefined);
      const total = st ? Number(st.size) : 0;
      let sent = 0;
      const chunks = await readAll(sync.read(path) as unknown as ReadableStream<Uint8Array>, (n) => {
        sent += n;
        onProgress?.({ sent, total });
      });
      return new Blob(chunks as BlobPart[]);
    });
  }

  async push(dir: string, file: File, onProgress?: (p: Progress) => void) {
    const filename = (dir.endsWith("/") ? dir : dir + "/") + file.name;
    await this.#withSync((sync) =>
      sync.write({ filename, file: this.#progressStream(file, onProgress) as never, permission: 0o664, mtime: Math.floor(file.lastModified / 1000) }),
    );
  }

  async rm(path: string) {
    // rm -f is silent on success; anything printed is a failure (permission denied, read-only fs).
    const out = (await this.adb.rm(path, { recursive: true, force: true })).trim();
    if (out) throw new Error(out.split("\n")[0]);
  }
  async mkdir(path: string) {
    const out = await this.shell(`mkdir -p ${shellQuote(path)}`);
    if (out.trim()) throw new Error(out.trim());
  }
  async rename(from: string, to: string) {
    const out = await this.shell(`mv ${shellQuote(from)} ${shellQuote(to)}`);
    if (out.trim()) throw new Error(out.trim());
  }

  async screenshot(): Promise<Blob> {
    const bytes = await this.adb.subprocess.noneProtocol.spawnWait("screencap -p");
    return new Blob([bytes as BlobPart], { type: "image/png" });
  }

  async reboot(mode: RebootMode) {
    const p = this.adb.power;
    const run: Record<RebootMode, () => Promise<string>> = {
      system: () => p.reboot(),
      bootloader: () => p.bootloader(),
      recovery: () => p.recovery(),
      fastboot: () => p.fastboot(),
      sideload: () => p.sideload(),
      edl: () => p.qualcommEdlMode(),
      download: () => p.samsungOdin(),
      poweroff: () => p.powerOff(),
    };
    await run[mode]().catch(() => {
      /* the connection drops as the device reboots */
    });
  }


  async installSplitApks(files: File[], onProgress?: (p: Progress) => void): Promise<string> {
    if (files.length === 1) return this.installApk(files[0], onProgress);
    const total = files.reduce((a, f) => a + f.size, 0);
    const stamp = Date.now();
    const remote: string[] = [];
    let done = 0;
    try {
      for (const [i, f] of files.entries()) {
        const path = `/data/local/tmp/orbit_${stamp}_${i}.apk`;
        await this.#withSync((sync) =>
          sync.write({ filename: path, file: this.#progressStream(f, (p) => onProgress?.({ sent: done + p.sent, total })) as never, permission: 0o644 }),
        );
        done += f.size;
        remote.push(path);
      }
      const created = await this.shell(`pm install-create -r -t -S ${total}`);
      const sid = /\[(\d+)\]/.exec(created)?.[1];
      if (!sid) throw new Error(created.trim() || "pm install-create failed");
      for (const [i, path] of remote.entries()) {
        const out = await this.shell(`pm install-write -S ${files[i].size} ${sid} ${i}_split.apk ${path}`);
        if (!/Success/i.test(out)) {
          await this.shell(`pm install-abandon ${sid}`).catch(() => "");
          throw new Error(out.trim() || `Writing split ${i} failed`);
        }
      }
      const out = (await this.shell(`pm install-commit ${sid}`)).trim();
      if (!/Success/.test(out)) throw new Error(out || "Install failed");
      return out;
    } finally {
      if (remote.length) void this.shell(`rm -f ${remote.join(" ")}`).catch(() => {});
    }
  }

  async apkFiles(name: string): Promise<ApkFile[]> {
    const out = await this.shell(`pm path ${shellQuote(name)}`);
    const paths = out.split("\n").map((l) => l.trim().replace(/^package:/, "")).filter((l) => l.endsWith(".apk"));
    if (!paths.length) throw new Error(out.trim() || "No APK found");
    return this.#withSync(async (sync) => {
      const res: ApkFile[] = [];
      for (const path of paths) {
        const st = await sync.lstat(path).catch(() => undefined);
        res.push({ path, name: path.slice(path.lastIndexOf("/") + 1), size: st ? Number(st.size) : 0 });
      }
      return res;
    });
  }

  async permissions(name: string): Promise<PermissionState[]> {
    return parsePermissions(await this.shell(`dumpsys package ${shellQuote(name)}`));
  }

  async setPermission(name: string, permission: string, grant: boolean) {
    const out = (await this.shell(`pm ${grant ? "grant" : "revoke"} ${shellQuote(name)} ${shellQuote(permission)}`)).trim();
    if (out) throw new Error(out.split("\n").find((l) => /Exception|Error|not/i.test(l)) ?? out);
  }

  async props() {
    return parseGetprop(await this.shell("getprop"));
  }

  async settingsList(): Promise<SystemSetting[]> {
    const s = sections(await this.shell("echo @@global; settings list global; echo @@secure; settings list secure; echo @@system; settings list system"));
    return [...parseSettings("global", s.global ?? ""), ...parseSettings("secure", s.secure ?? ""), ...parseSettings("system", s.system ?? "")];
  }

  async putSetting({ namespace, key, value }: SystemSetting) {
    const out = (await this.shell(`settings put ${namespace} ${shellQuote(key)} ${shellQuote(value)}`)).trim();
    if (out) throw new Error(out);
  }

  async features() {
    const out = await this.shell("pm list features");
    return out
      .split("\n")
      .map((l) => l.trim().replace(/^feature:/, ""))
      .filter(Boolean)
      .sort();
  }

  /**
   * Push before every start: with the default `cleanup` the server unlinks its own jar as soon
   * as it runs, so a second session on the same connection would find nothing to launch.
   */
  async #pushServer() {
    serverBytes ??= fetch(`${import.meta.env.BASE_URL}scrcpy-server`).then(async (r) => {
      if (!r.ok) throw new Error("Could not load the bundled scrcpy server.");
      return new Uint8Array(await r.arrayBuffer());
    });
    const bytes = await serverBytes.catch((e) => {
      serverBytes = undefined;
      throw e;
    });
    await AdbScrcpyClient.pushServer(this.adb, new Blob([bytes as BlobPart]).stream() as never);
  }

  async listCameras(): Promise<CameraInfo[]> {
    if (this.#sdk && this.#sdk < 31) throw new Error("Camera streaming needs Android 12 or newer.");
    await this.#pushServer();
    // Keep video/audio/control at their defaults: the server prints the list and exits before
    // opening any socket, so `start` must be left waiting for one and then reject with the
    // output (with all three disabled it would resolve immediately with nothing to read).
    const options = new AdbScrcpyOptionsLatest({ listCameras: true, logLevel: "info", scid: ScrcpyInstanceId.random(), tunnelForward: this.transport === "adb" } as never, { version: SCRCPY_VERSION });
    try {
      const client = await AdbScrcpyClient.start(this.adb, DefaultServerPath, options);
      await client.close();
      return [];
    } catch (e) {
      if (e instanceof AdbScrcpyExitedError) {
        // `output` keeps filling for a moment after the exit is noticed.
        await new Promise((r) => setTimeout(r, 150));
        const cams = e.output.map(parseCameraLine).filter((c): c is CameraInfo => !!c);
        if (!cams.length && e.output.some((l) => /ERROR/.test(l))) throw new Error(e.output.filter((l) => /ERROR|Exception/.test(l)).join(" ").slice(0, 300));
        return cams;
      }
      throw e;
    }
  }

  async camera(opts: CameraOptions): Promise<CameraSession> {
    if (this.#sdk && this.#sdk < 31) throw new Error("Camera streaming needs Android 12 or newer.");
    const { session } = await this.#startStream(
      {
        videoSource: "camera",
        cameraId: opts.cameraId,
        cameraFacing: opts.cameraId ? undefined : opts.facing,
        cameraSize: opts.size,
        cameraAr: opts.size ? undefined : opts.aspect,
        maxSize: opts.size ? 0 : (opts.maxSize ?? 1920),
        cameraFps: opts.fps,
        videoBitRate: opts.bitRate,
        audio: !!opts.mic,
        audioSource: "mic",
        control: false,
      },
      !!opts.mic,
      "Camera",
    );
    return session;
  }

  /** Start scrcpy, wire up the video decoder and (optionally) audio. */
  async #startStream(init: Record<string, unknown>, wantAudio: boolean, label: string) {
    if (!WebCodecsVideoDecoder.isSupported) throw new Error("This browser has no WebCodecs support. Use a recent Chromium browser.");
    await this.#pushServer();
    if (!this.#sdk) await this.info().catch(() => {});
    const audio = wantAudio && this.#sdk >= 30;
    const audioCodec = audioDecoderSupported() ? "opus" : "raw";
    const options = new AdbScrcpyOptionsLatest(
      {
        stayAwake: true,
        powerOffOnClose: false,
        clipboardAutosync: false,
        logLevel: "info",
        // A per-session socket name, as scrcpy itself does, so a restart (new quality/camera) can't
        // collide with the previous server that is still shutting down.
        scid: ScrcpyInstanceId.random(),
        // through Google's adb server there's no page-side listener for reverse tunnels
        tunnelForward: this.transport === "adb",
        ...init,
        audio,
        audioCodec,
      } as never,
      { version: SCRCPY_VERSION },
    );
    const client = await AdbScrcpyClient.start(this.adb, DefaultServerPath, options);
    // The server's stdout must be read or it can stall once its buffer fills.
    void client.output
      .pipeTo(new WritableStream({ write: (line) => void (/ERROR|WARN/.test(line) && console.warn(line)) }) as never)
      .catch(() => {});
    try {
      return await this.#wireStream(client, options, audio, audioCodec, wantAudio, label);
    } catch (e) {
      await client.close().catch(() => {});
      throw e;
    }
  }

  async #wireStream(client: AdbScrcpyClient<AdbScrcpyOptionsLatest<boolean>>, options: AdbScrcpyOptionsLatest<boolean>, audio: boolean, audioCodec: "opus" | "raw", wantAudio: boolean, label: string) {
    const video = await client.videoStream;
    if (!video) throw new Error("The scrcpy server did not open a video stream.");
    const renderer = WebGLVideoFrameRenderer.isSupported ? new WebGLVideoFrameRenderer(undefined, true) : new BitmapVideoFrameRenderer();
    const decoder = new WebCodecsVideoDecoder({ codec: video.metadata.codec, renderer });
    void video.stream.pipeTo(decoder.writable as never).catch(() => {});
    const canvas = renderer.canvas as HTMLCanvasElement;

    let player: AudioPlayer | null = null;
    let audioError: string | undefined = wantAudio && !audio ? "Audio forwarding needs Android 11 or newer." : undefined;
    const audioMeta = audio ? await client.audioStream : undefined;
    if (audioMeta?.type === "success") {
      player = new AudioPlayer(audioCodec === "opus" ? "Opus · WebCodecs" : "PCM s16le");
      void pumpAudio(audioMeta.stream as never, audioCodec, player);
    } else if (audioMeta?.type === "errored") audioError = "The device refused audio capture (some OEM builds block it).";

    const size = { width: video.width || 1, height: video.height || 1 };
    const listeners = new Set<(w: number, h: number) => void>();
    decoder.sizeChanged(({ width, height }) => {
      size.width = width;
      size.height = height;
      listeners.forEach((l) => l(width, height));
    });
    let lastFrames = 0;
    let lastAt = performance.now();
    let fps = 0;
    const session: VideoSession = {
      canvas,
      size,
      audio: player,
      audioError,
      onResize(cb) {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      snapshot: () => decoder.snapshot(),
      stats(): MirrorStats {
        const now = performance.now();
        if (now - lastAt >= 900) {
          fps = ((decoder.framesRendered - lastFrames) * 1000) / (now - lastAt);
          lastFrames = decoder.framesRendered;
          lastAt = now;
        }
        return { fps, frames: decoder.framesRendered, dropped: decoder.framesSkipped, width: size.width, height: size.height, codec: `${label} · H.264 · WebCodecs` };
      },
      ended: client.exited,
      async stop() {
        try {
          await client.close();
        } finally {
          decoder.dispose();
          await player?.close();
        }
      },
    };
    return { client, session, options };
  }

  async mirror(opts: MirrorOptions): Promise<MirrorSession> {
    const { client, session, options } = await this.#startStream(
      { control: true, maxSize: opts.maxSize, videoBitRate: opts.bitRate, maxFps: opts.maxFps },
      !!opts.audio,
      "Screen",
    );
    const size = session.size;
    const controller = client.controller!;
    const clipboardType = new ScrcpyControlMessageTypeMap(options).get(ScrcpyControlMessageType.SetClipboard);
    if (opts.turnScreenOff) void controller.setScreenPowerMode(AndroidScreenPowerMode.Off);

    const keyMap: Record<NavKey, number> = {
      back: AndroidKeyCode.AndroidBack,
      home: AndroidKeyCode.AndroidHome,
      recents: AndroidKeyCode.AndroidAppSwitch,
      power: AndroidKeyCode.Power,
      "volume-up": AndroidKeyCode.VolumeUp,
      "volume-down": AndroidKeyCode.VolumeDown,
      menu: AndroidKeyCode.ContextMenu,
      mute: 164,
    };
    const press = async (keyCode: number) => {
      await controller.injectKeyCode({ action: AndroidKeyEventAction.Down, keyCode: keyCode as AndroidKeyCode, repeat: 0, metaState: 0 });
      await controller.injectKeyCode({ action: AndroidKeyEventAction.Up, keyCode: keyCode as AndroidKeyCode, repeat: 0, metaState: 0 });
    };
    const actionMap = { down: AndroidMotionEventAction.Down, move: AndroidMotionEventAction.Move, up: AndroidMotionEventAction.Up } as const;

    return {
      ...session,
      touch(action, x, y) {
        void controller
          .injectTouch({
            action: actionMap[action],
            pointerId: ScrcpyPointerId.Finger,
            pointerX: x * size.width,
            pointerY: y * size.height,
            videoWidth: size.width,
            videoHeight: size.height,
            pressure: action === "up" ? 0 : 1,
            actionButton: 0,
            buttons: 0,
          })
          .catch(() => {});
      },
      scroll(x, y, dx, dy) {
        void controller
          .injectScroll({ pointerX: x * size.width, pointerY: y * size.height, videoWidth: size.width, videoHeight: size.height, scrollX: -dx, scrollY: -dy, buttons: 0 })
          .catch(() => {});
      },
      key: (k) => void (k === "back" ? (async () => {
        await controller.backOrScreenOn(AndroidKeyEventAction.Down);
        await controller.backOrScreenOn(AndroidKeyEventAction.Up);
      })() : press(keyMap[k])).catch(() => {}),
      keycode: (code, action, meta = 0) =>
        void controller
          .injectKeyCode({ action: action === "down" ? AndroidKeyEventAction.Down : AndroidKeyEventAction.Up, keyCode: code as AndroidKeyCode, repeat: 0, metaState: meta as never })
          .catch(() => {}),
      text: (t) => void controller.injectText(t).catch(() => {}),
      rotate: () => void controller.rotateDevice().catch(() => {}),
      notifications: (open) => void (open ? controller.expandNotificationPanel() : controller.collapseNotificationPanel()).catch(() => {}),
      screenPower: (on) => void controller.setScreenPowerMode(on ? AndroidScreenPowerMode.Normal : AndroidScreenPowerMode.Off).catch(() => {}),
      // `controller.setClipboard` needs the ack handler that only exists with clipboardAutosync on
      // (it throws otherwise), so send the un-acknowledged (sequence 0) message directly.
      setClipboard: (content) =>
        void controller
          .write(ScrcpySetClipboardControlMessage.serialize({ type: clipboardType, sequence: 0n, paste: true, content }))
          .catch(() => {}),
    };
  }

  async close() {
    await this.adb.close();
  }
}
