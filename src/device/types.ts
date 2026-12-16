export type TransportKind = "usb" | "tcp" | "adb" | "demo";

export interface DeviceInfo {
  manufacturer: string;
  brand: string;
  model: string;
  marketName: string;
  codename: string;
  androidVersion: string;
  sdk: number;
  securityPatch: string;
  buildId: string;
  fingerprint: string;
  abi: string;
  socModel: string;
  socName: string;
  hardware: string;
  kernel: string;
  serial: string;
  screen: { width: number; height: number; density: number };
  bootloaderLocked: boolean | null;
  slot: string | null;
  verifiedBoot: string | null;
  totalRamKb: number;
  cpuCores: number;
  rooted: boolean;
}

export interface BatteryInfo {
  level: number;
  status: "charging" | "discharging" | "full" | "not-charging" | "unknown";
  plugged: "ac" | "usb" | "wireless" | "dock" | null;
  health: string;
  temperatureC: number;
  voltageMv: number;
  currentMa: number | null;
  technology: string;
}

export interface CpuTicks {
  total: number;
  idle: number;
}

export interface Vitals {
  at: number;
  battery: BatteryInfo;
  mem: { totalKb: number; availableKb: number; swapTotalKb: number; swapFreeKb: number };
  storage: { totalKb: number; usedKb: number };
  cpu: CpuTicks;
  coreFreqsMhz: number[];
  uptimeSec: number;
  thermalC: number | null;
  foreground: string | null;
}

export interface ProcessInfo {
  pid: number;
  user: string;
  cpu: number;
  mem: number;
  rssKb: number;
  name: string;
}

export interface AppPackage {
  name: string;
  path: string;
  system: boolean;
  enabled: boolean;
  installed: boolean; // false = uninstalled for user 0 but still present on /system
  uid?: number;
}

export interface PackageDetails {
  name: string;
  versionName: string;
  versionCode: string;
  targetSdk: string;
  minSdk: string;
  firstInstall: string;
  lastUpdate: string;
  installer: string;
  permissions: string[];
  dataDir: string;
}

export interface PermissionState {
  name: string;
  granted: boolean;
  /** Runtime ("dangerous") permissions can be toggled; install-time ones cannot. */
  runtime: boolean;
}

export interface ApkFile {
  name: string;
  path: string;
  size: number;
}

export interface SystemSetting {
  namespace: "global" | "secure" | "system";
  key: string;
  value: string;
}

export type PackageAction = "disable" | "enable" | "uninstall" | "restore" | "force-stop" | "clear-data" | "launch";

export interface FileEntry {
  name: string;
  path: string;
  type: "dir" | "file" | "link";
  size: number;
  mtime: number; // ms epoch
  mode: number;
}

export type LogLevel = "V" | "D" | "I" | "W" | "E" | "F";

export interface LogLine {
  id: number;
  time: string;
  pid: number;
  tid: number;
  level: LogLevel;
  tag: string;
  message: string;
}

export interface Pty {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  onData(cb: (data: Uint8Array | string) => void): void;
  onExit(cb: () => void): void;
  kill(): void;
}

export type NavKey = "back" | "home" | "recents" | "power" | "volume-up" | "volume-down" | "menu" | "mute";

export interface MirrorOptions {
  maxSize: number; // 0 = native
  bitRate: number;
  maxFps: number;
  turnScreenOff: boolean;
  /** Forward device audio (Android 11+). */
  audio?: boolean;
}

export interface CameraInfo {
  id: string;
  facing: "back" | "front" | "external";
  /** Largest sensor output, e.g. "4000x3000". */
  size: string;
  fps: number[];
}

export interface CameraOptions {
  cameraId?: string;
  facing?: CameraInfo["facing"];
  /** e.g. "1920x1080"; omitted = let the device pick within maxSize. */
  size?: string;
  maxSize?: number;
  fps?: number;
  bitRate: number;
  /** Capture the phone microphone too. */
  mic?: boolean;
  /** Aspect ratio hint such as "16:9" or "4:3" (used when size is omitted). */
  aspect?: string;
}

