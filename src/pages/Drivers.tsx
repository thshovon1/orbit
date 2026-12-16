import { AnimatePresence, motion } from "motion/react";
import {
  Apple,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Monitor,
  Plug,
  RefreshCw,
  ScanSearch,
  Smartphone,
  Terminal,
  Usb,
  XCircle,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { connectUsbDevice } from "@/app/connect";
import { toast, useApp } from "@/app/store";
import { isDesktop, isWindowsDesktop } from "@/native";
import { AdbEngineCard, WindowsDriversCard } from "./DesktopTools";
import { GOOGLE_USB_DRIVER, LINKS, SPECIAL_MODES, VENDORS, linuxInstallCommands, linuxUdevRules, vendorByVid, windowsDriverScript } from "@/device/vendors";
import { Badge, Button, Card, CardHeader, cx, download, Segmented, type Tone } from "@/ui/kit";

type OS = "windows" | "mac" | "linux" | "chromeos" | "android";

function detectOS(): OS {
  const p = ((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || navigator.userAgent).toLowerCase();
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) return "android";
  if (ua.includes("cros")) return "chromeos";
  if (p.includes("win")) return "windows";
  if (p.includes("mac")) return "mac";
  return "linux";
}

/* ------------------------------------------------------------------ USB mode detection */
interface Iface {
  cls: number;
  sub: number;
  proto: number;
  name?: string;
}
interface Mode {
  key: string;
  label: string;
  tone: Tone;
}
const hex4 = (n: number) => n.toString(16).padStart(4, "0");

function interfacesOf(d: USBDevice): Iface[] {
  return d.configurations.flatMap((c) => c.interfaces.flatMap((i) => i.alternates.map((a) => ({ cls: a.interfaceClass, sub: a.interfaceSubclass, proto: a.interfaceProtocol, name: a.interfaceName ?? undefined }))));
}

function modesOf(d: USBDevice): Mode[] {
  const out: Mode[] = [];
  const add = (m: Mode) => !out.some((x) => x.key === m.key) && out.push(m);
  for (const i of interfacesOf(d)) {
    if (i.cls === 0xff && i.sub === 0x42 && i.proto === 0x01) add({ key: "adb", label: "ADB", tone: "emerald" });
    else if (i.cls === 0xff && i.sub === 0x42 && i.proto === 0x03) add({ key: "fastboot", label: "Fastboot", tone: "accent" });
    else if (i.cls === 0x06 || /mtp/i.test(i.name ?? "")) add({ key: "mtp", label: "MTP / PTP", tone: "slate" });
    else if (i.cls === 0xe0 || (i.cls === 0x02 && i.sub === 0x02 && i.proto === 0xff)) add({ key: "rndis", label: "USB tethering", tone: "slate" });
    else if (i.cls === 0x08) add({ key: "msc", label: "Mass storage", tone: "slate" });
    else if (i.cls === 0x01) add({ key: "audio", label: "USB audio", tone: "slate" });
    else if (i.cls === 0x02 || i.cls === 0x0a) add({ key: "serial", label: "Serial / modem", tone: "slate" });
  }
  return out;
}

function diagnose(d: USBDevice): { tone: "ok" | "warn" | "bad" | "info"; text: string; action?: "adb" | "fastboot" } {
  const vid = hex4(d.vendorId);
  const pid = hex4(d.productId);
  const special = SPECIAL_MODES.find((m) => m.vid === vid && (!m.pid || m.pid === pid));
  if (special) return { tone: "info", text: `${special.name}: ${special.note}` };
  const modes = modesOf(d).map((m) => m.key);
  if (modes.includes("adb")) return { tone: "ok", text: "USB debugging is on. Orbit can connect.", action: "adb" };
  if (modes.includes("fastboot")) return { tone: "ok", text: "In fastboot mode. Open the Fastboot page.", action: "fastboot" };
  if (modes.includes("mtp")) return { tone: "warn", text: "Only file transfer is exposed: turn on USB debugging in Developer options (and accept the prompt on the phone)." };
  if (!d.configurations.length) return { tone: "warn", text: "The browser couldn't read this device's interfaces. Unplug and re-plug it." };
  return { tone: "bad", text: "No ADB or fastboot interface. Enable USB debugging, or check the cable is a data cable (not charge-only)." };
}

/* ------------------------------------------------------------------ page */
export default function Drivers() {
  const [os, setOs] = useState<OS>(detectOS);
  return (
    <div className="mx-auto flex max-w-[1250px] flex-col gap-4 px-4 pb-24 md:px-6 md:pb-6">
      {isDesktop && (
        <div className={cx("grid gap-4", isWindowsDesktop && "xl:grid-cols-2")}>
          <AdbEngineCard />
          {isWindowsDesktop && <WindowsDriversCard />}
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Readiness os={os} />
        <PhoneChecklist />
      </div>
      <UsbInspector />
      <Card>
        <CardHeader icon={<Laptop />} title="Computer setup" subtitle="What your operating system needs for ADB and fastboot over USB" actions={<Segmented size="sm" value={os} onChange={setOs} options={[{ value: "windows", label: "Windows" }, { value: "mac", label: "macOS" }, { value: "linux", label: "Linux" }, { value: "chromeos", label: "ChromeOS" }, { value: "android", label: "Android" }]} />} />
        <div className="px-5 pb-5">
          {os === "windows" && <WindowsSetup />}
          {os === "mac" && <MacSetup />}
          {os === "linux" && <LinuxSetup />}
          {os === "chromeos" && <Simple icon={<Laptop />} title="ChromeOS works out of the box">Use Chrome itself (not the Linux container). If a device doesn't show up, go to Settings → Advanced → Developers and make sure no Android/Linux container is holding the USB device.</Simple>}
          {os === "android" && <Simple icon={<Smartphone />} title="Phone-to-phone over USB OTG">Chrome on Android supports WebUSB. Connect the other phone with a USB-C to USB-C (or OTG) cable, open Orbit, and tap Connect. Keep the host phone charged: it powers the link.</Simple>}
        </div>
      </Card>
      <Troubleshooting />
    </div>
  );
}

/* ------------------------------------------------------------------ readiness */
function Readiness({ os }: { os: OS }) {
  const checks = useMemo(() => {
    const w = window as Window & { VideoDecoder?: unknown; AudioDecoder?: unknown };
    const ua = navigator.userAgent;
    const chromium = /Chrome\/|Chromium\/|Edg\//.test(ua);
    return [
      { ok: "usb" in navigator, label: "WebUSB", note: "Talk to ADB and fastboot directly", critical: true, fix: "Use Chrome, Edge, Opera, Brave or Arc (desktop or Android). Firefox and Safari don't support WebUSB." },
      { ok: isSecureContext, label: "Secure context", note: "HTTPS or localhost", critical: true, fix: "Open Orbit over https:// or from localhost." },
      { ok: !!w.VideoDecoder, label: "WebCodecs video", note: "Hardware H.264 decode for mirroring and webcam", critical: false, fix: "Update the browser to a recent version." },
      { ok: !!w.AudioDecoder, label: "WebCodecs audio", note: "Opus audio forwarding (raw PCM is used as a fallback)", critical: false, fix: "Audio still works over raw PCM." },
      { ok: "pictureInPictureEnabled" in document && document.pictureInPictureEnabled, label: "Picture-in-picture", note: "Floating webcam window", critical: false, fix: "Optional." },
      { ok: typeof MediaRecorder !== "undefined", label: "MediaRecorder", note: "Screen and camera recording", critical: false, fix: "Optional." },
      { ok: chromium, label: "Chromium engine", note: chromium ? "Detected" : "Not detected", critical: false, fix: "Orbit is built and tested for Chromium browsers." },
    ];
  }, []);
  const score = checks.filter((c) => c.ok).length;
  const blocked = checks.some((c) => c.critical && !c.ok);
  const osLabel = { windows: "Windows", mac: "macOS", linux: "Linux", chromeos: "ChromeOS", android: "Android" }[os];
  return (
    <Card>
      <CardHeader icon={<Monitor />} title="This browser" subtitle={`${osLabel} · ${score}/${checks.length} capabilities available`} actions={blocked ? <Badge tone="rose">Can't connect devices</Badge> : <Badge tone="emerald" dot>Ready</Badge>} />
      <div className="grid gap-1.5 px-5 pb-5 sm:grid-cols-2">
        {checks.map((c) => (
          <div key={c.label} className="flex items-start gap-2.5 rounded-xl bg-panel-2 px-3 py-2.5" title={c.ok ? undefined : c.fix}>
            {c.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" /> : c.critical ? <XCircle className="mt-0.5 size-4 shrink-0 text-bad" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-warn" />}
            <div className="min-w-0">
              <div className="text-[13px] font-medium">{c.label}</div>
              <div className="text-[11.5px] leading-snug text-faint">{c.ok ? c.note : c.fix}</div>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function PhoneChecklist() {
  const steps = [
    ["Turn on Developer options", "Settings → About phone → tap Build number 7 times (Software information on Samsung, MIUI/HyperOS version on Xiaomi)."],
    ["Enable USB debugging", "Settings → System → Developer options → USB debugging."],
    ["Allow this computer", "Plug in, unlock the phone and accept “Allow USB debugging?” Tick “Always allow” to skip it next time."],
    ["Vendor extras", "Xiaomi: also enable “USB debugging (Security settings)” for touch control. OPPO/realme: “Disable permission monitoring”. Huawei: “Allow ADB debugging in charge only mode”."],
  ];
  return (
    <Card>
      <CardHeader icon={<Smartphone />} title="On the phone" subtitle="One-time setup, about a minute" actions={<a className="text-xs text-accent hover:underline" href={LINKS.devOptions} target="_blank" rel="noreferrer">Android docs ↗</a>} />
      <ol className="space-y-2 px-5 pb-5">
        {steps.map(([t, d], i) => (
          <li key={t} className="flex gap-3">
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-accent-grad text-xs font-semibold text-accent-fg">{i + 1}</span>
            <div>
              <div className="text-[13.5px] font-medium">{t}</div>
              <div className="text-[12.5px] leading-relaxed text-muted">{d}</div>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/* ------------------------------------------------------------------ USB inspector */
function UsbInspector() {
  const [devices, setDevices] = useState<USBDevice[]>([]);
  const [pulse, setPulse] = useState<string | null>(null);
  const supported = "usb" in navigator;
  const refresh = useCallback(async () => {
    if (supported) setDevices(await navigator.usb.getDevices());
  }, [supported]);
  useEffect(() => {
    if (!supported) return;
    void refresh();
    const on = (e: USBConnectionEvent) => {
      setPulse(`${e.type === "connect" ? "Connected" : "Disconnected"}: ${e.device.productName ?? hex4(e.device.vendorId)}`);
      void refresh();
    };
    navigator.usb.addEventListener("connect", on);
    navigator.usb.addEventListener("disconnect", on);
    return () => {
      navigator.usb.removeEventListener("connect", on);
      navigator.usb.removeEventListener("disconnect", on);
    };
  }, [refresh, supported]);

  const scan = async () => {
    try {
      await navigator.usb.requestDevice({ filters: [] });
      await refresh();
    } catch (e) {
      if (!/No device selected/i.test(String(e))) toast({ tone: "error", title: "USB scan failed", body: String(e) });
    }
  };

  return (
    <Card>
      <CardHeader
        icon={<ScanSearch />}
        title="USB inspector"
        subtitle="Live view of devices this site may access, with the mode each one is in"
        actions={
          <>
            <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={refresh} disabled={!supported}>
              Refresh
            </Button>
            <Button size="sm" variant="primary" icon={<Usb className="size-3.5" />} onClick={scan} disabled={!supported}>
              Inspect a device
            </Button>
          </>
        }
      />
      <div className="px-5 pb-5">
        <AnimatePresence>
          {pulse && (
            <motion.div key={pulse} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mb-3 text-xs text-muted">
              <Plug className="mr-1 inline size-3.5 text-accent" /> {pulse}
            </motion.div>
          )}
        </AnimatePresence>
        {!supported ? (
          <div className="rounded-xl bg-panel-2 p-4 text-sm text-muted">WebUSB isn't available here, so devices can't be inspected. The setup guides below still apply.</div>
        ) : devices.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-2 p-6 text-center text-sm text-muted">
            No devices granted yet. Plug in a phone and click <b>Inspect a device</b>: the picker lists every USB device, so you can check what mode a phone is in even before USB debugging is on.
          </div>
        ) : (
          <div className="grid gap-2 md:grid-cols-2">
            {devices.map((d, i) => (
              <UsbRow key={`${d.vendorId}:${d.productId}:${d.serialNumber ?? i}`} d={d} />
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

function UsbRow({ d }: { d: USBDevice }) {
  const v = vendorByVid(d.vendorId);
  const modes = modesOf(d);
  const diag = diagnose(d);
  const navigate = useApp((s) => s.navigate);
  const icon = { ok: <CheckCircle2 className="size-4 text-ok" />, warn: <CircleAlert className="size-4 text-warn" />, bad: <XCircle className="size-4 text-bad" />, info: <Zap className="size-4 text-info" /> }[diag.tone];
  return (
    <div className="rounded-2xl border border-line bg-panel-2 p-3.5">
      <div className="flex items-start gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-panel-3 text-accent">
          <Smartphone className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{d.productName || "USB device"}</div>
          <div className="truncate text-xs text-faint">
            {d.manufacturerName || v?.name || "Unknown vendor"} · <span className="font-mono">{hex4(d.vendorId)}:{hex4(d.productId)}</span>
            {d.serialNumber ? ` · ${d.serialNumber}` : ""}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {modes.length ? modes.map((m) => <Badge key={m.key} tone={m.tone}>{m.label}</Badge>) : <Badge tone="slate">No known interfaces</Badge>}
            {d.opened && <Badge tone="info">In use</Badge>}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-start gap-2 text-[12.5px] leading-relaxed text-muted">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <span className="flex-1">{diag.text}</span>
        {diag.action === "adb" && (
          <Button size="sm" variant="primary" onClick={() => connectUsbDevice()}>
            Connect
          </Button>
        )}
        {diag.action === "fastboot" && (
          <Button size="sm" variant="primary" onClick={() => navigate("fastboot")}>
            Fastboot
          </Button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ OS guides */
function WindowsSetup() {
  const script = useMemo(windowsDriverScript, []);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3 text-sm leading-relaxed text-muted">
        <p>
          <b className="text-fg">ADB usually needs nothing.</b> Android's ADB interface tells Windows 10/11 to load the built-in <i>WinUSB</i> driver, and that is exactly what the browser needs.
        </p>
        <p>
          <b className="text-fg">Fastboot (Pixel and most AOSP-style phones)</b> needs Google's signed USB driver. The script on the right installs it and also lists every Android interface with the driver bound to it, so you can see at a glance what's blocking WebUSB.
        </p>
        <p>
          <b className="text-fg">Samsung's driver blocks WebUSB.</b> If the inspector shows the device but connecting fails, switch the ADB interface to WinUSB with{" "}
          <a className="text-accent hover:underline" href={LINKS.zadig} target="_blank" rel="noreferrer">
            Zadig
          </a>{" "}
          (Options → List all devices → pick the “ADB Interface” → WinUSB → Replace driver).
        </p>
        <p>
          <b className="text-fg">“Device busy”</b> means another ADB program (Android Studio, scrcpy, vendor suites) holds the phone. Run <code className="kbd">adb kill-server</code> or close those apps.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <a href={GOOGLE_USB_DRIVER.page} target="_blank" rel="noreferrer">
            <Button size="sm" icon={<ExternalLink className="size-3.5" />}>Google USB Driver</Button>
          </a>
          <a href={LINKS.oemDrivers} target="_blank" rel="noreferrer">
            <Button size="sm" icon={<ExternalLink className="size-3.5" />}>OEM driver list</Button>
          </a>
          <a href={LINKS.platformTools} target="_blank" rel="noreferrer">
            <Button size="sm" icon={<ExternalLink className="size-3.5" />}>Platform-tools</Button>
          </a>
        </div>
      </div>
      <CodeBlock title="orbit-drivers.ps1" lang="PowerShell" code={script} filename="orbit-drivers.ps1" note={`Downloads usb_driver r${GOOGLE_USB_DRIVER.version} from dl.google.com and verifies its SHA-256 before installing with pnputil.`} />
    </div>
  );
}

function MacSetup() {
  return (
    <Simple icon={<Apple />} title="Nothing to install on macOS">
      macOS gives the browser direct access to ADB and fastboot interfaces. If the phone won't connect: quit Android File Transfer, Android Studio or any running <code className="kbd">adb</code> server (<code className="kbd">adb kill-server</code>), and try a different cable or port. USB-C hubs sometimes drop data lines.
    </Simple>
  );
}

function LinuxSetup() {
  const [picked, setPicked] = useState<string[]>(() => ["18d1", "04e8", "2717", "2a70", "22b8", "0fce", "2b0e", "22d9"]);
  const rules = linuxUdevRules(picked);
  const all = [...new Set(VENDORS.flatMap((v) => v.vids))];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3 text-sm leading-relaxed text-muted">
        <p>Linux needs a udev rule so your user (not just root) can open the phone. Pick the vendors you use. The rule grants access to whoever is logged in at the seat (<code className="kbd">uaccess</code>), which is safer than world-writable modes.</p>
        <div className="flex flex-wrap gap-1.5">
          {all.map((vid) => {
            const on = picked.includes(vid);
            return (
              <button key={vid} onClick={() => setPicked((p) => (on ? p.filter((x) => x !== vid) : [...p, vid]))} className={cx("rounded-full border px-2.5 py-1 text-xs transition-colors", on ? "border-[color-mix(in_oklab,var(--a)_50%,transparent)] bg-[color-mix(in_oklab,var(--a)_12%,transparent)] text-fg" : "border-line text-faint hover:text-muted")}>
                {vendorByVid(vid)?.name.split(" ")[0] ?? vid} <span className="font-mono opacity-60">{vid}</span>
              </button>
            );
          })}
        </div>
        <CodeBlock title="Then run" lang="shell" code={linuxInstallCommands()} compact />
      </div>
      <CodeBlock title="51-android.rules" lang="udev" code={rules} filename="51-android.rules" />
    </div>
  );
}

function Simple({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 rounded-2xl bg-panel-2 p-5">
      <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-panel-3 text-accent [&_svg]:size-5">{icon}</div>
      <div>
        <div className="font-medium">{title}</div>
        <p className="mt-1 text-sm leading-relaxed text-muted">{children}</p>
      </div>
    </div>
  );
}

export function CodeBlock({ title, lang, code, filename, note, compact }: { title: string; lang: string; code: string; filename?: string; note?: string; compact?: boolean }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast({ tone: "success", title: "Copied" });
    } catch {
      toast({ tone: "warn", title: "Clipboard blocked", body: "Select the text and copy it manually." });
    }
  };
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-[color-mix(in_oklab,var(--bg)_70%,black)]">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Terminal className="size-3.5 text-faint" />
        <span className="truncate font-mono text-xs">{title}</span>
        <Badge tone="slate" className="ml-1">{lang}</Badge>
        <div className="ml-auto flex gap-1">
          <Button size="icon-sm" variant="ghost" onClick={copy} aria-label="Copy" title="Copy">
            <Copy className="size-3.5" />
          </Button>
          {filename && (
            <Button size="icon-sm" variant="ghost" onClick={() => download(new Blob([code], { type: "text/plain" }), filename)} aria-label="Download" title="Download">
              <Download className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      <pre className={cx("overflow-auto p-3 font-mono text-[11.5px] leading-relaxed text-muted select-text", compact ? "max-h-32" : "max-h-[340px]")}>{code}</pre>
      {note && <div className="border-t border-line px-3 py-2 text-[11px] text-faint">{note}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ troubleshooting */
const FAQ: [string, string][] = [
  ["The device doesn't appear in the browser's picker", "Check that USB debugging is on and the phone is unlocked. Try another cable: many are charge-only. On Windows, see whether a vendor driver has claimed the device (the PowerShell helper above shows this). On Linux, install the udev rule."],
  ["“Device is busy” / “Unable to claim interface”", "Another program holds the ADB interface. Run adb kill-server, close Android Studio, scrcpy, vendor PC suites and other browser tabs that may be connected."],
  ["Stuck on “Authorizing…”", "Look at the phone: accept the “Allow USB debugging?” dialog. If it never appears, revoke USB debugging authorizations in Developer options and re-plug."],
  ["Mirroring shows video but touch doesn't work", "On Xiaomi/POCO/Redmi enable “USB debugging (Security settings)”. On some OPPO/realme builds turn on “Disable permission monitoring”."],
  ["No sound while mirroring", "Audio forwarding needs Android 11+. Some apps block capture (calls, DRM video), and a few OEM builds refuse it entirely."],
  ["Webcam won't start", "Camera streaming needs Android 12+. If an app on the phone is using the camera, close it. Some front cameras only offer 4:3. Try that aspect ratio."],
  ["Fastboot device not found on Windows", "The bootloader interface needs a WinUSB-based driver: install Google's USB driver (script above) or use Zadig on the “Android Bootloader Interface”."],
  ["Wireless ADB won't connect", "Run Orbit Bridge on a computer on the same network, enable wireless ADB from Toolbox while connected by USB, and use the phone's Wi-Fi IP. Android 11+'s pairing-code wireless debugging isn't supported (it needs TLS pairing). Use the tcpip method instead."],
];

function Troubleshooting() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <Card>
      <CardHeader icon={<CircleAlert />} title="Troubleshooting" subtitle="The fixes for nearly every connection problem" />
      <div className="divide-y divide-line px-5 pb-3">
        {FAQ.map(([q, a], i) => (
          <div key={q}>
            <button className="flex w-full items-center gap-3 py-3 text-left text-sm font-medium" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
              <span className="flex-1">{q}</span>
              <ChevronDown className={cx("size-4 text-faint transition-transform", open === i && "rotate-180")} />
            </button>
            <AnimatePresence initial={false}>
              {open === i && (
                <motion.p initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden pb-3 text-sm leading-relaxed text-muted">
                  {a}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        ))}
      </div>
    </Card>
  );
}
