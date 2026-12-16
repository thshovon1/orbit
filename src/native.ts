/**
 * The Orbit desktop app (Electron) exposes `window.orbitNative`. In a plain browser it's
 * absent and every caller falls back to the web behaviour.
 */
export interface NativeUsbDevice {
  deviceId: string;
  vendorId: number;
  productId: number;
  productName: string;
  manufacturerName: string;
  serialNumber: string;
}

export interface NativeProgress {
  task: "adb-download" | "google-driver";
  done: number;
  total: number;
  label: string;
  finished?: boolean;
}

export interface AdbToolsStatus {
  path: string | null;
  source: "orbit" | "sdk" | "path" | null;
  version: string | null;
  running: boolean;
  hostOs: string;
}

export interface WinUsbDevice {
  name: string;
  id: string;
  cls: string;
  service: string;
  status: string;
  problem: number;
  manufacturer: string;
  vid: string;
  pid: string;
  iface: string | null;
}

export interface DriverInstallResult {
  ok: boolean;
  code: number;
  message: string;
  log: string;
}

export interface NativeInfo {
  platform: string;
  arch: string;
  version: string;
  electron: string;
  chrome: string;
  bridgeUrl: string | null;
  userData: string;
}

/** A newer Orbit release on GitHub. */
export interface UpdateInfo {
  version: string;
  url: string;
  notes: string;
  publishedAt: string | null;
  installerUrl: string | null;
}

export type UpdateResult =
  | ({ status: "available"; current: string; message: string } & UpdateInfo)
  | { status: "current"; current: string; version: string; message: string }
  | { status: "unavailable"; current: string; message: string };

export interface OrbitNative {
  platform: string;
  info(): Promise<NativeInfo>;
  setTitleBar(color: string, symbolColor: string): void;
  onUsbChoose(cb: (d: { id: number; devices: NativeUsbDevice[]; update?: boolean }) => void): () => void;
  chooseUsb(id: number, deviceId: string): void;
  onProgress(cb: (p: NativeProgress) => void): () => void;
  adb: {
    status(): Promise<AdbToolsStatus>;
    download(): Promise<AdbToolsStatus>;
    start(): Promise<AdbToolsStatus>;
    kill(): Promise<AdbToolsStatus>;
    remove(): Promise<AdbToolsStatus>;
  };
  drivers: {
    list(vids: string[]): Promise<{ supported: boolean; devices: WinUsbDevice[] }>;
    installGoogle(): Promise<DriverInstallResult>;
    openDeviceManager(): Promise<void>;
  };
  update: {
    check(): Promise<UpdateResult>;
    setAuto(on: boolean): Promise<void>;
    onAvailable(cb: (u: UpdateInfo) => void): () => void;
  };
  openExternal(url: string): Promise<void>;
  showFolder(which: "userData" | "adb"): Promise<void>;
}

declare global {
  interface Window {
    orbitNative?: OrbitNative;
  }
}

export const native: OrbitNative | null = typeof window !== "undefined" ? (window.orbitNative ?? null) : null;
export const isDesktop = !!native;
export const isWindowsDesktop = native?.platform === "win32";

let infoPromise: Promise<NativeInfo> | null = null;
export const nativeInfo = () => (native ? (infoPromise ??= native.info()) : Promise.resolve(null));

/** Local relay inside the desktop app (Wi-Fi ADB, adb server). */
export async function nativeBridgeUrl(): Promise<string | null> {
  return (await nativeInfo())?.bridgeUrl ?? null;
}

/** Electron error messages arrive wrapped ("Error invoking remote method 'x': Error: msg"). */
export function nativeError(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return m.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
}
