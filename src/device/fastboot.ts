/**
 * Fastboot over WebUSB (bootloader & fastbootd). Real devices go through fastboot.js
 * (the engine behind the GrapheneOS web installer); the demo bootloader mimics a Pixel.
 */
export type FastbootSlot = "current" | "a" | "b" | "all";
export type FastbootReboot = "" | "bootloader" | "recovery" | "fastboot";

export interface FastbootClient {
  readonly kind: "usb" | "demo";
  readonly name: string;
  readonly serial: string;
  readonly disconnected: Promise<void>;
  vars(): Promise<Record<string, string>>;
  /** Raw protocol command, e.g. `getvar:product` or `oem device-info`. */
  command(raw: string): Promise<string>;
  flash(partition: string, image: Blob, slot: FastbootSlot, onProgress: (p: number) => void): Promise<void>;
  boot(image: Blob, onProgress: (p: number) => void): Promise<void>;
  flashFactoryZip(zip: Blob, wipe: boolean, onProgress: (action: string, item: string, p: number) => void, onReconnectNeeded: () => void): Promise<void>;
  /** Re-pick the device after it re-enumerated (e.g. bootloader → fastbootd). Needs a user gesture. */
  reconnect(): Promise<void>;
  erase(partition: string): Promise<void>;
  setActive(slot: "a" | "b"): Promise<void>;
  reboot(target: FastbootReboot): Promise<void>;
  close(): Promise<void>;
}

export const fastbootSupported = () => typeof navigator !== "undefined" && "usb" in navigator;

const FB_FILTER = { classCode: 0xff, subclassCode: 0x42, protocolCode: 0x03 };
const isFastbootDevice = (d: USBDevice) =>
  d.configurations.some((c) => c.interfaces.some((i) => i.alternates.some((a) => a.interfaceClass === 0xff && a.interfaceSubclass === 0x42 && a.interfaceProtocol === 0x03)));

/**
 * `getvar:all` INFO lines → map. Keys may contain colons (`partition-size:boot_a`).
 * Bootloaders differ: some send `name: value`, fastbootd and most others `name:value`.
 */
export function parseGetvarAll(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^\(bootloader\)\s*/, "").trim();
    const spaced = line.lastIndexOf(": ");
    const i = spaced > 0 ? spaced : line.lastIndexOf(":");
    if (i <= 0) continue;
    out[line.slice(0, i).trim()] = line.slice(i + (spaced > 0 ? 2 : 1)).trim();
  }
  return out;
}

const COMMON_VARS = [
  "product", "serialno", "variant", "version-bootloader", "version-baseband", "secure", "unlocked", "current-slot", "slot-count",
  "max-download-size", "is-userspace", "hw-revision", "battery-voltage", "battery-soc-ok", "off-mode-charge", "snapshot-update-status",
];

