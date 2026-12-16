import { AudioPlayer, demoSynth } from "./audio";
import { DEMO_CAMERAS, DEMO_FEATURES, DEMO_SETTINGS, DemoCamera } from "./demo-camera";
import { DemoScreen } from "./demo-screen";
import { DEMO_PACKAGES } from "./knowledge";
import { makeLogLine } from "./parse";
import type {
  ApkFile,
  AppPackage,
  CameraInfo,
  CameraOptions,
  CameraSession,
  PermissionState,
  SystemSetting,
  DeviceClient,
  DeviceInfo,
  FileEntry,
  LogLevel,
  LogLine,
  MirrorOptions,
  MirrorSession,
  PackageAction,
  PackageDetails,
  ProcessInfo,
  Progress,
  Pty,
  RebootMode,
  Vitals,
} from "./types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (ms: number) => sleep(ms * (0.6 + Math.random() * 0.8));

/* ------------------------------------------------------------------ */
/* Virtual filesystem                                                  */
/* ------------------------------------------------------------------ */
interface VNode {
  type: "dir" | "file" | "link";
  size: number;
  mtime: number;
  target?: string;
  children?: Map<string, VNode>;
  content?: Blob | string;
}

const DAY = 86_400_000;
function dir(children: Record<string, VNode> = {}, ago = 30): VNode {
  return { type: "dir", size: 3488, mtime: Date.now() - ago * DAY, children: new Map(Object.entries(children)) };
}
function file(size: number, ago = 5, content?: string): VNode {
  return { type: "file", size, mtime: Date.now() - ago * DAY - Math.random() * DAY, content };
}

function buildFs(): VNode {
  const photos: Record<string, VNode> = {};
  for (let i = 0; i < 18; i++) photos[`IMG_202612${String(1 + (i % 14)).padStart(2, "0")}_${String(90000 + i * 731)}.jpg`] = file(2_400_000 + i * 97_000, i * 0.8);
  const shots: Record<string, VNode> = {};
  for (let i = 0; i < 7; i++) shots[`Screenshot_20261${2 - (i % 2)}${10 + i}_1${i}4521.png`] = file(780_000 + i * 31_000, i);
  const sd = dir({
    Alarms: dir(),
    Android: dir({ data: dir(), media: dir(), obb: dir() }, 200),
    DCIM: dir({ Camera: dir(photos, 1), Screenshots: dir(shots, 2) }),
    Documents: dir({
      "notes.txt": file(412, 3, "Orbit demo notes\n================\n\n• Drag files onto this window to upload them.\n• Click an image to preview it.\n• Everything here lives in memory and resets on reload.\n"),
      "Invoice-2026-11.pdf": file(184_220, 21),
      "Resume.pdf": file(96_400, 60),
      "build.gradle.kts": file(1_820, 9, 'plugins {\n    id("com.android.application")\n    kotlin("android")\n}\n\nandroid {\n    namespace = "dev.orbit.demo"\n    compileSdk = 36\n}\n'),
    }),
    Download: dir({
      "orbit-sample.apk": file(4_812_000, 2),
      "wallpaper-aurora.png": file(1_240_000, 4),
      "podcast-ep42.mp3": file(38_400_000, 6),
      "dataset.csv": file(2_310, 1, "device,model,android\nS25 Ultra,SM-S938B,16\nPixel 9 Pro,GZC4K,16\nNothing 3,A024,15\n"),
    }),
    Movies: dir({ "trip-2026.mp4": file(412_000_000, 40) }),
    Music: dir({ "Night Drive.flac": file(32_000_000, 80), "Signals.mp3": file(8_200_000, 81) }),
    Notifications: dir(),
    Pictures: dir({ Wallpapers: dir({ "aurora.png": file(1_240_000, 4) }) }),
    Podcasts: dir(),
    Recordings: dir({ "Meeting 2026-12-11.m4a": file(12_400_000, 4) }),
    Ringtones: dir(),
  });
  return dir(
    {
      sdcard: { type: "link", size: 0, mtime: Date.now() - 400 * DAY, target: "/storage/emulated/0" },
      storage: dir({ emulated: dir({ "0": sd }), self: dir() }, 400),
      data: dir({}, 400),
      system: dir(
        {
          app: dir(),
          bin: dir(),
          etc: dir(),
          fonts: dir(),
          framework: dir(),
          lib64: dir(),
          "priv-app": dir(),
          "build.prop": file(4_880, 400, "ro.system.build.version.release=16\nro.system.build.version.sdk=36\nro.product.system.brand=samsung\n"),
        },
        400,
      ),
      vendor: dir({}, 400),
      product: dir({}, 400),
      apex: dir({}, 400),
      proc: dir({}, 0),
      dev: dir({}, 0),
      sys: dir({}, 0),
      "init.rc": file(2_048, 400),
    },
    400,
  );
}

/* ------------------------------------------------------------------ */
/* Demo device                                                         */
/* ------------------------------------------------------------------ */
const USER_APPS = [
  "com.spotify.music",
  "com.whatsapp",
  "org.telegram.messenger",
  "com.discord",
  "com.figma.mirror",
  "com.notion.id",
  "com.duolingo",
  "com.strava",
  "md.obsidian",
  "org.mozilla.firefox",
  "com.termux",
  "com.github.android",
];

