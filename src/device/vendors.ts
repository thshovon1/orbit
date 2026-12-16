/**
 * What Orbit knows about Android vendors: USB vendor IDs, driver situation per OS,
 * bootloader-unlock policy and the key combos for each boot mode.
 * Facts are deliberately conservative; links point to official pages only.
 */
export type UnlockPolicy = "official" | "account" | "region" | "none";

export interface Vendor {
  id: string;
  name: string;
  /** USB vendor IDs (lower-case hex) */
  vids: string[];
  /** Brand strings as they appear in ro.product.brand / the Play device list (lower-case). */
  brands: string[];
  unlock: UnlockPolicy;
  unlockNote: string;
  unlockUrl?: string;
  windowsDriver: string;
  driverUrl?: string;
  /** Hold these keys from power-off. */
  keys?: { bootloader?: string; recovery?: string; download?: string };
  flashTool?: string;
}

export const GOOGLE_USB_DRIVER = {
  url: "https://dl.google.com/android/repository/usb_driver_r13-windows.zip",
  sha256: "360b01d3dfb6c41621a3a64ae570dfac2c9a40cca1b5a1f136ae90d02f5e9e0b",
  version: "13",
  page: "https://developer.android.com/studio/run/win-usb",
};

export const LINKS = {
  oemDrivers: "https://developer.android.com/studio/run/oem-usb",
  platformTools: "https://developer.android.com/tools/releases/platform-tools",
  devOptions: "https://developer.android.com/studio/debug/dev-options",
  zadig: "https://zadig.akeo.ie/",
  locking: "https://source.android.com/docs/core/architecture/bootloader/locking_unlocking",
  factoryImages: "https://developers.google.com/android/images",
  flashTool: "https://flash.android.com/",
};

const GENERIC_WIN = "Windows 10/11 binds its built-in WinUSB driver to the ADB interface automatically. Only install the OEM driver if you also use the vendor's own PC suite.";