/** Output side of a forwarded audio stream. */
export interface AudioOut {
  readonly analyser: AnalyserNode;
  /** A MediaStream carrying the audio, for recording alongside the video. */
  readonly stream: MediaStream;
  readonly codec: string;
  volume: number;
  muted: boolean;
  /** Buffered latency, seconds. */
  latency(): number;
}

export interface MirrorStats {
  fps: number;
  frames: number;
  dropped: number;
  width: number;
  height: number;
  codec: string;
}

/** A decoded video stream (screen or camera). */
export interface VideoSession {
  readonly canvas: HTMLCanvasElement;
  readonly size: { width: number; height: number };
  readonly audio: AudioOut | null;
  /** Why audio is unavailable when it was requested, if known. */
  readonly audioError?: string;
  onResize(cb: (w: number, h: number) => void): () => void;
  snapshot(): Promise<Blob | undefined>;
  stats(): MirrorStats;
  readonly ended: Promise<void>;
  stop(): Promise<void>;
}

export interface MirrorSession extends VideoSession {
  touch(action: "down" | "move" | "up", x: number, y: number, pointer?: number): void;
  scroll(x: number, y: number, dx: number, dy: number): void;
  key(key: NavKey): void;
  keycode(code: number, action: "down" | "up", meta?: number): void;
  text(text: string): void;
  rotate(): void;
  notifications(open: boolean): void;
  screenPower(on: boolean): void;
  setClipboard(text: string): void;
}

export type CameraSession = VideoSession;

export interface Progress {
  sent: number;
  total: number;
}

export type RebootMode = "system" | "bootloader" | "recovery" | "fastboot" | "sideload" | "edl" | "download" | "poweroff";

/**
 * The one interface every page talks to. A real WebUSB/ADB device and the built-in demo
 * device both implement it, so every screen works (and is testable) without a phone.
 */
export interface DeviceClient {
  readonly id: string;
  readonly serial: string;
  readonly transport: TransportKind;
  readonly disconnected: Promise<void>;
  info(): Promise<DeviceInfo>;
  vitals(): Promise<Vitals>;
  processes(): Promise<ProcessInfo[]>;
  shell(command: string): Promise<string>;
  openPty(): Promise<Pty>;
  logcat(onLines: (lines: LogLine[]) => void, onError?: (e: unknown) => void): () => void;
  packages(): Promise<AppPackage[]>;
  packageDetails(name: string): Promise<PackageDetails>;
  packageAction(name: string, action: PackageAction, system?: boolean): Promise<string>;
  installApk(file: File, onProgress?: (p: Progress) => void): Promise<string>;
  /** Install a split app: several .apk files committed as one session. */
  installSplitApks(files: File[], onProgress?: (p: Progress) => void): Promise<string>;
  /** Paths of the base + split APKs of an installed package. */
  apkFiles(name: string): Promise<ApkFile[]>;
  permissions(name: string): Promise<PermissionState[]>;
  setPermission(name: string, permission: string, grant: boolean): Promise<void>;
  props(): Promise<Record<string, string>>;
  settingsList(): Promise<SystemSetting[]>;
  putSetting(s: SystemSetting): Promise<void>;
  features(): Promise<string[]>;
  listCameras(): Promise<CameraInfo[]>;
  camera(opts: CameraOptions): Promise<CameraSession>;
  ls(path: string): Promise<FileEntry[]>;
  pull(path: string, onProgress?: (p: Progress) => void): Promise<Blob>;
  push(dir: string, file: File, onProgress?: (p: Progress) => void): Promise<void>;
  rm(path: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  screenshot(): Promise<Blob>;
  reboot(mode: RebootMode): Promise<void>;
  mirror(opts: MirrorOptions): Promise<MirrorSession>;
  close(): Promise<void>;
}
