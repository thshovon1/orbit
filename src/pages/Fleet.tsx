import { BatteryCharging, BatteryFull, Cpu, LayoutGrid, Loader2, Play, ScreenShare, Smartphone, Sparkles, Square, SquareCheck, SquareDashed } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { connectDemo, DEMO_LIMIT, demoCount } from "@/app/connect";
import { toast, useApp, type DeviceSession } from "@/app/store";
import type { MirrorOptions, MirrorSession } from "@/device/types";
import { transportLabel } from "@/shell/Chrome";
import { Sparkline } from "@/ui/charts";
import { Badge, Button, Card, cx, Empty } from "@/ui/kit";
import { BroadcastPanel } from "./fleet/BroadcastPanel";

/** Light preset: several streams at once should stay smooth on an ordinary laptop. */
const PREVIEW: MirrorOptions = { maxSize: 720, bitRate: 2_000_000, maxFps: 30, turnScreenOff: false, audio: false };

/** One small mirror stream per device, all stopped on unmount, on toggle and on disconnect. */
function useStreams(ids: string[]) {
  const [streams, setStreams] = useState<Record<string, MirrorSession>>({});
  const [starting, setStarting] = useState<Record<string, boolean>>({});
  const live = useRef(new Map<string, MirrorSession>());
  const want = useRef(new Map<string, number>()); // id → token of the start that should win
  const seq = useRef(0);
  const mounted = useRef(true);

  const drop = <T,>(rec: Record<string, T>, id: string) => {
    if (!(id in rec)) return rec;
    const next = { ...rec };
    delete next[id];
    return next;
  };

  const stop = useCallback((id: string) => {
    want.current.delete(id);
    const ses = live.current.get(id);
    live.current.delete(id);
    setStreams((s) => drop(s, id));
    setStarting((s) => drop(s, id));
    void ses?.stop().catch(() => {});
  }, []);

  const start = useCallback(
    async (id: string) => {
      if (want.current.has(id)) return;
      const client = useApp.getState().sessions[id]?.client;
      if (!client) return;
      const token = ++seq.current;
      want.current.set(id, token);
      setStarting((s) => ({ ...s, [id]: true }));
      try {
        const ses = await client.mirror(PREVIEW);
        // toggled off, unmounted or unplugged while the stream was opening
        if (!mounted.current || want.current.get(id) !== token || !useApp.getState().sessions[id]) {
          void ses.stop().catch(() => {});
          return;
        }
        live.current.set(id, ses);
        setStreams((s) => ({ ...s, [id]: ses }));
        void ses.ended.then(() => live.current.get(id) === ses && stop(id));
      } catch (e) {
        if (want.current.get(id) === token) want.current.delete(id);
        const s = useApp.getState().sessions[id];
        toast({ tone: "error", title: `Couldn't mirror ${s?.info?.marketName ?? client.serial}`, body: e instanceof Error ? e.message : String(e) });
      } finally {
        if (mounted.current) setStarting((s) => drop(s, id));
      }
    },
    [stop],
  );

  // a device went away: end its stream
  const key = ids.join("|");
  useEffect(() => {
    const present = new Set(ids);
    for (const id of new Set([...want.current.keys(), ...live.current.keys()])) if (!present.has(id)) stop(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, stop]);

  // leaving the page: end every stream
  useEffect(() => {
    mounted.current = true;
    const liveMap = live.current;
    const wantMap = want.current;
    return () => {
      mounted.current = false;
      wantMap.clear();
      for (const ses of liveMap.values()) void ses.stop().catch(() => {});
      liveMap.clear();
    };
  }, []);

  return { streams, starting, start, stop };
}

export default function Fleet() {
  const sessions = useApp((s) => s.sessions);
  const activeId = useApp((s) => s.activeId);
  const list = useMemo(() => Object.values(sessions).sort((a, b) => a.connectedAt - b.connectedAt), [sessions]);
  const ids = useMemo(() => list.map((s) => s.client.id), [list]);
  const [deselected, setDeselected] = useState<Set<string>>(() => new Set());
  const selected = useMemo(() => ids.filter((id) => !deselected.has(id)), [ids, deselected]);
  const { streams, starting, start, stop } = useStreams(ids);
  const streaming = Object.keys(streams).length;
  const busy = Object.keys(starting).length;
  const demos = demoCount(sessions);

  const toggle = (id: string) =>
    setDeselected((d) => {
      const n = new Set(d);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 px-4 pb-28 md:px-6 md:pb-8">
      {/* toolbar */}
      <Card className="flex flex-wrap items-center gap-2 px-4 py-3">
        <div className="mr-auto flex items-center gap-3">
          <div className="grid size-8 place-items-center rounded-[10px] bg-panel-3 text-accent [&_svg]:size-4">
            <LayoutGrid />
          </div>
          <div className="leading-tight">
            <div className="text-[14px] font-semibold tracking-tight">
              {list.length} {list.length === 1 ? "device" : "devices"} connected
            </div>
            <div className="text-xs text-muted" aria-live="polite">
              {selected.length} selected{streaming ? ` · ${streaming} mirroring` : ""}
            </div>
          </div>
        </div>
        <Button size="sm" variant="ghost" icon={<SquareCheck className="size-3.5" />} onClick={() => setDeselected(new Set())} disabled={selected.length === ids.length}>
          Select all
        </Button>
        <Button size="sm" variant="ghost" icon={<SquareDashed className="size-3.5" />} onClick={() => setDeselected(new Set(ids))} disabled={!selected.length}>
          Select none
        </Button>
        <div className="mx-1 hidden h-5 w-px bg-line sm:block" />
        <Button size="sm" variant="primary" icon={<Play className="size-3.5" />} onClick={() => ids.forEach((id) => void start(id))} disabled={streaming + busy >= ids.length}>
          Mirror all
        </Button>
        <Button size="sm" icon={<Square className="size-3.5" />} onClick={() => ids.forEach(stop)} disabled={!streaming && !busy}>
          Stop all
        </Button>
        {demos > 0 && demos < DEMO_LIMIT && (
          <Button size="sm" variant="ghost" icon={<Sparkles className="size-3.5" />} onClick={() => void connectDemo()}>
            Add demo device
          </Button>
        )}
      </Card>

      {/* grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {list.map((s) => (
          <DeviceCard
            key={s.client.id}
            s={s}
            active={s.client.id === activeId}
            selected={!deselected.has(s.client.id)}
            onSelect={() => toggle(s.client.id)}
            stream={streams[s.client.id]}
            starting={!!starting[s.client.id]}
            onMirror={(on) => (on ? void start(s.client.id) : stop(s.client.id))}
          />
        ))}
      </div>
      {!list.length && <Empty icon={<Smartphone />} title="No devices connected" body="Connect a phone over USB or Wi-Fi to see it here." />}

      <BroadcastPanel clientIds={selected} />
    </div>
  );
}

function DeviceCard({ s, active, selected, onSelect, stream, starting, onMirror }: { s: DeviceSession; active: boolean; selected: boolean; onSelect: () => void; stream?: MirrorSession; starting: boolean; onMirror: (on: boolean) => void }) {
  const { client, info, vitals, samples } = s;
  const setActive = useApp((x) => x.setActive);
  const navigate = useApp((x) => x.navigate);
  const name = info?.marketName ?? client.serial;
  const bat = vitals?.battery;
  const cpu = samples.at(-1)?.cpu;
  const spark = useMemo(() => samples.slice(-40).map((x) => x.cpu), [samples]);

  return (
    <Card glow className={cx("flex flex-col overflow-hidden", selected && "!border-[color-mix(in_oklab,var(--a)_45%,transparent)]")} data-testid="fleet-card" data-device={client.id}>
      <div className="flex items-start gap-3 px-4 pt-4">
        <input type="checkbox" checked={selected} onChange={onSelect} aria-label={`Select ${name}`} className="mt-1 size-4 shrink-0 cursor-pointer accent-[var(--a)]" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold tracking-tight">{name}</div>
          <div className="truncate text-xs text-muted">
            {info ? `${info.model !== info.marketName ? `${info.model} · ` : ""}Android ${info.androidVersion}` : "Reading…"}
            {client.transport !== "demo" && <span className="font-mono text-[11px]"> · {client.serial}</span>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {active && <Badge tone="accent">Active</Badge>}
          <Badge tone="neutral">{transportLabel(client.transport)}</Badge>
        </div>
      </div>

      <div className="grid grid-cols-[auto_1fr] items-end gap-4 px-4 pt-3">
        <div className="space-y-1.5 text-[13px]">
          <div className="flex items-center gap-1.5 text-muted [&_svg]:size-3.5">
            {bat?.status === "charging" ? <BatteryCharging className="text-ok" /> : <BatteryFull />}
            <span className={cx("tabular font-medium", bat && bat.level < 20 ? "text-bad" : "text-fg")}>{bat ? `${Math.round(bat.level)}%` : "–"}</span>
          </div>
          <div className="flex items-center gap-1.5 text-muted [&_svg]:size-3.5">
            <Cpu className="text-accent" />
            <span className="tabular font-medium text-fg">{cpu !== undefined && Number.isFinite(cpu) ? `${cpu.toFixed(0)}%` : "–"}</span>
            <span className="text-faint">CPU</span>
          </div>
        </div>
        <Sparkline values={spark} max={100} className="opacity-80" />
      </div>

      <div className="px-4 pt-3 pb-4">
        <Preview stream={stream} starting={starting} onStart={() => onMirror(true)} label={name} />
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line bg-panel-2 px-3 py-2.5">
        <Button size="sm" variant={stream ? "secondary" : "ghost"} icon={starting ? <Loader2 className="size-3.5 animate-spin" /> : stream ? <Square className="size-3.5" /> : <Play className="size-3.5" />} onClick={() => onMirror(!(stream || starting))} aria-pressed={!!stream}>
          {stream || starting ? "Stop" : "Live"}
        </Button>
        <Button size="sm" variant="ghost" className="ml-auto" disabled={active} onClick={() => setActive(client.id)}>
          Make active
        </Button>
        <Button
          size="sm"
          icon={<ScreenShare className="size-3.5" />}
          onClick={() => {
            onMirror(false);
            setActive(client.id);
            navigate("mirror");
          }}
        >
          Open mirror
        </Button>
      </div>
    </Card>
  );
}

function Preview({ stream, starting, onStart, label }: { stream?: MirrorSession; starting: boolean; onStart: () => void; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [fps, setFps] = useState<number | null>(null);

  useEffect(() => {
    if (!stream || !host.current) return;
    const c = stream.canvas;
    c.className = "block h-full w-full object-contain";
    c.setAttribute("aria-label", `${label} screen`);
    host.current.replaceChildren(c);
    const t = setInterval(() => setFps(stream.stats().fps), 1000);
    return () => {
      clearInterval(t);
      if (c.parentElement === host.current) c.remove();
      setFps(null);
    };
  }, [stream, label]);

  // simple tap-through: a click on the preview is a tap on the phone
  const tap = (e: React.MouseEvent) => {
    if (!stream) return;
    const r = e.currentTarget.getBoundingClientRect();
    const { width: w, height: h } = stream.size;
    const scale = Math.min(r.width / w, r.height / h);
    const ox = (r.width - w * scale) / 2;
    const oy = (r.height - h * scale) / 2;
    const x = (e.clientX - r.left - ox) / (w * scale);
    const y = (e.clientY - r.top - oy) / (h * scale);
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    stream.touch("down", x, y);
    stream.touch("up", x, y);
  };

  return (
    <div className="relative h-[300px] overflow-hidden rounded-2xl border border-line bg-[#07080b]">
      <div ref={host} className={cx("absolute inset-0", stream ? "cursor-pointer" : "hidden")} onClick={tap} />
      {!stream && (
        <button onClick={onStart} disabled={starting} className="absolute inset-0 grid place-items-center text-sm text-muted transition-colors hover:text-fg">
          <span className="flex flex-col items-center gap-2">
            <span className="grid size-11 place-items-center rounded-2xl border border-line bg-panel-2 text-accent">{starting ? <Loader2 className="size-5 animate-spin" /> : <ScreenShare className="size-5" />}</span>
            {starting ? "Starting…" : "Show live screen"}
          </span>
        </button>
      )}
      {stream && fps !== null && <span className="tabular pointer-events-none absolute top-2 right-2 rounded-full bg-black/55 px-2 py-0.5 text-[10.5px] text-white/80">{fps.toFixed(0)} fps</span>}
    </div>
  );
}
