import { WirelessConnect } from "@/shell/Wireless";
import { BatteryMedium, Cable, Globe, Monitor, Moon, Power, Send, Sparkles, Wifi, Wrench, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { toast, useActive, useApp, withToast } from "@/app/store";
import { sections, shellQuote } from "@/device/parse";
import type { RebootMode } from "@/device/types";
import { Badge, Button, Card, CardHeader, confirmDialog, Input, Segmented, Switch } from "@/ui/kit";
import { BroadcastPanel } from "@/pages/fleet/BroadcastPanel";

interface State {
  anim: string;
  showTouches: boolean;
  pointer: boolean;
  stayAwake: boolean;
  night: boolean;
  fontScale: number;
  timeout: number;
  size: string;
  density: string;
}

const REBOOTS: { mode: RebootMode; label: string; desc: string; danger?: boolean }[] = [
  { mode: "system", label: "Restart", desc: "Normal reboot" },
  { mode: "recovery", label: "Recovery", desc: "Stock or custom recovery" },
  { mode: "bootloader", label: "Bootloader", desc: "Fastboot / bootloader mode" },
  { mode: "fastboot", label: "Fastbootd", desc: "Userspace fastboot (dynamic partitions)" },
  { mode: "sideload", label: "Sideload", desc: "Recovery in ADB sideload mode" },
  { mode: "download", label: "Download", desc: "Samsung Odin mode", danger: true },
  { mode: "edl", label: "EDL", desc: "Qualcomm emergency download (9008)", danger: true },
  { mode: "poweroff", label: "Power off", desc: "Shut the device down", danger: true },
];

export default function Toolbox() {
  const s = useActive();
  const client = s?.client;
  const sessionIds = useApp(useShallow((x) => Object.keys(x.sessions)));
  const [st, setSt] = useState<State | null>(null);
  const [url, setUrl] = useState("https://");
  const [text, setText] = useState("");
  const [level, setLevel] = useState(50);
  const [wifiIp, setWifiIp] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!client) return;
    const out = await client.shell(
      [
        "echo @@anim; settings get global window_animation_scale",
        "echo @@touch; settings get system show_touches",
        "echo @@ptr; settings get system pointer_location",
        "echo @@awake; settings get global stay_on_while_plugged_in",
        "echo @@night; cmd uimode night 2>/dev/null",
        "echo @@font; settings get system font_scale",
        "echo @@timeout; settings get system screen_off_timeout",
        "echo @@wm; wm size; wm density",
      ].join("; "),
    );
    const x = sections(out);
    const val = (k: string) => (x[k] ?? "").trim();
    setSt({
      anim: animValue(Number(val("anim"))),
      showTouches: val("touch") === "1",
      pointer: val("ptr") === "1",
      stayAwake: Number(val("awake")) > 0,
      night: /yes/i.test(val("night")),
      fontScale: Number(val("font")) || 1,
      timeout: Number(val("timeout")) || 30000,
      size: /Override size:\s*(\S+)/.exec(val("wm"))?.[1] ?? /Physical size:\s*(\S+)/.exec(val("wm"))?.[1] ?? "",
      density: /Override density:\s*(\d+)/.exec(val("wm"))?.[1] ?? /Physical density:\s*(\d+)/.exec(val("wm"))?.[1] ?? "",
    });
  }, [client]);
  useEffect(() => void read().catch(() => {}), [read]);

  const run = async (label: string, cmd: string, patch?: Partial<State>) => {
    if (!client) return;
    if (patch) setSt((cur) => (cur ? { ...cur, ...patch } : cur));
    const r = await withToast(label + "…", () => client.shell(cmd));
    return r;
  };

  const reboot = async (r: (typeof REBOOTS)[number]) => {
    if (!client) return;
    const ok = await confirmDialog({
      title: r.mode === "poweroff" ? "Power off the device?" : `Reboot to ${r.label}?`,
      body: (
        <>
          {r.desc}. The device will disconnect from Orbit.
          {r.mode === "edl" && <span className="mt-2 block text-warn">EDL is for flashing tools; you'll need to hold power to exit it.</span>}
        </>
      ),
      confirm: r.mode === "poweroff" ? "Power off" : "Reboot",
      danger: true,
    });
    if (ok) await withToast(`${r.label}…`, () => client.reboot(r.mode), `Sent ${r.label.toLowerCase()} command`);
  };

  const enableWireless = async () => {
    if (!client) return;
    const out = await client.shell("ip -4 addr show wlan0 2>/dev/null | grep -m1 inet");
    const ip = /inet\s+([\d.]+)/.exec(out)?.[1] ?? null;
    if (!(await confirmDialog({ title: "Enable ADB over Wi-Fi?", body: "adbd will restart listening on TCP port 5555 and this USB session will drop. Reconnect with Orbit Bridge (or desktop adb connect).", confirm: "Enable" }))) return;
    await client.shell("setprop service.adb.tcp.port 5555; stop adbd; start adbd").catch(() => {});
    setWifiIp(ip ?? "unknown");
    toast({ tone: "success", title: "Wireless ADB enabled", body: ip ? `Phone is at ${ip}:5555. Unplug and connect over Wi-Fi.` : "Find the IP in Wi-Fi settings" });
  };

  if (!s) return null;

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-1 gap-4 px-4 pb-28 md:px-6 md:pb-8 lg:grid-cols-2 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader icon={<Power />} title="Power & boot modes" subtitle="Every mode asks before it runs" />
        <div className="grid grid-cols-2 gap-2 px-5 pb-5 sm:grid-cols-4">
          {REBOOTS.map((r) => (
            <button key={r.mode} onClick={() => reboot(r)} className="panel-hover ring-glow relative rounded-2xl border border-line bg-panel-2 p-3.5 text-left">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">{r.label}</span>
                {r.danger && <Badge tone="amber">Advanced</Badge>}
              </div>
              <div className="mt-1 text-xs text-muted">{r.desc}</div>
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader icon={<Sparkles />} title="Animations" subtitle="Window, transition and animator scale" />
        <div className="px-5 pb-5">
          <Segmented
            value={st?.anim ?? "1.0"}
            onChange={(v) => run("Setting animation scale", `settings put global window_animation_scale ${v}; settings put global transition_animation_scale ${v}; settings put global animator_duration_scale ${v}`, { anim: v })}
            options={[
              { value: "0.0", label: "Off" },
              { value: "0.5", label: "0.5×" },
              { value: "1.0", label: "1×" },
            ]}
          />
          <p className="mt-3 text-xs text-muted">0.5× makes most phones feel noticeably snappier. Off is useful for UI tests.</p>
        </div>
      </Card>

      <Card>
        <CardHeader icon={<Monitor />} title="Display" subtitle={st ? `${st.size} · ${st.density} dpi` : "Reading…"} />
        <div className="space-y-4 px-5 pb-5">
          <Row icon={<Moon />} label="Dark theme">
            <Switch checked={!!st?.night} onChange={(v) => run(v ? "Enabling dark theme" : "Disabling dark theme", `cmd uimode night ${v ? "yes" : "no"}`, { night: v })} label="Dark theme" />
          </Row>
          <div>
            <div className="mb-1.5 flex justify-between text-sm">
              <span className="text-muted">Font scale</span>
              <span className="tabular font-medium">{st?.fontScale.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={0.85}
              max={1.3}
              step={0.05}
              value={st?.fontScale ?? 1}
              onChange={(e) => setSt((c) => (c ? { ...c, fontScale: Number(e.target.value) } : c))}
              onPointerUp={(e) => run("Setting font scale", `settings put system font_scale ${(e.target as HTMLInputElement).value}`)}
              className="w-full accent-[var(--a)]"
            />
          </div>
          <div>
            <div className="mb-1.5 text-sm text-muted">Screen density</div>
            <div className="flex flex-wrap gap-1.5">
              {["360", "400", "440", "480"].map((d) => (
                <Button key={d} size="sm" variant={st?.density === d ? "primary" : "secondary"} onClick={() => run(`Setting density ${d}`, `wm density ${d}`, { density: d })}>
                  {d}
                </Button>
              ))}
              <Button size="sm" variant="ghost" onClick={() => run("Resetting display", "wm density reset; wm size reset").then(read)}>
                Reset
              </Button>
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-sm text-muted">Screen timeout</div>
            <Segmented
              size="sm"
              value={String(st?.timeout ?? 30000)}
              onChange={(v) => run("Setting screen timeout", `settings put system screen_off_timeout ${v}`, { timeout: Number(v) })}
              options={[
                { value: "15000", label: "15s" },
                { value: "30000", label: "30s" },
                { value: "60000", label: "1m" },
                { value: "300000", label: "5m" },
                { value: "1800000", label: "30m" },
              ]}
            />
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader icon={<Wrench />} title="Developer" subtitle="Common debug toggles" />
        <div className="space-y-4 px-5 pb-5">
          <Row label="Show taps">
            <Switch checked={!!st?.showTouches} onChange={(v) => run("Toggling show taps", `settings put system show_touches ${v ? 1 : 0}`, { showTouches: v })} label="Show taps" />
          </Row>
          <Row label="Pointer location overlay">
            <Switch checked={!!st?.pointer} onChange={(v) => run("Toggling pointer location", `settings put system pointer_location ${v ? 1 : 0}`, { pointer: v })} label="Pointer location" />
          </Row>
          <Row label="Stay awake while charging">
            <Switch checked={!!st?.stayAwake} onChange={(v) => run("Toggling stay awake", `settings put global stay_on_while_plugged_in ${v ? 7 : 0}`, { stayAwake: v })} label="Stay awake" />
          </Row>
          <Row label="Layout bounds">
            <div className="flex gap-1.5">
              <Button size="sm" onClick={() => run("Showing layout bounds", "setprop debug.layout true; service call activity 1599295570 >/dev/null")}>
                On
              </Button>
              <Button size="sm" variant="ghost" onClick={() => run("Hiding layout bounds", "setprop debug.layout false; service call activity 1599295570 >/dev/null")}>
                Off
              </Button>
            </div>
          </Row>
        </div>
      </Card>

      <Card>
        <CardHeader icon={<BatteryMedium />} title="Battery simulator" subtitle="Fake level and charger state for testing" />
        <div className="space-y-4 px-5 pb-5">
          <div>
            <div className="mb-1.5 flex justify-between text-sm">
              <span className="text-muted">Reported level</span>
              <span className="tabular font-medium">{level}%</span>
            </div>
            <input type="range" min={1} max={100} value={level} onChange={(e) => setLevel(Number(e.target.value))} className="w-full accent-[var(--a)]" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" icon={<Zap className="size-3.5" />} onClick={() => run(`Simulating ${level}%`, `dumpsys battery set level ${level}`)}>
              Apply level
            </Button>
            <Button size="sm" icon={<Cable className="size-3.5" />} onClick={() => run("Simulating unplugged", "dumpsys battery unplug")}>
              Unplug
            </Button>
            <Button size="sm" variant="ghost" onClick={() => run("Restoring real battery", "dumpsys battery reset")}>
              Reset
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader icon={<Send />} title="Send to device" subtitle="Open a link or type text remotely" />
        <div className="space-y-3 px-5 pb-5">
          <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), void run("Opening link", `am start -a android.intent.action.VIEW -d ${shellQuote(url)}`))}>
            <Input icon={<Globe />} value={url} onChange={(e) => setUrl(e.target.value)} className="flex-1" placeholder="https://…" />
            <Button type="submit" variant="primary">
              Open
            </Button>
          </form>
          <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), text && void run("Typing on device", `input text ${shellQuote(text.replace(/ /g, "%s"))}`).then(() => setText("")))}>
            <Input value={text} onChange={(e) => setText(e.target.value)} className="flex-1" placeholder="Text to type into the focused field" />
            <Button type="submit">Type</Button>
          </form>
        </div>
      </Card>

      <Card id="wireless" className="lg:col-span-2">
        <CardHeader icon={<Wifi />} title="Wireless ADB" subtitle="Cut the cable: switch this phone to Wi-Fi, then reconnect through Orbit Bridge" />
        <div className="grid gap-5 px-5 pb-5 text-sm md:grid-cols-[1fr_1.3fr]">
          <div className="space-y-3">
            <div className="font-medium">1 · Turn on wireless ADB</div>
            <p className="text-muted">adbd restarts listening on TCP port 5555. The USB session drops; unplug and reconnect over Wi-Fi.</p>
            {wifiIp ? (
              <div className="rounded-xl border border-line bg-panel-2 px-3 py-2.5">
                <div className="text-xs text-faint">Phone address</div>
                <div className="font-mono text-[14px]">{wifiIp}:5555</div>
              </div>
            ) : (
              <Button onClick={enableWireless} icon={<Wifi className="size-4" />} disabled={s.client.transport === "tcp"}>
                {s.client.transport === "tcp" ? "Already on Wi-Fi" : "Enable on port 5555"}
              </Button>
            )}
          </div>
          <div>
            <div className="mb-2 font-medium">2 · Connect over Wi-Fi</div>
            <WirelessConnect defaultHost={wifiIp && wifiIp !== "unknown" ? `${wifiIp}:5555` : undefined} />
          </div>
        </div>
      </Card>

      <div id="broadcast" className="lg:col-span-2 xl:col-span-3">
        <BroadcastPanel clientIds={sessionIds} />
      </div>
    </div>
  );
}

function animValue(n: number) {
  // "null" (never set) parses to NaN and means the 1× default
  return n === 0 ? "0.0" : n === 0.5 ? "0.5" : "1.0";
}

function Row({ icon, label, children }: { icon?: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="flex items-center gap-2 text-muted [&_svg]:size-4">
        {icon}
        {label}
      </span>
      {children}
    </div>
  );
}