export const VENDORS: Vendor[] = [
  {
    id: "google",
    name: "Google",
    vids: ["18d1"],
    brands: ["google"],
    unlock: "official",
    unlockNote: "Enable OEM unlocking in Developer options, then `fastboot flashing unlock`. Carrier-locked units (e.g. some Verizon models) cannot unlock.",
    unlockUrl: LINKS.locking,
    windowsDriver: "Google USB Driver (official, WinUSB-based). Needed for fastboot on Windows; ADB usually works without it.",
    driverUrl: GOOGLE_USB_DRIVER.page,
    keys: { bootloader: "Power + Volume down", recovery: "Bootloader menu → Recovery mode" },
    flashTool: "Android Flash Tool (flash.android.com) or the Fastboot page here with a factory image",
  },
  {
    id: "samsung",
    name: "Samsung",
    vids: ["04e8"],
    brands: ["samsung"],
    unlock: "region",
    unlockNote: "Exynos and Snapdragon models sold outside the US/Canada/China can unlock via OEM unlocking + Download mode long-press Volume up. Unlocking trips Knox permanently (Samsung Pay, Secure Folder stop working). US Snapdragon units cannot unlock.",
    windowsDriver: "Samsung's driver claims the ADB interface with its own stack, which blocks WebUSB. Use WinUSB (via Zadig) for the ADB interface, or don't install Samsung's driver.",
    driverUrl: "https://developer.samsung.com/android-usb-driver",
    keys: { download: "Volume up + Volume down, then plug in USB", recovery: "Power + Volume up (plugged in)" },
    flashTool: "Odin / Heimdall (Download mode) — Samsung devices have no fastboot",
  },
  {
    id: "xiaomi",
    name: "Xiaomi / Redmi / POCO",
    vids: ["2717"],
    brands: ["xiaomi", "redmi", "poco"],
    unlock: "account",
    unlockNote: "Requires binding a Mi account in Developer options, then Xiaomi's Mi Unlock tool with a waiting period (typically 7+ days). HyperOS builds in China add extra eligibility requirements.",
    unlockUrl: "https://en.miui.com/unlock/",
    windowsDriver: GENERIC_WIN,
    keys: { bootloader: "Power + Volume down", recovery: "Power + Volume up" },
    flashTool: "Mi Flash (fastboot ROM) or the Fastboot page here",
  },
  {
    id: "oneplus",
    name: "OnePlus",
    vids: ["2a70", "22d9"],
    brands: ["oneplus"],
    unlock: "official",
    unlockNote: "Enable OEM unlocking, then `fastboot flashing unlock`. Some carrier models need an unlock token from OnePlus. Wipes the device.",
    windowsDriver: GENERIC_WIN,
    keys: { bootloader: "Power + Volume up + Volume down", recovery: "Power + Volume down" },
    flashTool: "Fastboot / MSM Download Tool (EDL, service centres)",
  },
  {
    id: "motorola",
    name: "Motorola",
    vids: ["22b8"],
    brands: ["motorola", "moto"],
    unlock: "official",
    unlockNote: "Request an unlock code from Motorola's portal using `fastboot oem get_unlock_data`. Carrier variants are often excluded.",
    unlockUrl: "https://en-us.support.motorola.com/app/standalone/bootloader/unlock-your-device-a",
    windowsDriver: "Motorola Device Manager installs ADB + fastboot drivers. Fastboot on Windows needs a WinUSB-compatible driver.",
    keys: { bootloader: "Power + Volume down" },
    flashTool: "Fastboot (Rescue and Smart Assistant for stock firmware)",
  },
  {
    id: "sony",
    name: "Sony",
    vids: ["0fce"],
    brands: ["sony"],
    unlock: "official",
    unlockNote: "Get an unlock code from Sony's developer site using the IMEI. Some regions/carriers are excluded; unlocking erases DRM keys on older models.",
    unlockUrl: "https://developer.sony.com/open-source/aosp-on-xperia-open-devices/get-started/unlock-bootloader",
    windowsDriver: GENERIC_WIN,
    keys: { bootloader: "Hold Volume up while plugging in USB (blue LED)" },
    flashTool: "Fastboot / Xperia Companion",
  },
  {
    id: "nothing",
    name: "Nothing / CMF",
    vids: ["2b0e", "18d1"],
    brands: ["nothing", "cmf"],
    unlock: "official",
    unlockNote: "Enable OEM unlocking, then `fastboot flashing unlock`.",
    windowsDriver: GENERIC_WIN,
    keys: { bootloader: "Power + Volume down" },
    flashTool: "Fastboot",
  },
  {
    id: "oppo",
    name: "OPPO / realme",
    vids: ["22d9", "18d1"],
    brands: ["oppo", "realme"],
    unlock: "account",
    unlockNote: "Only some models, through the In-depth Test / Deep Testing app, and the program has been paused for many recent devices.",
    windowsDriver: GENERIC_WIN,
    keys: { bootloader: "Power + Volume down", recovery: "Power + Volume down (menu)" },
    flashTool: "Fastboot where unlocked; otherwise service-centre tools",
  },
  {
    id: "vivo",
    name: "vivo / iQOO",
    vids: ["2d95"],
    brands: ["vivo", "iqoo"],
    unlock: "none",
    unlockNote: "vivo doesn't offer bootloader unlocking for current models.",
    windowsDriver: GENERIC_WIN,
    keys: { recovery: "Power + Volume up" },
  },
  {
    id: "huawei",
    name: "HUAWEI / HONOR",
    vids: ["12d1", "339b"],
    brands: ["huawei", "honor"],
    unlock: "none",
    unlockNote: "HUAWEI stopped issuing unlock codes in 2018; HONOR devices are likewise locked.",
    windowsDriver: GENERIC_WIN,
    keys: { recovery: "Power + Volume up" },
  },
  {
    id: "asus",
    name: "ASUS",
    vids: ["0b05"],
    brands: ["asus"],
    unlock: "official",
    unlockNote: "Through ASUS's Unlock Device App where offered; the program has been suspended for some newer models.",
    windowsDriver: GENERIC_WIN,
    keys: { bootloader: "Power + Volume up" },
  },
  {
    id: "lenovo",
    name: "Lenovo",
    vids: ["17ef"],
    brands: ["lenovo"],
    unlock: "region",
    unlockNote: "Selected tablets via Lenovo's unlock-code site using `fastboot oem get_unlock_data`.",
    windowsDriver: GENERIC_WIN,
    keys: { bootloader: "Power + Volume down" },
  },
  {
    id: "lg",
    name: "LG",
    vids: ["1004"],
    brands: ["lg", "lge"],
    unlock: "none",
    unlockNote: "LG closed its unlock portal when it left the phone business (2021).",
    windowsDriver: GENERIC_WIN,
    keys: { download: "Volume up while plugging in USB" },
  },
  {
    id: "zte",
    name: "ZTE / nubia / RedMagic",
    vids: ["19d2"],
    brands: ["zte", "nubia"],
    unlock: "region",
    unlockNote: "Some nubia/RedMagic global models unlock with `fastboot flashing unlock`; most ZTE phones don't.",
    windowsDriver: GENERIC_WIN,
    keys: { bootloader: "Power + Volume down" },
  },
  {
    id: "hmd",
    name: "Nokia / HMD",
    vids: ["2e04"],
    brands: ["nokia", "hmd", "hmd global"],
    unlock: "none",
    unlockNote: "HMD doesn't officially support unlocking on retail Nokia/HMD phones.",
    windowsDriver: GENERIC_WIN,
    keys: { recovery: "Power + Volume up" },
  },
  {
    id: "fairphone",
    name: "Fairphone",
    vids: ["2ae5", "18d1"],
    brands: ["fairphone"],
    unlock: "official",
    unlockNote: "Officially supported: enter the unlock code from Fairphone's site (newer models), then `fastboot flashing unlock`.",
    windowsDriver: GENERIC_WIN,
    keys: { bootloader: "Power + Volume down" },
  },
  {
    id: "transsion",
    name: "TECNO / Infinix / itel",
    vids: ["1d5c", "0e8d"],
    brands: ["tecno", "infinix", "itel"],
    unlock: "region",
    unlockNote: "Many MediaTek models allow `fastboot flashing unlock` after enabling OEM unlocking; some need an unlock key.",
    windowsDriver: GENERIC_WIN,
    keys: { recovery: "Power + Volume up" },
  },
];