const LOG_TEMPLATES: [LogLevel, string, string][] = [
  ["I", "ActivityManager", "Start proc {pid}:{pkg}/u0a{uid} for service {{pkg}/.SyncService}"],
  ["D", "WindowManager", "relayoutWindow: Window{{hex} u0 {pkg}/.MainActivity} viewVisibility=0"],
  ["I", "SurfaceFlinger", "Display 0 HWC layers: 4, client composition: 0, refresh 120.00 Hz"],
  ["D", "InputDispatcher", "Delivering touch to (server) action: 0x0, toolType: 1"],
  ["W", "NetworkMonitor/100", "PROBE_DNS connectivitycheck.gstatic.com 21ms OK"],
  ["I", "BatteryService", "level:{bat} scale:100 temp:{temp} voltage:4123 health:2"],
  ["D", "BluetoothAdapter", "isLeEnabled(): ON"],
  ["E", "chatty", "uid=1000(system) Binder:1572_14 identical 3 lines"],
  ["V", "AudioFlinger", "mixer(0x{hex}) throttle end: throttle time(12)"],
  ["I", "PackageManager", "Package {pkg} codePath changed; rescanning"],
  ["W", "ActivityTaskManager", "Background activity start [callingPackage: {pkg}; callingUid: {uid}] blocked"],
  ["E", "AndroidRuntime", "FATAL EXCEPTION: main Process: {pkg}, PID: {pid} java.lang.IllegalStateException: Demo crash"],
  ["D", "OrbitDemo", "Simulated log line #{n} · logcat streaming works without hardware"],
  ["I", "wpa_supplicant", "wlan0: CTRL-EVENT-SIGNAL-CHANGE above=1 signal=-48 noise=-92 txrate=1200900"],
  ["D", "ThermalService", "skin temperature {temp2}°C status NONE"],
  ["W", "JobScheduler", "Job {uid} running for 600s: com.google.android.gms/.chimera.GmsIntentOperationService"],
  ["F", "libc", "Fatal signal 11 (SIGSEGV), code 1 (SEGV_MAPERR) fault addr 0x0 in tid {pid} (RenderThread)"],
  ["I", "GnssLocationProvider", "reportLocation: accuracy 3.2m, satellites 24/38"],
];

/** What makes one simulated phone different from another. */
export interface DemoProfile {
  key: string;
  manufacturer: string;
  brand: string;
  model: string;
  marketName: string;
  codename: string;
  product: string;
  serial: string;
  android: string;
  sdk: number;
  buildId: string;
  incremental: string;
  socModel: string;
  socName: string;
  hardware: string;
  platform: string;
  screen: { width: number; height: number; density: number };
  totalRamKb: number;
  battery: number;
  charging: boolean;
  launcher: string;
  /** Wallpaper tint of the rendered screen (hue, 0–360). */
  hue: number;
  /** The rendered screen starts in landscape (tablets). */
  landscape?: boolean;
}

export const DEMO_PROFILES: DemoProfile[] = [
  {
    key: "orbit",
    manufacturer: "Samsung",
    brand: "samsung",
    model: "SM-S938B",
    marketName: "Galaxy S25 Ultra",
    codename: "pa3q",
    product: "pa3qxxx",
    serial: "R5CX2DEMO01",
    android: "16",
    sdk: 36,
    buildId: "BP2A.250605.031.A2",
    incremental: "S938BXXU5BYK1",
    socModel: "SM8750",
    socName: "Snapdragon 8 Elite for Galaxy",
    hardware: "qcom",
    platform: "sun",
    screen: { width: 1440, height: 3120, density: 600 },
    totalRamKb: 11_843_472,
    battery: 78,
    charging: true,
    launcher: "com.sec.android.app.launcher",
    hue: 252,
  },
  {
    key: "pixel",
    manufacturer: "Google",
    brand: "google",
    model: "Pixel 9 Pro",
    marketName: "Pixel 9 Pro",
    codename: "caiman",
    product: "caiman",
    serial: "4B181FDAP00D3M",
    android: "16",
    sdk: 36,
    buildId: "BP3A.251105.015",
    incremental: "14271605",
    socModel: "Tensor G4",
    socName: "Google Tensor G4",
    hardware: "caiman",
    platform: "zumapro",
    screen: { width: 1280, height: 2856, density: 495 },
    totalRamKb: 15_727_640,
    battery: 54,
    charging: false,
    launcher: "com.google.android.apps.nexuslauncher",
    hue: 165,
  },
  {
    key: "tab",
    manufacturer: "Samsung",
    brand: "samsung",
    model: "SM-X920",
    marketName: "Galaxy Tab S10 Ultra",
    codename: "gts10u",
    product: "gts10uwifixx",
    serial: "R52XA0DEMO03",
    android: "15",
    sdk: 35,
    buildId: "AP3A.240905.015.A2",
    incremental: "X920XXS4BYJ2",
    socModel: "MT6989",
    socName: "MediaTek Dimensity 9300+",
    hardware: "mt6989",
    platform: "mt6989",
    screen: { width: 1848, height: 2960, density: 340 },
    totalRamKb: 11_843_472,
    battery: 91,
    charging: true,
    launcher: "com.sec.android.app.launcher",
    hue: 25,
    landscape: true,
  },
];

