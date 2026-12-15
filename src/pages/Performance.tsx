import { Activity, BatteryCharging, Cpu, MemoryStick, Square, Thermometer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useActive, withToast } from "@/app/store";
import type { ProcessInfo } from "@/device/types";
import { AreaChart, BarList } from "@/ui/charts";
import { Button, Card, CardHeader, cx, formatBytes, SearchInput, Segmented, Skeleton } from "@/ui/kit";

export default function Performance() {
  const s = useActive();
  const [procs, setProcs] = useState<ProcessInfo[] | null>(null);
  const [sort, setSort] = useState<"cpu" | "mem">("cpu");
  const [q, setQ] = useState("");
  const client = s?.client;

  useEffect(() => {
    if (!client) return;
    let stop = false;
    let t = 0;
    const loop = async () => {
      if (!document.hidden) {
        try {
          const p = await client.processes();
          if (!stop) setProcs(p);
        } catch {
          /* ignore */
        }
      }
      if (!stop) t = window.setTimeout(loop, 3000);
    };
    void loop();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [client]);

  const samples = s?.samples ?? [];
  const v = s?.vitals;
  const list = useMemo(
    () =>
      (procs ?? [])
        .filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || String(p.pid) === q)
        .sort((a, b) => (sort === "cpu" ? b.cpu - a.cpu : b.rssKb - a.rssKb))
        .slice(0, 60),
    [procs, q, sort],
  );

  if (!s) return null;
  const last = samples.at(-1);
  const hasCurrent = samples.some((x) => x.current != null);

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-1 gap-4 px-4 pb-28 md:px-6 md:pb-8 lg:grid-cols-2">
      <ChartCard icon={<Cpu />} title="CPU load" now={last ? `${last.cpu.toFixed(0)}%` : "–"} sub="All cores, from /proc/stat">
        <AreaChart data={samples.map((x) => ({ t: x.t, v: x.cpu }))} max={100} unit="%" label="CPU load" />
      </ChartCard>
      <ChartCard icon={<MemoryStick />} title="Memory in use" now={last ? `${last.mem.toFixed(0)}%` : "–"} sub={v ? `${formatBytes((v.mem.totalKb - v.mem.availableKb) * 1024)} of ${formatBytes(v.mem.totalKb * 1024, 0)}` : ""}>
        <AreaChart data={samples.map((x) => ({ t: x.t, v: x.mem }))} max={100} unit="%" label="Memory in use" color="var(--a2)" />
      </ChartCard>
      <ChartCard icon={<Thermometer />} title="Temperature" now={last?.temp != null ? `${last.temp.toFixed(1)}°C` : "–"} sub={v?.thermalC != null ? "Hottest CPU thermal zone" : "Battery sensor"}>
        <AreaChart data={samples.map((x) => ({ t: x.t, v: x.temp }))} min={20} max={Math.max(60, ...samples.map((x) => (x.temp ?? 0) + 5))} unit="°C" label="Temperature" color="#f59e0b" />
      </ChartCard>
      <ChartCard
        icon={<BatteryCharging />}
        title="Battery current"
        now={last?.current != null ? `${Math.round(last.current)} mA` : "n/a"}
        sub={hasCurrent ? "Positive = charging, negative = draining" : "This kernel doesn't expose current_now"}
      >
        <AreaChart data={samples.map((x) => ({ t: x.t, v: x.current != null ? Math.abs(x.current) : null }))} unit=" mA" format={(n) => `${Math.round(n)} mA`} label="Battery current (absolute)" color="#22c55e" />
      </ChartCard>

      <Card>
        <CardHeader icon={<Activity />} title="Core clocks" subtitle={v ? `${v.coreFreqsMhz.length} cores · current frequency` : "Reading…"} />
        <div className="px-5 pb-5">
          {v?.coreFreqsMhz.length ? (
            <BarList items={v.coreFreqsMhz.map((f, i) => ({ label: `cpu${i}`, value: f }))} max={Math.max(3000, ...v.coreFreqsMhz)} format={(n) => `${n.toFixed(0)} MHz`} />
          ) : v ? (
            <div className="py-6 text-center text-sm text-faint">Frequencies aren't readable on this device without root.</div>
          ) : (
            <Skeleton className="h-40" />
          )}
        </div>
      </Card>

      <Card className="flex flex-col lg:row-span-2">
        <CardHeader
          icon={<Activity />}
          title="Processes"
          subtitle="Top 60, refreshed every 3 s"
          actions={<Segmented size="sm" value={sort} onChange={setSort} options={[{ value: "cpu", label: "CPU" }, { value: "mem", label: "Memory" }]} />}
        />
        <div className="px-5 pb-3">
          <SearchInput value={q} onChange={setQ} placeholder="Filter by name or PID" />
        </div>
        <div className="max-h-[560px] min-h-[200px] flex-1 overflow-y-auto px-3 pb-3">
          {!procs ? (
            <div className="space-y-1.5 px-2">
              {Array.from({ length: 10 }, (_, i) => (
                <Skeleton key={i} className="h-9" />
              ))}
            </div>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 z-10 bg-panel-solid text-left text-[11px] tracking-wide text-faint uppercase">
                <tr>
                  <th className="px-2 py-2 font-medium">Process</th>
                  <th className="px-2 py-2 text-right font-medium">PID</th>
                  <th className="px-2 py-2 text-right font-medium">CPU</th>
                  <th className="px-2 py-2 text-right font-medium">RSS</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const isPkg = /^[a-z][\w]*(\.[\w]+)+(:\w+)?$/i.test(p.name);
                  return (
                    <tr key={p.pid} className="group border-t border-line hover:bg-panel-2">
                      <td className="max-w-[240px] truncate px-2 py-2" title={p.name}>
                        <div className="truncate font-medium">{p.name.split(" ")[0]}</div>
                        <div className="text-[11px] text-faint">{p.user}</div>
                      </td>
                      <td className="tabular px-2 py-2 text-right text-muted">{p.pid}</td>
                      <td className="px-2 py-2 text-right">
                        <span className={cx("tabular", p.cpu > 25 ? "text-warn" : "")}>{p.cpu.toFixed(1)}%</span>
                        <div className="mt-1 ml-auto h-1 w-14 overflow-hidden rounded-full bg-panel-3">
                          <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, p.cpu)}%` }} />
                        </div>
                      </td>
                      <td className="tabular px-2 py-2 text-right text-muted">{formatBytes(p.rssKb * 1024, 0)}</td>
                      <td className="px-1">
                        {isPkg && (
                          <Button size="icon-sm" variant="ghost" title="Force stop" className="opacity-0 group-hover:opacity-100 hover:!text-bad" onClick={() => void withToast(`Stopping ${p.name}…`, () => client!.packageAction(p.name.split(":")[0], "force-stop"))}>
                            <Square className="size-3" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}

function ChartCard({ icon, title, now, sub, children }: { icon: React.ReactNode; title: string; now: string; sub: string; children: React.ReactNode }) {
  return (
    <Card glow>
      <CardHeader icon={icon} title={title} subtitle={sub} actions={<span className="tabular text-xl font-semibold tracking-tight">{now}</span>} />
      <div className="px-5 pb-5">{children}</div>
    </Card>
  );
}