export async function connectFastbootUsb(): Promise<FastbootClient> {
  const { FastbootDevice, configureZip, FastbootError } = await import("android-fastboot");
  // Inline zip handling: no extra worker scripts to host.
  configureZip({ useWebWorkers: false });
  const fb = new FastbootDevice();
  const granted = (await navigator.usb.getDevices()).filter(isFastbootDevice);
  fb.device = granted.length === 1 ? granted[0] : await navigator.usb.requestDevice({ filters: [FB_FILTER] });

  let resolveGone!: () => void;
  const disconnected = new Promise<void>((r) => (resolveGone = r));
  let expectingReconnect = false;
  const onDisconnect = (e: USBConnectionEvent) => {
    if (e.device !== fb.device) return;
    fb._disconnectResolve?.(undefined);
    fb._disconnectResolve = null;
    if (!expectingReconnect) resolveGone();
  };
  const onConnect = async (e: USBConnectionEvent) => {
    if (!isFastbootDevice(e.device)) return;
    fb.device = e.device;
    try {
      await fb._validateAndConnectDevice();
    } catch {
      /* surfaced by waitForConnect */
    }
  };
  navigator.usb.addEventListener("disconnect", onDisconnect);
  navigator.usb.addEventListener("connect", onConnect);
  fb._registeredUsbListeners = true; // we own the listeners above
  await fb._validateAndConnectDevice();

  const run = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof FastbootError) throw new Error(`${e.status}: ${e.bootloaderMessage || e.message}`);
      throw e;
    }
  };
  const serial = fb.device?.serialNumber ?? (await fb.getVariable("serialno").catch(() => null)) ?? "fastboot";

  return {
    kind: "usb",
    name: fb.device?.productName || "Fastboot device",
    serial,
    disconnected,
    async vars() {
      try {
        const r = await run(() => fb.runCommand("getvar:all"));
        const parsed = parseGetvarAll(r.text);
        if (Object.keys(parsed).length > 3) return parsed;
      } catch {
        /* some bootloaders reject getvar:all; fall back to the common set */
      }
      const out: Record<string, string> = {};
      for (const v of COMMON_VARS) {
        const val = await fb.getVariable(v).catch(() => null);
        if (val !== null && val !== "") out[v] = val;
      }
      return out;
    },
    command: (raw) => run(async () => (await fb.runCommand(raw)).text.trim() || "OKAY"),
    async flash(partition, image, slot, onProgress) {
      if (slot === "all") {
        await run(() => fb.flashBlob(`${partition}_a`, image, (p) => onProgress(p / 2)));
        await run(() => fb.flashBlob(`${partition}_b`, image, (p) => onProgress(0.5 + p / 2)));
      } else await run(() => fb.flashBlob(slot === "current" ? partition : `${partition}_${slot}`, image, onProgress));
      onProgress(1);
    },
    boot: (image, onProgress) => run(() => fb.bootBlob(image, onProgress)),
    async flashFactoryZip(zip, wipe, onProgress, onReconnectNeeded) {
      expectingReconnect = true;
      try {
        await run(() => fb.flashFactoryZip(zip, wipe, onReconnectNeeded, onProgress));
      } finally {
        expectingReconnect = false;
      }
    },
    async reconnect() {
      fb.device = await navigator.usb.requestDevice({ filters: [FB_FILTER] });
      await fb._validateAndConnectDevice();
    },
    erase: (p) => run(async () => void (await fb.runCommand(`erase:${p}`))),
    setActive: (slot) => run(async () => void (await fb.runCommand(`set_active:${slot}`))),
    reboot: (target) => run(() => fb.reboot(target)).catch(() => {}),
    async close() {
      navigator.usb.removeEventListener("disconnect", onDisconnect);
      navigator.usb.removeEventListener("connect", onConnect);
      await fb.device?.close().catch(() => {});
      resolveGone();
    },
  };
}