export class DemoDeviceClient implements DeviceClient {
  readonly transport = "demo" as const;
  readonly id: string;
  readonly serial: string;
  readonly profile: DemoProfile;
  #disconnect!: () => void;
  readonly disconnected = new Promise<void>((r) => (this.#disconnect = r));
  #fs = buildFs();
  #pkgs: AppPackage[];
  #cpu = { total: 1e7, idle: 8e6 };
  #t0 = Date.now();
  #battery: number;
  #charging: boolean;
  #load = 0.18;
  #settings = new Map<string, string>(DEMO_SETTINGS.map(([ns, k, v]) => [`${ns}:${k}`, v]));
  #grants = new Map<string, Map<string, boolean>>();

  constructor(profile: DemoProfile = DEMO_PROFILES[0]) {
    this.profile = profile;
    this.id = `demo:${profile.key}`;
    this.serial = profile.serial;
    this.#battery = profile.battery;
    this.#charging = profile.charging;
    const sys = DEMO_PACKAGES.filter((p) => !p.startsWith("com.miui") && !p.startsWith("com.xiaomi") && !p.startsWith("com.heytap") && !p.startsWith("com.coloros") && !p.startsWith("com.oplus") && !p.startsWith("com.oneplus") && !p.startsWith("com.realme") && !p.startsWith("com.mi."));
    const extra = ["com.android.carrierconfig", "com.android.wallpaper.livepicker", "com.samsung.android.app.aodservice", "com.android.hotspot2.osulogin", "com.android.egg", "com.samsung.android.svoiceime"];
    this.#pkgs = [
      ...[...sys, ...extra].map((name, i) => ({
        name,
        path: `/system/${i % 3 ? "priv-app" : "app"}/${name.split(".").pop()}/${name.split(".").pop()}.apk`,
        system: !["com.facebook.katana", "com.netflix.mediaclient", "com.linkedin.android", "com.tiktok.android", "com.instagram.android", "com.whatsapp", "com.spotify.music"].includes(name),
        enabled: !["com.samsung.android.game.gamehome", "com.samsung.android.app.tips"].includes(name),
        installed: !["com.facebook.appmanager", "com.samsung.sree"].includes(name),
        uid: 10000 + i,
      })),
      ...USER_APPS.map((name, i) => ({ name, path: `/data/app/~~demo${i}==/${name}-1/base.apk`, system: false, enabled: true, installed: true, uid: 10400 + i })),
    ]
      .filter((p, i, a) => a.findIndex((q) => q.name === p.name) === i)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async info(): Promise<DeviceInfo> {
    await jitter(250);
    return {
      manufacturer: this.profile.manufacturer,
      brand: this.profile.brand,
      model: this.profile.model,
      marketName: this.profile.marketName,
      codename: this.profile.codename,
      androidVersion: this.profile.android,
      sdk: this.profile.sdk,
      securityPatch: "2026-12-01",
      buildId: `${this.profile.buildId}.${this.profile.incremental}`,
      fingerprint: `${this.profile.brand}/${this.profile.product}/${this.profile.codename}:${this.profile.android}/${this.profile.buildId}/${this.profile.incremental}:user/release-keys`,
      abi: "arm64-v8a",
      socModel: this.profile.socModel,
      socName: this.profile.socName,
      hardware: this.profile.hardware,
      kernel: "6.6.56-android15-8-gd4f1c0a9e2b1-ab12871634",
      serial: this.serial,
      screen: { ...this.profile.screen },
      bootloaderLocked: true,
      slot: null,
      verifiedBoot: "green",
      totalRamKb: this.profile.totalRamKb,
      cpuCores: 8,
      rooted: false,
    };
  }

  async vitals(): Promise<Vitals> {
    await jitter(60);
    // random-walk the CPU load so charts look alive
    this.#load = Math.min(0.95, Math.max(0.04, this.#load + (Math.random() - 0.5) * 0.18 + (Math.random() < 0.05 ? 0.4 : 0)));
    const dt = 150_000;
    this.#cpu.total += dt;
    this.#cpu.idle += dt * (1 - this.#load);
    this.#battery = Math.min(100, Math.max(5, this.#battery + (this.#charging ? 0.05 : -0.03)));
    const temp = 31 + this.#load * 14 + Math.random();
    const totalKb = this.profile.totalRamKb;
    const base = [1.1, 1.1, 1.1, 1.1, 2.2, 2.2, 2.2, 4.3];
    return {
      at: Date.now(),
      cpu: { ...this.#cpu },
      mem: { totalKb, availableKb: totalKb * (0.38 + 0.06 * Math.sin(Date.now() / 20000)), swapTotalKb: 8_388_604, swapFreeKb: 5_100_000 },
      storage: { totalKb: 494_000_000, usedKb: 211_400_000 },
      battery: {
        level: this.#battery,
        status: this.#charging ? (this.#battery >= 100 ? "full" : "charging") : "discharging",
        plugged: this.#charging ? "usb" : null,
        health: "Good",
        temperatureC: 29 + this.#load * 6,
        voltageMv: 4120 + Math.round(Math.random() * 30),
        currentMa: this.#charging ? 1450 - this.#load * 900 + Math.random() * 60 : -(320 + this.#load * 1400),
        technology: "Li-ion",
      },
      coreFreqsMhz: base.map((b) => Math.round(b * 1000 * (0.35 + this.#load * 0.65 * (0.7 + Math.random() * 0.3)))),
      uptimeSec: 3 * 86400 + 4 * 3600 + (Date.now() - this.#t0) / 1000,
      thermalC: temp,
      foreground: this.profile.launcher,
    };
  }

  async processes(): Promise<ProcessInfo[]> {
    await jitter(200);
    const names = [
      ["system_server", "system"],
      ["surfaceflinger", "system"],
      ["com.android.systemui", "u0_a174"],
      ["com.sec.android.app.launcher", "u0_a112"],
      ["com.google.android.gms.persistent", "u0_a121"],
      ["com.spotify.music", "u0_a402"],
      ["android.hardware.graphics.composer@2.4-service", "system"],
      ["adbd", "shell"],
      ["logd", "logd"],
      ["kworker/u16:3-events_unbound", "root"],
      ["com.whatsapp", "u0_a401"],
      ["audioserver", "audioserver"],
      ["cameraserver", "cameraserver"],
      ["vendor.qti.hardware.perf2-hal-service", "system"],
      ["com.samsung.android.honeyboard", "u0_a190"],
      ["media.swcodec", "mediacodec"],
      ["netd", "root"],
      ["top", "shell"],
      ["init", "root"],
      ["com.discord", "u0_a404"],
    ];
    return names
      .map(([name, user], i) => ({
        pid: [1572, 812, 2210, 2741, 3302, 9120, 790, 1022, 498, 17, 8840, 931, 940, 1105, 2833, 1200, 711, 12044, 1, 10221][i],
        user,
        cpu: Math.max(0, +(Math.random() * (i < 4 ? 18 : 6) * this.#load * 3).toFixed(1)),
        mem: +(Math.random() * (i < 6 ? 4 : 1.2)).toFixed(1),
        rssKb: Math.round(20_000 + Math.random() * (i < 6 ? 480_000 : 120_000)),
        name,
      }))
      .sort((a, b) => b.cpu - a.cpu);
  }

  /* ------------------------- shell emulator ------------------------- */
  #cwd = "/";
  async shell(command: string): Promise<string> {
    await jitter(80);
    return this.#exec(command.trim());
  }

  #exec(cmdline: string): string {
    if (!cmdline) return "";
    if (cmdline.includes(";") || cmdline.includes("&&")) {
      return cmdline
        .split(/;|&&/)
        .map((c) => this.#exec(c.trim()))
        .filter(Boolean)
        .join("\n");
    }
    const [cmd, ...args] = cmdline.split(/\s+/);
    const arg = args.join(" ");
    switch (cmd) {
      case "echo":
        return arg.replace(/^['"]|['"]$/g, "");
      case "whoami":
        return "shell";
      case "id":
        return "uid=2000(shell) gid=2000(shell) groups=2000(shell),1004(input),1007(log),1011(adb),1015(sdcard_rw),3003(inet) context=u:r:shell:s0";
      case "pwd":
        return this.#cwd;
      case "cd": {
        const target = this.#resolve(args[0] ?? "/sdcard");
        const n = this.#node(target);
        if (!n || n.type === "file") return `cd: ${args[0]}: No such file or directory`;
        this.#cwd = target;
        return "";
      }
      case "ls": {
        const long = args.includes("-l") || args.includes("-la") || args.includes("-al");
        const path = this.#resolve(args.find((a) => !a.startsWith("-")) ?? this.#cwd);
        const n = this.#node(path);
        if (!n) return `ls: ${path}: No such file or directory`;
        if (path === "/data") return "ls: /data: Permission denied";
        if (n.type === "file") return path;
        const kids = [...(n.children?.entries() ?? [])];
        if (!long) return kids.map(([k, v]) => (v.type === "dir" ? `\x1b[1;34m${k}\x1b[0m` : k)).join("  ");
        return kids
          .map(([k, v]) => `${v.type === "dir" ? "drwxrws---" : v.type === "link" ? "lrw-r--r--" : "-rw-rw----"} 2 u0_a174 media_rw ${String(v.size).padStart(10)} ${new Date(v.mtime).toISOString().slice(0, 16).replace("T", " ")} ${k}${v.target ? " -> " + v.target : ""}`)
          .join("\n");
      }
      case "cat": {
        if (arg === "/proc/meminfo") return "MemTotal:       11843472 kB\nMemFree:          612344 kB\nMemAvailable:    4502113 kB";
        if (arg === "/proc/version") return "Linux version 6.6.56-android15-8 (build-user@build-host) (Android (11368308) clang version 18.0.1) #1 SMP PREEMPT";
        const n = this.#node(this.#resolve(arg));
        if (!n) return `cat: ${arg}: No such file or directory`;
        if (n.type === "dir") return `cat: ${arg}: Is a directory`;
        return typeof n.content === "string" ? n.content : "(binary file)";
      }
      case "getprop": {
        const props: Record<string, string> = {
          "ro.product.model": this.profile.model,
          "ro.product.brand": this.profile.brand,
          "ro.build.version.release": this.profile.android,
          "ro.build.version.sdk": String(this.profile.sdk),
          "ro.soc.model": this.profile.socModel,
          "ro.product.cpu.abi": "arm64-v8a",
          "ro.build.version.security_patch": "2026-12-01",
          "persist.sys.locale": "en-US",
        };
        if (args[0]) return props[args[0]] ?? "";
        return Object.entries(props)
          .map(([k, v]) => `[${k}]: [${v}]`)
          .join("\n");
      }
      case "uname":
        return args.includes("-a") ? "Linux localhost 6.6.56-android15-8 #1 SMP PREEMPT aarch64 Toybox" : "Linux";
      case "date":
        return new Date().toString();
      case "uptime":
        return ` ${new Date().toTimeString().slice(0, 8)} up 3 days,  4:12,  0 users,  load average: 4.12, 3.88, 3.71`;
      case "df":
        return "Filesystem      1K-blocks      Used Available Use% Mounted on\n/dev/block/dm-52 494000000 211400000 282600000  43% /data";
      case "pm":
        if (args[0] === "list" && args[1] === "packages")
          return this.#pkgs
            .filter((p) => (args.includes("-3") ? !p.system : args.includes("-s") ? p.system : true))
            .map((p) => `package:${p.name}`)
            .join("\n");
        if (args[0] === "path") return `package:${this.#pkgs.find((p) => p.name === args[1])?.path ?? ""}`;
        return "";
      case "settings": {
        const [op, ns, key, ...val] = args;
        if (op === "get") return this.#settings.get(`${ns}:${key}`) ?? "null";
        if (op === "put") this.#settings.set(`${ns}:${key}`, val.join(" "));
        if (op === "delete") this.#settings.delete(`${ns}:${key}`);
        return "";
      }
      case "wm":
        if (args[0] === "size") return args[1] ? "" : `Physical size: ${this.profile.screen.width}x${this.profile.screen.height}`;
        if (args[0] === "density") return args[1] ? "" : `Physical density: ${this.profile.screen.density}`;
        return "";
      case "dumpsys":
        if (args[0] === "battery") return `Current Battery Service state:\n  AC powered: false\n  USB powered: ${this.#charging}\n  status: ${this.#charging ? 2 : 3}\n  health: 2\n  level: ${Math.round(this.#battery)}\n  scale: 100\n  voltage: 4123\n  temperature: 301\n  technology: Li-ion`;
        return `(demo) dumpsys ${arg}: service output is simulated`;
      case "top":
      case "ps":
        return "  PID USER         %CPU %MEM  RES ARGS\n 1572 system       12.0  4.1 480M system_server\n  812 system        6.2  0.9  98M surfaceflinger\n 2210 u0_a174       4.0  2.6 310M com.android.systemui";
      case "input":
      case "am":
      case "cmd":
      case "svc":
      case "monkey":
      case "screencap":
      case "setprop":
      case "mkdir":
      case "touch":
      case "rm":
      case "mv":
      case "true":
        return "";
      case "help":
        return "Orbit demo shell — a simulated Android toolbox.\nTry: ls -l /sdcard, cat /sdcard/Documents/notes.txt, getprop, pm list packages -3, dumpsys battery, top, uname -a, settings get global window_animation_scale";
      case "clear":
        return "\x1b[2J\x1b[H";
      case "exit":
        return "";
      default:
        return `/system/bin/sh: ${cmd}: inaccessible or not found (demo shell — type 'help')`;
    }
  }

  #resolve(p: string): string {
    if (!p) return this.#cwd;
    let path = p.startsWith("/") ? p : (this.#cwd === "/" ? "" : this.#cwd) + "/" + p;
    const out: string[] = [];
    for (const seg of path.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") out.pop();
      else out.push(seg);
    }
    path = "/" + out.join("/");
    return path;
  }

  #node(path: string): VNode | undefined {
    let n: VNode | undefined = this.#fs;
    const segs = path.split("/").filter(Boolean);
    for (let i = 0; i < segs.length; i++) {
      if (!n?.children) return undefined;
      n = n.children.get(segs[i]);
      if (n?.type === "link" && n.target && i < segs.length - 1) n = this.#node(n.target);
    }
    return n;
  }

  async openPty(): Promise<Pty> {
    let dataCb: (d: string) => void = () => {};
    let exitCb = () => {};
    let line = "";
    const history: string[] = [];
    let hIdx = 0;
    const prompt = () => `\x1b[38;5;141m${this.profile.codename}\x1b[0m:\x1b[38;5;45m${this.#cwd}\x1b[0m $ `;
    const banner = `\x1b[1mOrbit demo shell\x1b[0m — simulated Android toolbox. Type \x1b[38;5;45mhelp\x1b[0m.\r\n`;
    setTimeout(() => dataCb(banner + prompt()), 50);
    return {
      write: (d) => {
        for (let i = 0; i < d.length; i++) {
          const ch = d[i];
          if (d.startsWith("\x1b[A", i) || d.startsWith("\x1b[B", i)) {
            const up = d[i + 2] === "A";
            if (history.length) {
              hIdx = Math.max(0, Math.min(history.length, hIdx + (up ? -1 : 1)));
              const next = history[hIdx] ?? "";
              dataCb("\r\x1b[K" + prompt() + next);
              line = next;
            }
            i += 2;
            continue;
          }
          if (ch === "\x1b") {
            i += 2;
            continue;
          }
          if (ch === "\r") {
            dataCb("\r\n");
            const cmd = line.trim();
            line = "";
            if (cmd) history.push(cmd);
            hIdx = history.length;
            if (cmd === "exit") {
              dataCb("Session closed.\r\n");
              exitCb();
              return;
            }
            const out = this.#exec(cmd);
            if (out) dataCb(out.replace(/\n/g, "\r\n") + (out.startsWith("\x1b[2J") ? "" : "\r\n"));
            dataCb(prompt());
          } else if (ch === "\x7f") {
            if (line.length) {
              line = line.slice(0, -1);
              dataCb("\b \b");
            }
          } else if (ch === "\x03") {
            line = "";
            dataCb("^C\r\n" + prompt());
          } else if (ch === "\x0c") {
            dataCb("\x1b[2J\x1b[H" + prompt() + line);
          } else if (ch >= " ") {
            line += ch;
            dataCb(ch);
          }
        }
      },
      resize: () => {},
      onData: (cb) => (dataCb = cb as (d: string) => void),
      onExit: (cb) => (exitCb = cb),
      kill: () => {},
    };
  }

  logcat(onLines: (lines: LogLine[]) => void): () => void {
    let n = 0;
    const pkgs = this.#pkgs.map((p) => p.name);
    const make = (): LogLine => {
      const [level, tag, tpl] = LOG_TEMPLATES[Math.random() < 0.5 ? Math.floor(Math.random() * 6) : Math.floor(Math.random() * LOG_TEMPLATES.length)];
      const pkg = pkgs[Math.floor(Math.random() * pkgs.length)];
      const now = new Date();
      const time = `${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${now.toTimeString().slice(0, 8)}.${String(now.getMilliseconds()).padStart(3, "0")}`;
      const pid = 1000 + Math.floor(Math.random() * 12000);
      return makeLogLine({
        time,
        pid,
        tid: pid + Math.floor(Math.random() * 40),
        level,
        tag,
        message: tpl
          .replace(/\{pkg\}/g, pkg)
          .replace("{pid}", String(pid))
          .replace(/\{uid\}/g, String(10000 + Math.floor(Math.random() * 400)))
          .replace("{hex}", Math.floor(Math.random() * 0xffffff).toString(16))
          .replace("{bat}", String(Math.round(this.#battery)))
          .replace("{temp}", String(300 + Math.floor(Math.random() * 40)))
          .replace("{temp2}", (31 + Math.random() * 6).toFixed(1))
          .replace("{n}", String(++n)),
      });
    };
    onLines(Array.from({ length: 300 }, make));
    const t = setInterval(() => onLines(Array.from({ length: 1 + Math.floor(Math.random() * 7) }, make)), 160);
    return () => clearInterval(t);
  }

  async packages(): Promise<AppPackage[]> {
    await jitter(350);
    return this.#pkgs.map((p) => ({ ...p }));
  }

  async packageDetails(name: string): Promise<PackageDetails> {
    await jitter(200);
    const h = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    return {
      name,
      versionName: `${(h % 20) + 1}.${(h >>> 3) % 30}.${(h >>> 7) % 100}`,
      versionCode: String(100000 + (h % 900000)),
      targetSdk: String(33 + (h % 4)),
      minSdk: String(24 + (h % 6)),
      firstInstall: "2026-01-14 09:12:44",
      lastUpdate: "2026-12-09 22:41:02",
      installer: name.startsWith("com.samsung") || name.startsWith("com.sec") ? "com.sec.android.app.samsungapps" : "com.android.vending",
      dataDir: `/data/user/0/${name}`,
      permissions: ["android.permission.INTERNET", "android.permission.ACCESS_NETWORK_STATE", "android.permission.POST_NOTIFICATIONS", "android.permission.WAKE_LOCK", "android.permission.FOREGROUND_SERVICE", ...(h % 2 ? ["android.permission.CAMERA", "android.permission.RECORD_AUDIO"] : []), ...(h % 3 ? ["android.permission.ACCESS_FINE_LOCATION"] : [])],
    };
  }

  async packageAction(name: string, action: PackageAction): Promise<string> {
    await jitter(300);
    const p = this.#pkgs.find((x) => x.name === name);
    if (!p) throw new Error(`Unknown package: ${name}`);
    switch (action) {
      case "disable":
        p.enabled = false;
        return `Package ${name} new state: disabled-user`;
      case "enable":
        p.enabled = true;
        return `Package ${name} new state: enabled`;
      case "uninstall":
        if (!p.system) this.#pkgs = this.#pkgs.filter((x) => x !== p);
        else p.installed = false;
        return "Success";
      case "restore":
        p.installed = true;
        p.enabled = true;
        return `Package ${name} installed for user: 0`;
      case "launch":
        return "Events injected: 1";
      default:
        return "Success";
    }
  }

  async installApk(file: File, onProgress?: (p: Progress) => void): Promise<string> {
    await this.#fakeTransfer(file.size, onProgress);
    const name = (await this.#standInPackage(file)) ?? `com.sideloaded.${file.name.replace(/\.apk$/i, "").replace(/[^a-z0-9]/gi, "").toLowerCase() || "app"}`;
    this.#addInstalled(name);
    return "Success";
  }

  /** APKs this demo hands out (app backups) name their package; reinstalling one restores that package. */
  async #standInPackage(file: File): Promise<string | undefined> {
    if (file.size > 4096) return undefined;
    const text = await file.text();
    return /^Orbit demo stand-in for .*\(package ([\w.]+)\)/.exec(text)?.[1] ?? /^Orbit demo stand-in for \S*\/([A-Za-z][\w.]*)-\d+\/[^/\s]+\.apk/.exec(text)?.[1];
  }

  #addInstalled(name: string) {
    const p = this.#pkgs.find((x) => x.name === name);
    if (p) {
      p.installed = true;
      return;
    }
    this.#pkgs.push({ name, path: `/data/app/~~demo${this.#pkgs.length}==/${name}-1/base.apk`, system: false, enabled: true, installed: true, uid: 10500 + this.#pkgs.length });
    this.#pkgs.sort((a, b) => a.name.localeCompare(b.name));
  }

  async #fakeTransfer(total: number, onProgress?: (p: Progress) => void) {
    const steps = 18;
    for (let i = 1; i <= steps; i++) {
      await sleep(40 + Math.min(80, total / 4e6));
      onProgress?.({ sent: Math.round((total * i) / steps), total });
    }
  }

  async ls(path: string): Promise<FileEntry[]> {
    await jitter(120);
    const resolved = this.#resolve(path);
    if (resolved === "/data" || resolved.startsWith("/data/")) throw new Error(`${path}: Permission denied`);
    let n = this.#node(resolved);
    if (n?.type === "link" && n.target) n = this.#node(n.target);
    if (!n || n.type !== "dir") throw new Error(`${path}: No such directory`);
    const base = resolved.endsWith("/") ? resolved : resolved + "/";
    return [...n.children!.entries()].map(([name, v]) => ({ name, path: base + name, type: v.type, size: v.size, mtime: v.mtime, mode: v.type === "dir" ? 0o771 : 0o660 }));
  }

  async pull(path: string, onProgress?: (p: Progress) => void): Promise<Blob> {
    if (/\.apk$/i.test(path) && !this.#node(this.#resolve(path))) {
      // installed APKs live outside the simulated sdcard tree: hand back a small stand-in archive
      await this.#fakeTransfer(3e6, onProgress);
      const dir = path.slice(0, path.lastIndexOf("/") + 1);
      const owner = this.#pkgs.find((p) => p.path.startsWith(dir));
      return new Blob([`Orbit demo stand-in for ${path}${owner ? ` (package ${owner.name})` : ""}\n`], { type: "application/vnd.android.package-archive" });
    }
    const n = this.#node(this.#resolve(path));
    if (!n || n.type !== "file") throw new Error("Not a file");
    if (typeof n.content === "string") return new Blob([n.content], { type: "text/plain" });
    if (n.content instanceof Blob) {
      onProgress?.({ sent: n.content.size, total: n.content.size });
      return n.content;
    }
    if (/\.(png|jpe?g|webp)$/i.test(path)) {
      await this.#fakeTransfer(Math.min(n.size, 3e6), onProgress);
      return generateImage(path);
    }
    await this.#fakeTransfer(Math.min(n.size, 4e6), onProgress);
    return new Blob([`Orbit demo placeholder for ${path} (${n.size} bytes on the simulated device)\n`], { type: "text/plain" });
  }

  async push(dirPath: string, f: File, onProgress?: (p: Progress) => void) {
    const n = this.#node(this.#resolve(dirPath));
    const target = n?.type === "link" && n.target ? this.#node(n.target) : n;
    if (!target?.children) throw new Error("Not a directory");
    await this.#fakeTransfer(f.size, onProgress);
    target.children.set(f.name, { type: "file", size: f.size, mtime: Date.now(), content: f });
  }

  async rm(path: string) {
    await jitter(100);
    const p = this.#resolve(path);
    const parent = this.#node(p.slice(0, p.lastIndexOf("/")) || "/");
    parent?.children?.delete(p.slice(p.lastIndexOf("/") + 1));
  }

  async mkdir(path: string) {
    await jitter(100);
    const p = this.#resolve(path);
    const parent = this.#node(p.slice(0, p.lastIndexOf("/")) || "/");
    if (!parent?.children) throw new Error("Parent folder does not exist");
    if (parent.children.get(p.slice(p.lastIndexOf("/") + 1))?.type === "dir") return; // like mkdir -p
    parent.children.set(p.slice(p.lastIndexOf("/") + 1), dir({}, 0));
  }

  async rename(from: string, to: string) {
    await jitter(100);
    const a = this.#resolve(from);
    const b = this.#resolve(to);
    const pa = this.#node(a.slice(0, a.lastIndexOf("/")) || "/");
    const pb = this.#node(b.slice(0, b.lastIndexOf("/")) || "/");
    const node = pa?.children?.get(a.slice(a.lastIndexOf("/") + 1));
    if (!node || !pb?.children) throw new Error("Rename failed");
    pa!.children!.delete(a.slice(a.lastIndexOf("/") + 1));
    pb.children.set(b.slice(b.lastIndexOf("/") + 1), node);
  }


  async installSplitApks(files: File[], onProgress?: (p: Progress) => void): Promise<string> {
    const total = files.reduce((a, f) => a + f.size, 0);
    await this.#fakeTransfer(total, onProgress);
    const base = files.find((f) => /base/i.test(f.name)) ?? files[0];
    const name = (await this.#standInPackage(base)) ?? `com.sideloaded.${base.name.replace(/\.(apk|apks|xapk|apkm)$/i, "").replace(/[^a-z0-9]/gi, "").toLowerCase() || "app"}`;
    this.#addInstalled(name);
    return `Success (${files.length} splits)`;
  }

  async apkFiles(name: string): Promise<ApkFile[]> {
    await jitter(150);
    const p = this.#pkgs.find((x) => x.name === name);
    if (!p) throw new Error(`Unknown package: ${name}`);
    const h = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const dir = p.path.slice(0, p.path.lastIndexOf("/"));
    const files: ApkFile[] = [{ name: p.path.slice(p.path.lastIndexOf("/") + 1), path: p.path, size: 4_000_000 + (h % 60_000_000) }];
    if (!p.system && h % 2)
      for (const split of ["split_config.arm64_v8a.apk", "split_config.xxxhdpi.apk", "split_config.en.apk"]) files.push({ name: split, path: `${dir}/${split}`, size: 40_000 + (h % 3_000_000) });
    return files;
  }

  #grantMap(name: string) {
    let m = this.#grants.get(name);
    if (!m) {
      m = new Map();
      const h = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
      const runtime = ["android.permission.CAMERA", "android.permission.RECORD_AUDIO", "android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION", "android.permission.POST_NOTIFICATIONS", "android.permission.READ_CONTACTS", "android.permission.READ_MEDIA_IMAGES", "android.permission.NEARBY_WIFI_DEVICES"];
      runtime.forEach((perm, i) => (h >> i) % 3 !== 0 && m!.set(perm, ((h >> (i + 2)) & 1) === 1));
      this.#grants.set(name, m);
    }
    return m;
  }

  async permissions(name: string): Promise<PermissionState[]> {
    await jitter(200);
    const install = ["android.permission.INTERNET", "android.permission.ACCESS_NETWORK_STATE", "android.permission.WAKE_LOCK", "android.permission.FOREGROUND_SERVICE", "android.permission.RECEIVE_BOOT_COMPLETED", "android.permission.VIBRATE"];
    return [
      ...[...this.#grantMap(name)].map(([perm, granted]) => ({ name: perm, granted, runtime: true })),
      ...install.map((perm) => ({ name: perm, granted: true, runtime: false })),
    ].sort((a, b) => Number(b.runtime) - Number(a.runtime) || a.name.localeCompare(b.name));
  }

  async setPermission(name: string, permission: string, grant: boolean) {
    await jitter(150);
    const m = this.#grantMap(name);
    if (!m.has(permission)) throw new Error(`Permission ${permission} is not a changeable permission type`);
    m.set(permission, grant);
  }

  async props(): Promise<Record<string, string>> {
    const i = await this.info();
    return {
      "ro.product.manufacturer": i.manufacturer,
      "ro.product.brand": i.brand,
      "ro.product.model": i.model,
      "ro.product.marketname": i.marketName,
      "ro.product.device": i.codename,
      "ro.product.name": this.profile.product,
      "ro.product.cpu.abi": i.abi,
      "ro.product.cpu.abilist": "arm64-v8a",
      "ro.build.version.release": i.androidVersion,
      "ro.build.version.sdk": String(i.sdk),
      "ro.build.version.security_patch": i.securityPatch,
      "ro.build.version.oneui": "80000",
      "ro.build.display.id": i.buildId,
      "ro.build.fingerprint": i.fingerprint,
      "ro.build.type": "user",
      "ro.build.tags": "release-keys",
      "ro.board.platform": this.profile.platform,
      "ro.soc.manufacturer": "QTI",
      "ro.soc.model": i.socModel,
      "ro.hardware": i.hardware,
      "ro.boot.verifiedbootstate": "green",
      "ro.boot.flash.locked": "1",
      "ro.boot.warranty_bit": "0",
      "ro.crypto.state": "encrypted",
      "ro.crypto.type": "file",
      "ro.debuggable": "0",
      "ro.secure": "1",
      "ro.adb.secure": "1",
      "ro.sf.lcd_density": String(i.screen.density),
      "ro.surface_flinger.max_frame_buffer_acquired_buffers": "3",
      "ro.vendor.build.security_patch": "2026-12-01",
      "persist.sys.timezone": "Europe/Berlin",
      "persist.sys.locale": "en-GB",
      "dalvik.vm.heapsize": "512m",
      "dalvik.vm.heapgrowthlimit": "256m",
      "gsm.operator.alpha": "Orbit Mobile",
      "gsm.sim.state": "LOADED",
      "net.bt.name": "Android",
      "sys.boot_completed": "1",
      "sys.usb.config": "mtp,adb",
      "sys.usb.state": "mtp,adb",
      "service.adb.root": "0",
      "wifi.interface": "wlan0",
    };
  }

  async settingsList(): Promise<SystemSetting[]> {
    await jitter(250);
    return [...this.#settings].map(([k, value]) => {
      const i = k.indexOf(":");
      return { namespace: k.slice(0, i) as SystemSetting["namespace"], key: k.slice(i + 1), value };
    });
  }

  async putSetting(st: SystemSetting) {
    await jitter(120);
    this.#settings.set(`${st.namespace}:${st.key}`, st.value);
  }

  async features() {
    await jitter(150);
    return DEMO_FEATURES;
  }

  async listCameras(): Promise<CameraInfo[]> {
    await jitter(600);
    return DEMO_CAMERAS;
  }

  async camera(opts: CameraOptions): Promise<CameraSession> {
    await jitter(700);
    const info = DEMO_CAMERAS.find((c) => c.id === opts.cameraId) ?? DEMO_CAMERAS.find((c) => c.facing === (opts.facing ?? "back"))!;
    const [aw, ah] = (opts.aspect ?? "16:9").split(":").map(Number);
    const long = opts.maxSize || 1920;
    const [sw, sh] = opts.size ? opts.size.split("x").map(Number) : [long, Math.round((long * ah) / aw)];
    const scale = Math.min(1, 1280 / Math.max(sw, sh));
    const cam = new DemoCamera(info.facing, Math.round(sw * scale), Math.round(sh * scale), opts.fps ?? 30);
    cam.start();
    let player: AudioPlayer | null = null;
    let stopSynth = () => {};
    if (opts.mic) {
      player = new AudioPlayer("Opus · demo mic");
      stopSynth = demoRoomTone(player);
    }
    return this.#videoSession(cam.canvas, () => cam.frames, `Camera ${info.id} (${info.facing}) · demo`, player, () => {
      cam.stop();
      stopSynth();
    });
  }

  #videoSession(canvas: HTMLCanvasElement, frames: () => number, codec: string, player: AudioPlayer | null, onStop: () => void) {
    let resolveEnded!: () => void;
    const ended = new Promise<void>((r) => (resolveEnded = r));
    let lastFrames = 0;
    let lastAt = performance.now();
    let fps = 0;
    const size = { width: canvas.width, height: canvas.height };
    return {
      canvas,
      size,
      audio: player,
      onResize: () => () => {},
      snapshot: () => new Promise<Blob | undefined>((r) => canvas.toBlob((b) => r(b ?? undefined), "image/png")),
      stats() {
        const now = performance.now();
        if (now - lastAt >= 900) {
          fps = ((frames() - lastFrames) * 1000) / (now - lastAt);
          lastFrames = frames();
          lastAt = now;
        }
        return { fps, frames: frames(), dropped: 0, width: canvas.width, height: canvas.height, codec };
      },
      ended,
      stop: async () => {
        onStop();
        await player?.close();
        resolveEnded();
      },
    };
  }

  #screen: DemoScreen | null = null;
  async screenshot(): Promise<Blob> {
    const s = this.#screen ?? this.#newScreen();
    if (!this.#screen) s.draw(performance.now());
    return new Promise((r) => s.canvas.toBlob((b) => r(b!), "image/png"));
  }

  #newScreen() {
    const s = new DemoScreen(() => this.#battery, this.profile.hue);
    if (this.profile.landscape) s.rotate();
    return s;
  }

  async reboot(mode: RebootMode) {
    await jitter(300);
    if (mode === "system") return;
  }

  async mirror(opts: MirrorOptions): Promise<MirrorSession> {
    await jitter(500);
    const screen = this.#newScreen();
    this.#screen = screen;
    screen.start();
    if (opts.turnScreenOff) {
      /* the physical panel would go dark; the mirror keeps rendering */
    }
    let resolveEnded!: () => void;
    const ended = new Promise<void>((r) => (resolveEnded = r));
    let lastFrames = 0;
    let lastAt = performance.now();
    let fps = 0;
    const player = opts.audio ? new AudioPlayer("Opus · demo synth") : null;
    const stopSynth = player ? demoSynth(player) : () => {};
    const size = { width: screen.width, height: screen.height };
    screen.onResize((w, h) => {
      size.width = w;
      size.height = h;
    });
    return {
      canvas: screen.canvas,
      size,
      audio: player,
      onResize: (cb) => screen.onResize(cb),
      touch: (a, x, y) => screen.touch(a, x, y),
      scroll: (_x, _y, _dx, dy) => screen.scroll(dy),
      key: (k) => screen.key(k),
      keycode: (code, action) => {
        if (action === "down" && code === 67) screen.backspace();
        if (action === "down" && code === 66) screen.text("");
      },
      text: (t) => screen.text(t),
      rotate: () => screen.rotate(),
      notifications: (open) => screen.setShade(open),
      screenPower: (on) => (screen.state.screenOn = on),
      setClipboard: (t) => screen.text(t),
      snapshot: () => new Promise((r) => screen.canvas.toBlob((b) => r(b ?? undefined), "image/png")),
      stats() {
        const now = performance.now();
        if (now - lastAt >= 900) {
          fps = ((screen.frames - lastFrames) * 1000) / (now - lastAt);
          lastFrames = screen.frames;
          lastAt = now;
        }
        return { fps, frames: screen.frames, dropped: 0, width: size.width, height: size.height, codec: "Canvas · demo renderer" };
      },
      ended,
      stop: async () => {
        screen.stop();
        stopSynth();
        await player?.close();
        if (this.#screen === screen) this.#screen = null;
        resolveEnded();
      },
    };
  }

  async close() {
    this.#disconnect();
  }
}

async function generateImage(seed: string): Promise<Blob> {
  const h = [...seed].reduce((a, c) => (a * 33 + c.charCodeAt(0)) >>> 0, 5381);
  const c = new OffscreenCanvas(960, 720);
  const ctx = c.getContext("2d")!;
  const hue = h % 360;
  const g = ctx.createLinearGradient(0, 0, 960, 720);
  g.addColorStop(0, `hsl(${hue} 70% 55%)`);
  g.addColorStop(1, `hsl(${(hue + 80) % 360} 70% 30%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 960, 720);
  for (let i = 0; i < 7; i++) {
    const rx = ((h >> i) % 960) + 0.0;
    const ry = ((h >> (i + 3)) % 720) + 0.0;
    const rg = ctx.createRadialGradient(rx, ry, 0, rx, ry, 260);
    rg.addColorStop(0, `hsla(${(hue + i * 40) % 360} 90% 75% / .55)`);
    rg.addColorStop(1, "transparent");
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, 960, 720);
  }
  // mountains
  ctx.fillStyle = "rgba(10,10,25,.55)";
  ctx.beginPath();
  ctx.moveTo(0, 720);
  for (let x = 0; x <= 960; x += 40) ctx.lineTo(x, 520 - Math.abs(Math.sin((x + h) / 140)) * 180);
  ctx.lineTo(960, 720);
  ctx.fill();
  return c.convertToBlob({ type: "image/png" });
}

/** Soft room tone (filtered noise) standing in for a phone microphone. */
function demoRoomTone(player: AudioPlayer): () => void {
  const ctx = player.ctx;
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const g = ctx.createGain();
  g.gain.value = 0.25;
  src.connect(g).connect(player.input);
  src.start();
  return () => {
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
  };
}
