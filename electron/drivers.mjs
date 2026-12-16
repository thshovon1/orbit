// Windows USB driver tools for the desktop build.
//
//   listDevices()        what Windows sees: every Android-looking USB interface, its driver service and state
//   installGoogleDriver() downloads Google's USB driver (SHA-256 pinned), then installs it with
//                        pnputil behind a UAC prompt. WinUSB-based, so Orbit's WebUSB engine,
//                        adb and fastboot can all use it.
import { app } from "electron";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { download, powershell, psq, unzip } from "./util.mjs";

const IS_WIN = process.platform === "win32";

export const GOOGLE_USB_DRIVER = {
  url: "https://dl.google.com/android/repository/usb_driver_r13-windows.zip",
  sha256: "360b01d3dfb6c41621a3a64ae570dfac2c9a40cca1b5a1f136ae90d02f5e9e0b",
  version: "13",
};

const unsupported = () => ({ supported: false, devices: [] });

/** @param {string[]} vids four-hex-digit USB vendor IDs of Android OEMs */
export async function listDevices(vids = []) {
  if (!IS_WIN) return unsupported();
  const v = (Array.isArray(vids) ? vids : []).filter((x) => /^[0-9a-f]{4}$/i.test(x)).join("|") || "18D1";
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$all = Get-CimInstance Win32_PnPEntity | Where-Object {
  $_.DeviceID -match '^USB\\\\VID_(${v})' -or $_.PNPClass -eq 'AndroidUsbDeviceClass' -or
  $_.Name -match 'ADB|Android|Fastboot|Bootloader|Qualcomm HS-USB|MediaTek|Download Mode'
}
$out = @($all | ForEach-Object {
  [pscustomobject]@{ name = $_.Name; id = $_.DeviceID; cls = $_.PNPClass; service = $_.Service; status = $_.Status; problem = [int]$_.ConfigManagerErrorCode; manufacturer = $_.Manufacturer }
})
ConvertTo-Json -InputObject $out -Compress -Depth 3
`;
  const r = await powershell(script, { timeout: 25000 });
  if (r.code !== 0 && !r.stdout.trim()) throw new Error(r.stderr.trim() || "PowerShell failed to list devices.");
  let rows = [];
  try {
    rows = JSON.parse(r.stdout.trim() || "[]");
  } catch {
    rows = [];
  }
  if (!Array.isArray(rows)) rows = [rows];
  const devices = rows
    .filter((d) => d && d.id)
    .map((d) => {
      const m = /VID_([0-9A-F]{4})&PID_([0-9A-F]{4})(?:&MI_([0-9A-F]{2}))?/i.exec(d.id) ?? [];
      return {
        name: d.name ?? "Unknown device",
        id: d.id,
        cls: d.cls ?? "",
        service: d.service ?? "",
        status: d.status ?? "",
        problem: d.problem ?? 0,
        manufacturer: d.manufacturer ?? "",
        vid: m[1]?.toLowerCase() ?? "",
        pid: m[2]?.toLowerCase() ?? "",
        iface: m[3] ?? null,
      };
    });
  return { supported: true, devices };
}

const EXIT = {
  0: { ok: true, message: "Google USB driver installed." },
  3010: { ok: true, message: "Google USB driver installed. Windows asks for a restart before it's used." },
  259: { ok: true, message: "Driver added to Windows. No connected device matched it yet: plug the phone in (USB debugging on) and it will be used automatically." },
  1223: { ok: false, message: "Administrator permission was declined, so nothing was installed." },
};

export async function installGoogleDriver(onProgress) {
  if (!IS_WIN) throw new Error("The Google USB driver is only for Windows.");
  const d = GOOGLE_USB_DRIVER;
  const zip = await download(d.url, { algo: "sha256", digest: d.sha256, label: `Google USB driver r${d.version}`, onProgress });
  const dir = join(app.getPath("userData"), "usb_driver");
  await rm(dir, { recursive: true, force: true });
  await unzip(zip, dir);
  const inf = join(dir, "usb_driver", "android_winusb.inf");
  if (!existsSync(inf)) throw new Error("The driver package didn't contain android_winusb.inf.");
  onProgress({ done: 1, total: 1, label: "Waiting for administrator approval…" });

  const log = join(tmpdir(), `orbit-pnputil-${Date.now()}.log`);
  const script = `
$inf = ${psq(inf)}
$log = ${psq(log)}
try {
  $p = Start-Process -FilePath "$env:SystemRoot\\System32\\cmd.exe" -ArgumentList '/d','/c',('pnputil.exe /add-driver "' + $inf + '" /install > "' + $log + '" 2>&1') -Verb RunAs -WindowStyle Hidden -Wait -PassThru
  exit $p.ExitCode
} catch {
  exit 1223
}
`;
  const r = await powershell(script, { timeout: 10 * 60 * 1000 });
  const output = await readFile(log, "utf8").catch(() => "");
  await rm(log, { force: true }).catch(() => {});
  const known = EXIT[r.code];
  onProgress({ done: 1, total: 1, label: "Done", finished: true });
  if (known) return { ...known, code: r.code, log: output.trim() };
  return { ok: false, code: r.code, log: output.trim(), message: `pnputil exited with code ${r.code}. See the log for details.` };
}

export function openDeviceManager() {
  if (!IS_WIN) throw new Error("Device Manager is a Windows tool.");
  spawn("mmc.exe", ["devmgmt.msc"], { detached: true, stdio: "ignore", windowsHide: false }).unref();
}
