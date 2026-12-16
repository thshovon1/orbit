import { Check, Download, ExternalLink, FolderOpen, Keyboard, Laptop, Lock, Palette, RefreshCw, ShieldCheck, Trash2, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { native, nativeError, nativeInfo, type NativeInfo, type UpdateResult } from "@/native";
import { useSettings, toast, type Accent, type Theme } from "@/app/store";
import { Logo } from "@/shell/Chrome";
import { NAV } from "@/shell/nav";
import { Button, Card, CardHeader, confirmDialog, cx, Kbd, Segmented, Switch } from "@/ui/kit";

const ACCENTS: { id: Accent; from: string; to: string }[] = [
  { id: "violet", from: "#8b7bff", to: "#4f8bff" },
  { id: "blue", from: "#3b82f6", to: "#22d3ee" },
  { id: "teal", from: "#14b8a6", to: "#22c55e" },
  { id: "lime", from: "#84cc16", to: "#14b8a6" },
  { id: "amber", from: "#f59e0b", to: "#f43f5e" },
  { id: "rose", from: "#f43f5e", to: "#a855f7" },
];

export default function Settings() {
  const st = useSettings();
  return (
    <div className="mx-auto grid max-w-[1100px] grid-cols-1 gap-4 px-4 pb-28 md:px-6 md:pb-8 lg:grid-cols-2">
      <Card>
        <CardHeader icon={<Palette />} title="Appearance" subtitle="Applied instantly, remembered on this browser" />
        <div className="space-y-5 px-5 pb-5">
          <Field label="Theme">
            <Segmented value={st.theme} onChange={(v: Theme) => st.set({ theme: v })} options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "system", label: "System" }]} />
          </Field>
          <Field label="Accent">
            <div className="flex gap-2.5">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  onClick={() => st.set({ accent: a.id })}
                  aria-label={a.id}
                  title={a.id}
                  className={cx("grid size-9 place-items-center rounded-full transition-transform hover:scale-110", st.accent === a.id && "ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--panel-solid)]")}
                  style={{ background: `linear-gradient(135deg, ${a.from}, ${a.to})` }}
                >
                  {st.accent === a.id && <Check className="size-4 text-white" strokeWidth={3} />}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Reduce motion" hint="Turns off page transitions and ambient animation">
            <Switch checked={st.reduceMotion} onChange={(v) => st.set({ reduceMotion: v })} label="Reduce motion" />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader icon={<Zap />} title="Performance" subtitle="Orbit pauses all polling when this tab is hidden" />
        <div className="space-y-5 px-5 pb-5">
          <Field label="Telemetry interval" hint="How often vitals are sampled from the active device">
            <Segmented value={String(st.pollMs)} onChange={(v) => st.set({ pollMs: Number(v) })} options={[{ value: "1000", label: "1 s" }, { value: "2000", label: "2 s" }, { value: "5000", label: "5 s" }]} />
          </Field>
          <Field label="Default mirror quality">
            <Segmented size="sm" value={st.mirrorQuality} onChange={(v) => st.set({ mirrorQuality: v })} options={[{ value: "fast", label: "Fast" }, { value: "balanced", label: "Balanced" }, { value: "crisp", label: "Crisp" }, { value: "native", label: "Native" }]} />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader icon={<ShieldCheck />} title="Safety & data" />
        <div className="space-y-5 px-5 pb-5">
          <Field label="Confirm destructive actions" hint="Removing apps, clearing data, deleting files">
            <Switch checked={st.confirmDestructive} onChange={(v) => st.set({ confirmDestructive: v })} label="Confirm destructive actions" />
          </Field>
          <Field label="Local data" hint="Settings and per-device change history">
            <Button
              size="sm"
              variant="danger"
              icon={<Trash2 className="size-3.5" />}
              onClick={async () => {
                if (!(await confirmDialog({ title: "Clear Orbit's local data?", body: "Settings and app-change history for every device are removed from this browser. Your ADB key is kept, so phones stay authorized.", confirm: "Clear", danger: true }))) return;
                Object.keys(localStorage).filter((k) => k.startsWith("orbit.")).forEach((k) => localStorage.removeItem(k));
                toast({ tone: "success", title: "Local data cleared" });
                setTimeout(() => location.reload(), 600);
              }}
            >
              Clear
            </Button>
          </Field>
          <div className="flex gap-2.5 rounded-xl border border-line bg-panel-2 p-3.5 text-[12.5px] leading-relaxed text-muted">
            <Lock className="mt-0.5 size-4 shrink-0 text-accent" />
            Orbit is a static web app. There is no server, account, analytics or telemetry. Device data travels over the USB cable to this tab and nowhere else.
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader icon={<Keyboard />} title="Keyboard shortcuts" />
        <div className="grid grid-cols-1 gap-x-6 gap-y-2 px-5 pb-5 text-sm sm:grid-cols-2">
          <Shortcut k="⌘ K" label="Command palette" />
          {NAV.map((n) => (
            <Shortcut key={n.route} k={n.key} label={n.label} />
          ))}
          <Shortcut k="Esc" label="Back (in Mirror)" />
          <Shortcut k="Right-click" label="Back (in Mirror)" />
        </div>
      </Card>

      <Card className="lg:col-span-2">
        <div className="flex flex-col items-start gap-5 p-6 sm:flex-row sm:items-center">
          <Logo size={52} />
          <div className="flex-1">
            <div className="text-lg font-semibold tracking-tight">Orbit · Android Device Studio</div>
            <div className="text-sm text-muted">v0.1.0 · Built on Tango ADB (MIT) and scrcpy 3.3.3 server (Apache-2.0). Fonts: Geist (OFL).</div>
          </div>
          <Button variant="outline" icon={<ExternalLink className="size-4" />} onClick={() => open("https://github.com/yume-chan/ya-webadb", "_blank")}>
            Tango ADB
          </Button>
        </div>
      </Card>
      {native && <DesktopCard />}
    </div>
  );
}

