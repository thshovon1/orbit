import { CheckCircle2, CircleAlert, Cpu, Download, FolderOpen, HardDriveDownload, Play, PlugZap, RefreshCw, Server, Smartphone, Square, Trash2, Wrench, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { connectAdbServer } from "@/app/connect";
import { toast, useApp } from "@/app/store";
import { LINKS, VENDORS, vendorByVid } from "@/device/vendors";
import { native, nativeBridgeUrl, nativeError, type AdbToolsStatus, type NativeProgress, type WinUsbDevice } from "@/native";
import { Badge, Button, Card, CardHeader, confirmDialog, cx, formatBytes, ProgressBar } from "@/ui/kit";

/* Desktop app only (Electron): Google's adb server and Windows driver tools. */

function useNativeProgress(task: NativeProgress["task"]) {
  const [p, setP] = useState<NativeProgress | null>(null);
  useEffect(() => native?.onProgress((x) => x.task === task && setP(x.finished ? null : x)), [task]);
  return [p, setP] as const;
}

/* ------------------------------------------------------------ ADB engine */
interface SrvDev {
  serial: string;
  state: string;
  model?: string;
  wireless: boolean;
}

export function AdbEngineCard() {
  const [st, setSt] = useState<AdbToolsStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [devices, setDevices] = useState<SrvDev[] | null>(null);
  const [prog] = useNativeProgress("adb-download");
  const sessions = useApp((s) => s.sessions);

  const refresh = useCallback(async () => {
    if (!native) return;
    const s = await native.adb.status();
    setSt(s);
    if (s.running) {
      const bridge = await nativeBridgeUrl();
      if (!bridge) return;
      const srv = await import("@/device/adb-server");
      setDevices(await srv.listServerDevices(bridge).catch(() => null));
    } else setDevices(null);
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 2500);
    return () => clearInterval(t);
  }, [refresh]);

  const act = async (label: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(label);
    try {
      await fn();
      if (ok) toast({ tone: "success", title: ok });
    } catch (e) {
      toast({ tone: "error", title: `${label} failed`, body: nativeError(e) });
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const download = () =>
    act(
      "Download",
      async () => {
        const ok = await confirmDialog({
          title: "Download Google platform-tools?",
          body: "Orbit downloads adb from dl.google.com, checks it against the checksum Google publishes, and keeps it in Orbit's own folder. By downloading you accept the Android SDK license (developer.android.com/studio/terms).",
          confirm: "Download",
        });
        if (!ok) return;
        const s = await native!.adb.download();
        toast({ tone: "success", title: `adb ${s.version ?? ""} installed` });
      },
    );

  const connected = (serial: string) => Object.values(sessions).some((s) => s.client.serial === serial && s.client.transport === "adb");

  return (
    <Card>
      <CardHeader
        icon={<Server />}
        title="ADB engine"
        subtitle="Google's adb server: works through vendor drivers and does Android 11+ pairing codes"
        actions={st && (st.running ? <Badge tone="emerald" dot>Server running</Badge> : st.path ? <Badge tone="neutral">Stopped</Badge> : <Badge tone="amber">Not installed</Badge>)}
      />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <div className="grid gap-2 sm:grid-cols-3">
          <Stat label="adb" value={st?.version ? `v${st.version}` : st?.path ? "found" : "—"} />
          <Stat label="Source" value={st?.source ? SOURCE[st.source] : "—"} />
          <Stat label="Phones" value={devices ? String(devices.length) : "—"} />
        </div>
        {prog && (
          <div>
            <div className="mb-1.5 flex justify-between text-xs text-muted">
              <span>{prog.label}</span>
              <span className="font-mono">{prog.total ? `${formatBytes(prog.done)} / ${formatBytes(prog.total)}` : formatBytes(prog.done)}</span>
            </div>
            <ProgressBar value={prog.total ? prog.done / prog.total : 0} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {(!st?.path || st.source === "orbit") && (
            <Button variant={st?.path ? "secondary" : "primary"} icon={<HardDriveDownload className="size-4" />} loading={busy === "Download"} onClick={download}>
              {st?.path ? "Update platform-tools" : "Download platform-tools"}
            </Button>
          )}
          {st?.path && !st.running && (
            <Button variant="primary" icon={<Play className="size-4" />} loading={busy === "Start"} onClick={() => act("Start", () => native!.adb.start(), "adb server started")}>
              Start server
            </Button>
          )}
          {st?.running && (
            <Button icon={<Square className="size-4" />} loading={busy === "Stop"} onClick={() => act("Stop", () => native!.adb.kill(), "adb server stopped: USB is free for Orbit's built-in engine")}>
              Stop server
            </Button>
          )}
          {st?.path && (
            <Button variant="ghost" icon={<FolderOpen className="size-4" />} onClick={() => void native!.showFolder("adb")}>
              Show adb
            </Button>
          )}
          {st?.source === "orbit" && !st.running && (
            <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => act("Remove", () => native!.adb.remove(), "platform-tools removed")}>
              Remove
            </Button>
          )}
        </div>

        {st?.running && (
          <div className="rounded-2xl border border-line">
            {devices?.length === 0 && <div className="px-4 py-5 text-center text-sm text-muted">No phones yet. Plug one in with USB debugging on, or pair over Wi-Fi in Toolbox.</div>}
            {devices?.map((d, i) => (
              <div key={d.serial} className={cx("flex items-center gap-3 px-4 py-2.5", i > 0 && "border-t border-line")}>
                <Smartphone className="size-4 shrink-0 text-faint" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{d.model ?? d.serial}</div>
                  <div className="truncate font-mono text-[11px] text-faint">
                    {d.serial} · {d.wireless ? "Wi-Fi" : "USB"}
                  </div>
                </div>
                {d.state === "device" ? (
                  connected(d.serial) ? (
                    <Badge tone="accent">Connected</Badge>
                  ) : (
                    <Button size="sm" variant="primary" icon={<PlugZap className="size-3.5" />} onClick={() => void connectAdbServer(d.serial)}>
                      Connect
                    </Button>
                  )
                ) : (
                  <Badge tone="amber">{d.state === "unauthorized" ? "Tap Allow on the phone" : "Offline"}</Badge>
                )}
              </div>
            ))}
          </div>
        )}
        <p className="text-xs leading-relaxed text-faint">
          Only one program can own a phone's USB debugging link. While the adb server runs it owns them, and Orbit connects through it. Stop the server to let Orbit use USB directly (slightly faster; no install needed).
        </p>
      </div>
    </Card>
  );
}

const SOURCE = { orbit: "Downloaded by Orbit", sdk: "Android SDK", path: "System PATH" } as const;

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-panel-2 px-3 py-2">
      <div className="text-[11px] text-faint">{label}</div>
      <div className="truncate text-sm font-medium">{value}</div>
    </div>
  );
}

/* ------------------------------------------------------ Windows drivers */
const VIDS = [...new Set(VENDORS.flatMap((v) => v.vids))];

function verdict(d: WinUsbDevice): { tone: "ok" | "warn" | "bad" | "info"; text: string } {
  const svc = d.service.toLowerCase();
  if (d.problem === 28 || (!svc && d.problem)) return { tone: "bad", text: "No driver installed. Install the Google USB driver below, or the phone maker's driver." };
  if (d.problem) return { tone: "bad", text: `Windows reports a problem (code ${d.problem}). Try another cable or port, then reinstall the driver.` };
  if (svc === "winusb") return { tone: "ok", text: "WinUSB: works with Orbit's built-in engine, adb and fastboot." };
  if (/ssud|ssadb/.test(svc)) return { tone: "warn", text: "Samsung driver: use the ADB engine above (adb works with it), or switch this interface to WinUSB with Zadig." };
  if (/usbccgp/.test(svc)) return { tone: "info", text: "Composite parent device: the interfaces below are what matter." };
  if (/wudfrd|wpdusb|umpass|mtp/.test(svc)) return { tone: "info", text: "File transfer (MTP) interface: not used for debugging." };
  if (/qcusbser|qcser|mtk|usbser/.test(svc)) return { tone: "info", text: "Serial/diagnostic interface (modem, EDL or BROM tooling)." };
  if (svc) return { tone: "warn", text: `Vendor driver (${d.service}). adb usually works; if Orbit's USB engine can't open it, use the ADB engine.` };
  return { tone: "info", text: "No driver service reported." };
}

export function WindowsDriversCard() {
  const [rows, setRows] = useState<WinUsbDevice[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [lastLog, setLastLog] = useState<string>("");
  const [prog] = useNativeProgress("google-driver");

  const refresh = useCallback(async () => {
    if (!native) return;
    setLoading(true);
    try {
      setRows((await native.drivers.list(VIDS)).devices);
    } catch (e) {
      toast({ tone: "error", title: "Couldn't list USB devices", body: nativeError(e) });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const install = async () => {
    const ok = await confirmDialog({
      title: "Install the Google USB driver?",
      body: "Orbit downloads Google's USB driver (r13) from dl.google.com, checks its SHA-256, and installs it with Windows' pnputil. Windows will ask for administrator permission. It's a WinUSB driver, so it also works with Orbit's built-in engine.",
      confirm: "Install driver",
    });
    if (!ok) return;
    setInstalling(true);
    try {
      const r = await native!.drivers.installGoogle();
      setLastLog(r.log);
      toast({ tone: r.ok ? "success" : "error", title: r.ok ? "Driver installed" : "Driver not installed", body: r.message });
    } catch (e) {
      toast({ tone: "error", title: "Driver install failed", body: nativeError(e) });
    } finally {
      setInstalling(false);
      void refresh();
    }
  };

  const icons = { ok: CheckCircle2, warn: CircleAlert, bad: XCircle, info: Cpu };
  const colors = { ok: "text-ok", warn: "text-warn", bad: "text-bad", info: "text-info" };

  return (
    <Card>
      <CardHeader
        icon={<Wrench />}
        title="Windows USB drivers"
        subtitle="What Windows has bound to each Android interface, and one-click fixes"
        actions={
          <Button size="sm" variant="ghost" icon={<RefreshCw className={cx("size-3.5", loading && "animate-spin")} />} onClick={() => void refresh()}>
            Refresh
          </Button>
        }
      />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <div className="rounded-2xl border border-line">
          {rows === null && <div className="px-4 py-5 text-center text-sm text-muted">Asking Windows…</div>}
          {rows?.length === 0 && <div className="px-4 py-5 text-center text-sm text-muted">No Android devices are plugged in. Connect a phone and press Refresh.</div>}
          {rows?.map((d, i) => {
            const v = verdict(d);
            const Icon = icons[v.tone];
            return (
              <div key={d.id} className={cx("flex items-start gap-3 px-4 py-3", i > 0 && "border-t border-line")}>
                <Icon className={cx("mt-0.5 size-4 shrink-0", colors[v.tone])} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                    {d.name}
                    {d.iface && <span className="text-[11px] font-normal text-faint">interface {d.iface}</span>}
                  </div>
                  <div className="text-xs text-muted">{v.text}</div>
                  <div className="mt-0.5 truncate font-mono text-[10.5px] text-faint">
                    {[vendorByVid(d.vid)?.name, d.vid && `${d.vid}:${d.pid}`, d.service && `driver ${d.service}`, d.cls].filter(Boolean).join(" · ")}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {prog && (
          <div>
            <div className="mb-1.5 flex justify-between text-xs text-muted">
              <span>{prog.label}</span>
              {prog.total > 1 && <span className="font-mono">{`${formatBytes(prog.done)} / ${formatBytes(prog.total)}`}</span>}
            </div>
            <ProgressBar value={prog.total ? prog.done / prog.total : 0} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<Download className="size-4" />} loading={installing} onClick={install}>
            Install Google USB driver
          </Button>
          <Button icon={<Wrench className="size-4" />} onClick={() => void native!.drivers.openDeviceManager().catch((e) => toast({ tone: "error", title: "Couldn't open Device Manager", body: nativeError(e) }))}>
            Open Device Manager
          </Button>
          <Button variant="ghost" onClick={() => void native!.openExternal(LINKS.oemDrivers)}>
            OEM drivers ↗
          </Button>
          <Button variant="ghost" onClick={() => void native!.openExternal(LINKS.zadig)}>
            Zadig ↗
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-faint">
          Google's driver matches Google (18d1) devices and most phones running stock-style Android in fastboot and ADB modes. Most phones since Android 8 also get WinUSB automatically. Samsung, Xiaomi and some others ship their own driver: adb (the ADB engine above) works with those.
        </p>
        {lastLog && (
          <details className="rounded-xl bg-panel-2 px-3 py-2 text-xs">
            <summary className="cursor-pointer text-muted">pnputil output</summary>
            <pre className="mt-2 max-h-48 overflow-auto font-mono text-[11px] whitespace-pre-wrap text-faint">{lastLog}</pre>
          </details>
        )}
      </div>
    </Card>
  );
}