/** Non-vendor chips and special boot modes, matched on VID:PID. */
export const SPECIAL_MODES: { vid: string; pid?: string; name: string; note: string }[] = [
  { vid: "05c6", pid: "9008", name: "Qualcomm EDL (9008)", note: "Emergency download mode. Needs Qualcomm's QDLoader driver and a vendor-signed programmer — not something a browser can drive." },
  { vid: "0e8d", pid: "2000", name: "MediaTek BROM/Preloader", note: "MediaTek boot ROM. Needs MediaTek's VCOM/USB serial driver and SP Flash Tool." },
  { vid: "0e8d", pid: "0003", name: "MediaTek BROM", note: "MediaTek boot ROM download mode." },
  { vid: "04e8", pid: "685d", name: "Samsung Download mode (Odin)", note: "Flash with Odin/Heimdall. Samsung phones have no fastboot." },
  { vid: "1782", name: "Unisoc / Spreadtrum", note: "Unisoc download mode: needs SPD drivers and ResearchDownload." },
];

export function vendorByVid(vid: number | string): Vendor | undefined {
  const v = (typeof vid === "number" ? vid.toString(16).padStart(4, "0") : vid).toLowerCase();
  // Google's VID is shared by many OEMs that reuse AOSP's defaults; prefer the exact owner.
  return VENDORS.find((x) => x.vids[0] === v) ?? VENDORS.find((x) => x.vids.includes(v));
}

