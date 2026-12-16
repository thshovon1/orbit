import { BatteryCharging, BatteryFull, Camera, Copy, Cpu, HardDrive, MemoryStick, Power, ScreenShare, ShieldCheck, ShieldAlert, Thermometer, Timer, Zap, Boxes, SquareTerminal } from "lucide-react";
import { useActive, useApp, withToast } from "@/app/store";
import { AreaChart, Ring, Sparkline } from "@/ui/charts";
import { useSettings } from "@/app/store";
import { toastCopy } from "@/lib/util";
import { Badge, Button, Card, CardHeader, download, formatBytes, formatDuration, Skeleton } from "@/ui/kit";

export default function Overview() {
  const s = useActive();
  const navigate = useApp((x) => x.navigate);
  const pollMs = useSettings((x) => x.pollMs);
  if (!s) return null;
  const { info, vitals, samples, client } = s;
  const bat = vitals?.battery;
  const memUsed = vitals ? vitals.mem.totalKb - vitals.mem.availableKb : 0;
  const cpuNow = samples.at(-1)?.cpu;

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-1 gap-4 px-4 pb-28 md:px-6 md:pb-8 xl:grid-cols-12">
      {/* Hero */}
      <Card className="overflow-hidden xl:col-span-8">
        <div className="relative flex flex-col gap-6 p-6 sm:flex-row sm:items-center">
          <div className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-accent opacity-[.14] blur-3xl" />
          <PhoneGlyph />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="emerald" dot>
                Online
              </Badge>
              <Badge tone="neutral">{client.transport === "demo" ? "Demo device" : client.transport === "tcp" ? "Wi-Fi · ADB" : client.transport === "adb" ? "adb server" : "USB · ADB"}</Badge>
              {info?.rooted && <Badge tone="amber">Rooted</Badge>}
            </div>
            {info ? (
              <>
                <h2 className="mt-3 truncate text-[30px] leading-tight font-semibold tracking-[-0.03em]">{info.marketName}</h2>
                <div className="mt-1 text-sm text-muted">
                  {info.manufacturer} · {info.model} · <span className="font-mono text-[12.5px]">{info.codename}</span>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                  <Spec label="Android" value={`${info.androidVersion}`} sub={`API ${info.sdk}`} />
                  <Spec label="Chipset" value={info.socName} sub={info.abi} />
                  <Spec label="Memory" value={formatBytes(info.totalRamKb * 1024, 0)} sub={`${info.cpuCores} cores`} />
                  <Spec label="Display" value={`${info.screen.width}×${info.screen.height}`} sub={`${info.screen.density} dpi`} />
                </div>
              </>
            ) : (
              <div className="mt-3 space-y-3">
                <Skeleton className="h-8 w-64" />
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-12 w-full" />
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line bg-panel-2 px-6 py-3">
          <Button size="sm" variant="primary" icon={<ScreenShare className="size-3.5" />} onClick={() => navigate("mirror")}>
            Mirror screen
          </Button>
          <Button size="sm" icon={<Boxes className="size-3.5" />} onClick={() => navigate("apps")}>
            Manage apps
          </Button>
          <Button size="sm" icon={<SquareTerminal className="size-3.5" />} onClick={() => navigate("shell")}>
            Open shell
          </Button>
          <Button size="sm" variant="ghost" icon={<Camera className="size-3.5" />} onClick={() => void withToast("Capturing screenshot…", async () => download(await client.screenshot(), `screenshot-${Date.now()}.png`), "Screenshot saved")}>
            Screenshot
          </Button>
          <Button size="sm" variant="ghost" icon={<Power className="size-3.5" />} className="ml-auto" onClick={() => navigate("toolbox")}>
            Power & reboot
          </Button>
        </div>
      </Card>

      {/* Battery */}
      <Card className="xl:col-span-4">
        <CardHeader icon={bat?.status === "charging" ? <BatteryCharging /> : <BatteryFull />} title="Battery" subtitle={bat ? `${bat.health} health · ${bat.technology || "Li-ion"}` : "Reading…"} />
        <div className="flex items-center gap-5 px-5 pb-5">
          <Ring value={(bat?.level ?? 0) / 100} size={112} stroke={10} label="Battery level" color={bat && bat.level < 20 ? "var(--danger)" : undefined}>
            <div>
              <div className="tabular text-[26px] font-semibold tracking-tight">{bat ? Math.round(bat.level) : "–"}%</div>
              <div className="text-[11px] text-muted capitalize">{bat?.status.replace("-", " ") ?? ""}</div>
            </div>
          </Ring>
          <div className="grid flex-1 grid-cols-2 gap-3 text-sm">
            <Mini icon={<Thermometer />} label="Temp" value={bat ? `${bat.temperatureC.toFixed(1)}°C` : "–"} />
            <Mini icon={<Zap />} label="Voltage" value={bat ? `${(bat.voltageMv / 1000).toFixed(2)} V` : "–"} />
            <Mini icon={<BatteryCharging />} label="Current" value={bat?.currentMa != null ? `${Math.round(bat.currentMa)} mA` : "n/a"} />
            <Mini icon={<Zap />} label="Power" value={bat?.currentMa != null ? `${(((bat.currentMa / 1000) * bat.voltageMv) / 1000).toFixed(1)} W` : "n/a"} />
          </div>
        </div>
      </Card>

      {/* Live tiles */}
      <StatTile className="xl:col-span-3" icon={<Cpu />} label="CPU load" value={cpuNow !== undefined ? `${cpuNow.toFixed(0)}%` : "–"} spark={samples.map((x) => x.cpu)} max={100} sub={vitals ? `${Math.max(0, ...vitals.coreFreqsMhz).toFixed(0)} MHz peak core` : ""} />
      <StatTile className="xl:col-span-3" icon={<MemoryStick />} label="Memory" value={vitals ? formatBytes(memUsed * 1024) : "–"} spark={samples.map((x) => x.mem)} max={100} sub={vitals ? `of ${formatBytes(vitals.mem.totalKb * 1024, 0)} · ${((memUsed / vitals.mem.totalKb) * 100).toFixed(0)}%` : ""} />
      <StatTile className="xl:col-span-3" icon={<Thermometer />} label="SoC temp" value={samples.at(-1)?.temp != null ? `${samples.at(-1)!.temp!.toFixed(1)}°C` : "–"} spark={samples.map((x) => x.temp ?? NaN)} sub={vitals?.thermalC != null ? "Hottest CPU zone" : "From battery sensor"} />
      <StatTile className="xl:col-span-3" icon={<Timer />} label="Uptime" value={vitals ? formatDuration(vitals.uptimeSec) : "–"} sub={vitals?.foreground ? `Top: ${vitals.foreground}` : "Since last boot"} />

      {/* CPU chart */}
      <Card className="xl:col-span-8">
        <CardHeader icon={<Cpu />} title="CPU load" subtitle={`Sampled every ${(pollMs / 1000).toFixed(1)} s · ${samples.length} samples`} actions={<Button size="sm" variant="ghost" onClick={() => navigate("performance")}>Details</Button>} />
        <div className="px-5 pb-5">
          <AreaChart data={samples.map((x) => ({ t: x.t, v: x.cpu }))} max={100} unit="%" height={180} label="CPU load" />
        </div>
      </Card>

      {/* Storage + security */}
      <Card className="xl:col-span-4">
        <CardHeader icon={<HardDrive />} title="Storage" subtitle="/data partition" />
        <div className="px-5 pb-4">
          {vitals ? (
            <>
              <div className="flex items-baseline justify-between">
                <span className="tabular text-2xl font-semibold tracking-tight">{formatBytes(vitals.storage.usedKb * 1024)}</span>
                <span className="text-sm text-muted">of {formatBytes(vitals.storage.totalKb * 1024, 0)}</span>
              </div>
              <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-panel-3">
                <div className="h-full rounded-full bg-accent-grad" style={{ width: `${(vitals.storage.usedKb / Math.max(1, vitals.storage.totalKb)) * 100}%` }} />
              </div>
              <div className="mt-2 text-xs text-muted">{formatBytes((vitals.storage.totalKb - vitals.storage.usedKb) * 1024)} free</div>
            </>
          ) : (
            <Skeleton className="h-16" />
          )}
        </div>
        <div className="mx-5 mb-5 space-y-2.5 rounded-xl border border-line bg-panel-2 p-3.5 text-[13px]">
          <Row label="Bootloader" value={info?.bootloaderLocked == null ? "Unknown" : info.bootloaderLocked ? "Locked" : "Unlocked"} icon={info?.bootloaderLocked === false ? <ShieldAlert className="size-3.5 text-warn" /> : <ShieldCheck className="size-3.5 text-ok" />} />
          <Row label="Verified boot" value={info?.verifiedBoot ?? "—"} />
          <Row label="Security patch" value={info?.securityPatch || "—"} />
          <Row label="Active slot" value={info?.slot ? info.slot.replace("_", "").toUpperCase() : "Non-A/B"} />
        </div>
      </Card>

      {/* Build */}
      <Card className="xl:col-span-12">
        <CardHeader icon={<Cpu />} title="Build & identity" subtitle="Click any value to copy" />
        <div className="grid gap-x-8 gap-y-1 px-5 pb-5 md:grid-cols-2">
          {info &&
            (
              [
                ["Serial", info.serial],
                ["Build", info.buildId],
                ["Kernel", info.kernel],
                ["SoC model", info.socModel],
                ["Hardware", info.hardware],
                ["Fingerprint", info.fingerprint],
              ] as const
            ).map(([k, v]) => (
              <button key={k} onClick={() => toastCopy(v, k)} className="group flex items-center gap-4 rounded-lg px-2 py-2 text-left hover:bg-panel-2">
                <span className="w-24 shrink-0 text-xs text-faint">{k}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{v || "—"}</span>
                <Copy className="size-3.5 text-faint opacity-0 group-hover:opacity-100" />
              </button>
            ))}
        </div>
      </Card>
    </div>
  );
}

function PhoneGlyph() {
  return (
    <div className="relative mx-auto h-36 w-[74px] shrink-0 rounded-[18px] border border-line-2 bg-panel-solid p-1 shadow-[0_24px_50px_-24px_rgb(0_0_0/.6)] sm:mx-0">
      <div className="h-full rounded-[14px]" style={{ background: "radial-gradient(120% 80% at 20% 10%, var(--a), transparent 60%), radial-gradient(90% 70% at 90% 90%, var(--a2), transparent 60%), #0b0b16" }} />
      <div className="absolute top-2.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-black/70" />
    </div>
  );
}

function Spec({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-medium tracking-wide text-faint uppercase">{label}</div>
      <div className="truncate text-[15px] font-semibold tracking-tight" title={value}>
        {value}
      </div>
      {sub && <div className="truncate text-xs text-muted">{sub}</div>}
    </div>
  );
}

function Mini({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2 px-3 py-2">
      <div className="flex items-center gap-1.5 text-[11px] text-faint [&_svg]:size-3">
        {icon}
        {label}
      </div>
      <div className="tabular mt-0.5 font-semibold">{value}</div>
    </div>
  );
}

function Row({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted">{label}</span>
      <span className="flex items-center gap-1.5 font-medium capitalize">
        {icon}
        {value}
      </span>
    </div>
  );
}

function StatTile({ icon, label, value, sub, spark, max, className }: { icon: React.ReactNode; label: string; value: string; sub?: string; spark?: number[]; max?: number; className?: string }) {
  return (
    <Card glow className={`p-5 ${className ?? ""}`}>
      <div className="flex items-center gap-2 text-xs font-medium text-muted [&_svg]:size-3.5 [&_svg]:text-accent">
        {icon}
        {label}
      </div>
      <div className="tabular mt-2 text-[28px] leading-none font-semibold tracking-[-0.03em]">{value}</div>
      <div className="mt-1.5 truncate text-xs text-faint">{sub}</div>
      {spark && <Sparkline values={spark.slice(-40)} max={max} className="mt-3 opacity-80" />}
    </Card>
  );
}