/* ---------------------------------------------------------------- demo */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function connectFastbootDemo(): FastbootClient {
  let resolveGone!: () => void;
  const disconnected = new Promise<void>((r) => (resolveGone = r));
  const v: Record<string, string> = {
    product: "tokay",
    serialno: "4C1ADEMO7F2",
    variant: "MSM USF",
    "version-bootloader": "ripcurrent-16.3-12873291",
    "version-baseband": "g5400c-250918-251021-B-14388410",
    secure: "yes",
    unlocked: "no",
    "current-slot": "a",
    "slot-count": "2",
    "slot-successful:a": "yes",
    "slot-successful:b": "yes",
    "slot-unbootable:a": "no",
    "slot-unbootable:b": "no",
    "slot-retry-count:a": "7",
    "slot-retry-count:b": "7",
    "max-download-size": "0x10000000",
    "is-userspace": "no",
    "hw-revision": "MP1.0",
    "battery-voltage": "4211",
    "battery-soc-ok": "yes",
    "off-mode-charge": "1",
    "snapshot-update-status": "none",
    "anti": "1",
  };
  for (const p of ["boot", "init_boot", "vendor_boot", "dtbo", "vbmeta", "vbmeta_system", "vendor_kernel_boot", "pvmfw", "abl", "bl1", "bl2", "bl31", "gsa", "ldfw", "modem", "tzsw"])
    for (const s of ["a", "b"]) {
      v[`has-slot:${p}`] = "yes";
      v[`partition-type:${p}_${s}`] = "raw";
      v[`partition-size:${p}_${s}`] = "0x" + ((p.length * 0x400000 + 0x800000) >>> 0).toString(16);
    }
  for (const p of ["userdata", "metadata", "misc", "persist", "frp", "super"]) {
    v[`has-slot:${p}`] = "no";
    v[`partition-type:${p}`] = p === "userdata" ? "f2fs" : p === "metadata" ? "ext4" : "raw";
    v[`partition-size:${p}`] = p === "userdata" ? "0x1c4a000000" : p === "super" ? "0x220000000" : "0x1000000";
  }
  const transfer = async (size: number, onProgress: (p: number) => void, from = 0, span = 1) => {
    const steps = Math.max(8, Math.min(30, Math.round(size / 2e6)));
    for (let i = 1; i <= steps; i++) {
      await sleep(45);
      onProgress(from + (span * i) / steps);
    }
  };
  const guard = (needUnlock: boolean) => {
    if (needUnlock && v.unlocked !== "yes") throw new Error("FAIL: Flashing is not allowed in Lock State");
  };
  return {
    kind: "demo",
    name: "Pixel 9a (demo bootloader)",
    serial: v.serialno,
    disconnected,
    async vars() {
      await sleep(250);
      return { ...v };
    },
    async command(raw) {
      await sleep(120);
      const [cmd, ...rest] = raw.split(":");
      const arg = rest.join(":");
      if (cmd === "getvar") {
        if (arg === "all") return Object.entries(v).map(([k, val]) => `${k}: ${val}`).join("\n");
        if (!(arg in v)) throw new Error("FAIL: GetVar Variable Not found");
        return v[arg];
      }
      if (raw === "flashing unlock" || raw === "flashing lock") {
        await sleep(600);
        v.unlocked = raw === "flashing unlock" ? "yes" : "no";
        v.secure = v.unlocked === "yes" ? "no" : "yes";
        return `Device ${v.unlocked === "yes" ? "unlocked" : "locked"} (confirmed on device)`;
      }
      if (raw === "flashing get_unlock_ability") return "get_unlock_ability: 1";
      if (raw.startsWith("oem device-info")) return `Device unlocked: ${v.unlocked === "yes"}\nDevice critical unlocked: false\nCharger screen enabled: true`;
      if (cmd === "set_active") {
        v["current-slot"] = arg;
        return "OKAY";
      }
      throw new Error(`FAIL: unknown command '${raw}'`);
    },
    async flash(partition, image, slot, onProgress) {
      guard(true);
      const name = slot === "current" && v[`has-slot:${partition}`] === "yes" ? `${partition}_${v["current-slot"]}` : partition;
      if (!(`partition-size:${name}` in v) && !(`partition-size:${partition}_a` in v)) throw new Error(`FAIL: Partition ${name} not found`);
      if (slot === "all") {
        await transfer(image.size, onProgress, 0, 0.5);
        await transfer(image.size, onProgress, 0.5, 0.5);
      } else await transfer(image.size, onProgress);
    },
    async boot(image, onProgress) {
      guard(true);
      await transfer(image.size, onProgress);
    },
    async flashFactoryZip(zip, wipe, onProgress) {
      guard(true);
      const images = ["bootloader", "radio", "boot", "init_boot", "dtbo", "vendor_boot", "vendor_kernel_boot", "pvmfw", "vbmeta", "vbmeta_system", "super"];
      onProgress("unpack", "zip", 0);
      await transfer(zip.size, (p) => onProgress("unpack", "zip", p));
      for (const img of images) {
        onProgress(img === "bootloader" || img === "radio" ? "flash" : "flash", img, 0);
        await transfer(4e6 + img.length * 3e6, (p) => onProgress("flash", img, p));
        if (img === "radio") {
          onProgress("reboot", "bootloader", 0);
          await sleep(900);
        }
      }
      if (wipe) {
        onProgress("wipe", "userdata", 0);
        await sleep(700);
        onProgress("wipe", "userdata", 1);
      }
      onProgress("reboot", "device", 1);
    },
    async reconnect() {
      await sleep(200);
    },
    async erase(p) {
      guard(true);
      await sleep(500);
      if (!(`partition-type:${p}` in v) && !(`has-slot:${p}` in v)) throw new Error(`FAIL: Partition ${p} not found`);
    },
    async setActive(slot) {
      await sleep(200);
      v["current-slot"] = slot;
    },
    async reboot() {
      await sleep(400);
    },
    async close() {
      resolveGone();
    },
  };
}