export function vendorByBrand(brand: string): Vendor | undefined {
  const b = brand.trim().toLowerCase();
  return VENDORS.find((v) => v.brands.includes(b) || v.brands.some((x) => b.startsWith(x)));
}

export const UNLOCK_META: Record<UnlockPolicy, { label: string; tone: "emerald" | "amber" | "orange" | "rose" }> = {
  official: { label: "Officially unlockable", tone: "emerald" },
  account: { label: "Unlock with account + wait", tone: "amber" },
  region: { label: "Depends on model/region", tone: "orange" },
  none: { label: "Not unlockable", tone: "rose" },
};

/* ------------------------------------------------------------------ setup scripts */
export function linuxUdevRules(vids: string[]) {
  const uniq = [...new Set(vids.map((v) => v.toLowerCase()))].sort();
  return [
    "# /etc/udev/rules.d/51-android.rules — generated by Orbit",
    "# Lets your user open Android devices over USB (WebUSB, adb, fastboot) without root.",
    ...uniq.map((v) => `SUBSYSTEM=="usb", ATTR{idVendor}=="${v}", MODE="0660", TAG+="uaccess"`),
    "",
  ].join("\n");
}

export function linuxInstallCommands() {
  return [
    "sudo cp 51-android.rules /etc/udev/rules.d/51-android.rules",
    "sudo udevadm control --reload-rules && sudo udevadm trigger",
    "# then unplug and re-plug the phone",
  ].join("\n");
}

/**
 * A self-elevating PowerShell script that (1) lists Android USB devices and the driver bound
 * to each, and (2) installs Google's signed USB driver (checksum-verified) for Pixel/fastboot.
 */
export function windowsDriverScript() {
  const vids = [...new Set(VENDORS.flatMap((v) => v.vids))].map((v) => `"VID_${v.toUpperCase()}"`).join(", ");
  return `# Orbit — Android USB driver helper for Windows 10/11
# Run: right-click → "Run with PowerShell" (it asks for administrator rights).
#Requires -Version 5.1
$ErrorActionPreference = "Stop"
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File \`"$PSCommandPath\`""
  exit
}

Write-Host "== Android USB devices ==" -ForegroundColor Cyan
$vids = @(${vids})
$devs = Get-PnpDevice -PresentOnly | Where-Object { $id = $_.InstanceId; $vids | Where-Object { $id -match $_ } }
if (-not $devs) { Write-Host "No Android devices found. Plug the phone in and unlock it." -ForegroundColor Yellow }
foreach ($d in $devs) {
  $svc = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName DEVPKEY_Device_Service -ErrorAction SilentlyContinue).Data
  $hint = switch -Regex ($svc) {
    "^WinUSB$" { "OK for WebUSB" }
    "ssudadb|ssudbus" { "Samsung driver: blocks WebUSB (switch this interface to WinUSB with Zadig)" }
    "^$" { "No driver bound" }
    default { "Driver: $svc" }
  }
  "{0,-46} {1,-8} {2}" -f $d.FriendlyName, $d.Status, $hint
}

$answer = Read-Host "\`nInstall Google's official USB driver (for Pixel ADB + fastboot)? [y/N]"
if ($answer -notmatch "^[yY]") { exit }
$zip = Join-Path $env:TEMP "orbit_usb_driver.zip"
$dir = Join-Path $env:TEMP "orbit_usb_driver"
Invoke-WebRequest -UseBasicParsing "${GOOGLE_USB_DRIVER.url}" -OutFile $zip
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
if ($hash -ne "${GOOGLE_USB_DRIVER.sha256}") { throw "Checksum mismatch ($hash). Aborting." }
Expand-Archive $zip -DestinationPath $dir -Force
pnputil /add-driver (Join-Path $dir "usb_driver\\android_winusb.inf") /install
Write-Host "Done. Unplug and re-plug the phone, then reload Orbit." -ForegroundColor Green
pause
`;
}
