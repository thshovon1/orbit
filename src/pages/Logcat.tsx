import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDownToLine, Download, Pause, Play, Trash2, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useActive } from "@/app/store";
import type { LogLevel, LogLine } from "@/device/types";
import { Badge, Button, Card, cx, download, SearchInput, Segmented } from "@/ui/kit";

const LEVELS: LogLevel[] = ["V", "D", "I", "W", "E", "F"];
const LEVEL_NAME: Record<LogLevel, string> = { V: "Verbose", D: "Debug", I: "Info", W: "Warn", E: "Error", F: "Fatal" };
const LEVEL_CLS: Record<LogLevel, string> = {
  V: "text-faint",
  D: "text-info",
  I: "text-ok",
  W: "text-warn",
  E: "text-bad",
  F: "text-white bg-bad",
};
const MAX = 50_000;

export default function Logcat() {
  const s = useActive();
  const client = s?.client;
  const buf = useRef<LogLine[]>([]);
  const [version, setVersion] = useState(0);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const [minLevel, setMinLevel] = useState<LogLevel>("V");
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const [tag, setTag] = useState<string | null>(null);
  const [pid, setPid] = useState<number | null>(null);
  const [follow, setFollow] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const parentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!client) return;
    buf.current = [];
    setVersion((v) => v + 1);
    let pending = false;
    const stop = client.logcat(
      (lines) => {
        if (pausedRef.current) return;
        const b = buf.current;
        b.push(...lines);
        if (b.length > MAX) b.splice(0, b.length - MAX);
        // coalesce renders to one per animation frame
        if (!pending) {
          pending = true;
          requestAnimationFrame(() => {
            pending = false;
            setVersion((v) => v + 1);
          });
        }
      },
      (e) => setError(String(e)),
    );
    return stop;
  }, [client]);

  const matcher = useMemo(() => {
    const t = dq.trim();
    if (!t) return null;
    const m = /^\/(.+)\/([a-z]*)$/.exec(t);
    if (m) {
      try {
        const re = new RegExp(m[1], m[2] || "i");
        return (l: LogLine) => re.test(l.message) || re.test(l.tag);
      } catch {
        return () => false;
      }
    }
    const lower = t.toLowerCase();
    return (l: LogLine) => l.message.toLowerCase().includes(lower) || l.tag.toLowerCase().includes(lower);
  }, [dq]);

  const minIdx = LEVELS.indexOf(minLevel);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => buf.current.filter((l) => LEVELS.indexOf(l.level) >= minIdx && (!tag || l.tag === tag) && (pid === null || l.pid === pid) && (!matcher || matcher(l))), [version, minIdx, tag, pid, matcher]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const l of buf.current) c[l.level] = (c[l.level] ?? 0) + 1;
    return c;
  }, [version]);

  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => parentRef.current, estimateSize: () => 24, overscan: 30 });

  useEffect(() => {
    if (follow && rows.length) virt.scrollToIndex(rows.length - 1, { align: "end" });
  }, [rows.length, follow, virt]);

  const onScroll = () => {
    const el = parentRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (atBottom !== follow) setFollow(atBottom);
  };

  const exportLog = () => {
    const txt = rows.map((l) => `${l.time} ${String(l.pid).padStart(5)} ${String(l.tid).padStart(5)} ${l.level} ${l.tag}: ${l.message}`).join("\n");
    download(new Blob([txt], { type: "text/plain" }), `logcat-${s?.client.serial}-${Date.now()}.txt`);
  };

  if (!s) return null;

  return (
    <div className="mx-auto flex h-full max-w-[1400px] flex-col gap-3 px-4 pb-24 md:px-6 md:pb-6">
      <Card className="flex flex-wrap items-center gap-2 p-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search text or /regex/" className="w-full sm:w-72" />
        <Segmented size="sm" value={minLevel} onChange={setMinLevel} options={LEVELS.map((l) => ({ value: l, label: `${l}+`, count: counts[l] }))} />
        {tag && (
          <Badge tone="accent">
            tag: {tag}
            <button onClick={() => setTag(null)} aria-label="Clear tag filter">
              <X className="size-3" />
            </button>
          </Badge>
        )}
        {pid !== null && (
          <Badge tone="accent">
            pid: {pid}
            <button onClick={() => setPid(null)} aria-label="Clear PID filter">
              <X className="size-3" />
            </button>
          </Badge>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <span className="tabular mr-1 hidden text-xs text-faint md:inline">
            {paused ? "Paused" : "Live"} · {rows.length.toLocaleString()} / {buf.current.length.toLocaleString()} lines
          </span>
          <Button size="sm" variant={paused ? "primary" : "secondary"} icon={paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />} onClick={() => setPaused((p) => !p)}>
            {paused ? "Resume" : "Pause"}
          </Button>
          <Button size="icon-sm" variant="ghost" title="Clear" onClick={() => ((buf.current = []), setVersion((v) => v + 1))}>
            <Trash2 className="size-3.5" />
          </Button>
          <Button size="icon-sm" variant="ghost" title="Export visible lines" onClick={exportLog}>
            <Download className="size-3.5" />
          </Button>
        </div>
      </Card>

      <Card className="relative min-h-[400px] flex-1 overflow-hidden">
        {error && <div className="border-b border-line px-4 py-2 text-xs text-bad">Logcat stream error: {error}</div>}
        <div ref={parentRef} onScroll={onScroll} className="absolute inset-0 overflow-auto font-mono text-[12px]">
          <div style={{ height: virt.getTotalSize(), position: "relative", minWidth: 900 }}>
            {virt.getVirtualItems().map((vi) => {
              const l = rows[vi.index];
              return (
                <div key={l.id} className={cx("absolute inset-x-0 flex h-6 items-center gap-3 px-4 whitespace-pre hover:bg-panel-2", (l.level === "E" || l.level === "F") && "bg-[color-mix(in_oklab,var(--danger)_6%,transparent)]")} style={{ transform: `translateY(${vi.start}px)` }}>
                  <span className="w-[120px] shrink-0 text-faint">{l.time.slice(6)}</span>
                  <button className="w-12 shrink-0 text-right text-muted hover:text-accent" onClick={() => setPid(l.pid)} title="Filter by PID">
                    {l.pid}
                  </button>
                  <span className={cx("grid w-5 shrink-0 place-items-center rounded font-semibold", LEVEL_CLS[l.level])} title={LEVEL_NAME[l.level]}>
                    {l.level}
                  </span>
                  <button className="w-44 shrink-0 truncate text-left text-accent hover:underline" onClick={() => setTag(l.tag)} title={`Filter by tag ${l.tag}`}>
                    {l.tag}
                  </button>
                  <span className={cx("min-w-0 flex-1 truncate", l.level === "E" || l.level === "F" ? "text-bad" : l.level === "W" ? "text-warn" : "text-fg")} title={l.message}>
                    {l.message}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        {!follow && (
          <Button size="sm" variant="primary" className="absolute right-4 bottom-4 shadow-xl" icon={<ArrowDownToLine className="size-3.5" />} onClick={() => setFollow(true)}>
            Jump to live
          </Button>
        )}
      </Card>
    </div>
  );
}