function DesktopCard() {
  const [info, setInfo] = useState<NativeInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateResult | null>(null);
  const autoUpdateCheck = useSettings((s) => s.autoUpdateCheck);
  const set = useSettings((s) => s.set);
  useEffect(() => void nativeInfo().then(setInfo), []);
  const checkNow = async () => {
    setChecking(true);
    try {
      setResult(await native!.update.check());
    } catch (e) {
      setResult({ status: "unavailable", current: info?.version ?? "", message: `Couldn't check: ${nativeError(e)}` });
    } finally {
      setChecking(false);
    }
  };
  const os = { win32: "Windows", darwin: "macOS", linux: "Linux" }[info?.platform ?? ""] ?? info?.platform;
  return (
    <Card>
      <CardHeader icon={<Laptop />} title="Desktop app" subtitle={info ? `Orbit ${info.version} for ${os} (${info.arch})` : "…"} />
      <div className="flex flex-col gap-3 px-5 pb-5 text-sm">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-panel-2 px-3 py-2">
            <div className="text-faint">Engine</div>
            <div className="font-medium">Chromium {info?.chrome.split(".")[0]} · Electron {info?.electron.split(".")[0]}</div>
          </div>
          <div className="rounded-xl bg-panel-2 px-3 py-2">
            <div className="text-faint">Local relay</div>
            <div className="font-medium">{info?.bridgeUrl ? `127.0.0.1:${new URL(info.bridgeUrl).port}` : "not running"}</div>
          </div>
        </div>
        <Field label="Check for updates automatically" hint="Once a day, Orbit asks GitHub for a newer release">
          <Switch checked={autoUpdateCheck} onChange={(v) => set({ autoUpdateCheck: v })} label="Check for updates automatically" />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" loading={checking} icon={<RefreshCw className="size-3.5" />} onClick={() => void checkNow()}>
            Check now
          </Button>
          {result?.status === "available" && (
            <Button size="sm" variant="primary" icon={<Download className="size-3.5" />} onClick={() => void native!.openExternal(result.installerUrl ?? result.url)}>
              Download {result.version}
            </Button>
          )}
          {result && (
            <span role="status" className={cx("text-xs", result.status === "unavailable" ? "text-warn" : result.status === "available" ? "text-accent" : "text-ok")}>
              {result.message}
            </span>
          )}
        </div>
        <p className="text-xs text-muted">Shortcuts: F11 full screen, Ctrl + / Ctrl − zoom, Ctrl 0 reset zoom.</p>
        <div>
          <Button variant="outline" icon={<FolderOpen className="size-4" />} onClick={() => void native!.showFolder("userData")}>
            Open Orbit's data folder
          </Button>
        </div>
      </div>
    </Card>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="text-sm font-medium">{label}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function Shortcut({ k, label }: { k: string; label: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-panel-2">
      <span className="text-muted">{label}</span>
      <Kbd>{k}</Kbd>
    </div>
  );
}
