import { Check, Copy, Cpu, Database, Pencil, Plus, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { toast, useActive, withToast } from "@/app/store";
import type { SystemSetting } from "@/device/types";
import { Badge, Button, Card, confirmDialog, cx, Empty, SearchInput, Segmented, Skeleton } from "@/ui/kit";

type Tab = "props" | "settings" | "features";

export default function System() {
  const s = useActive();
  const [tab, setTab] = useState<Tab>("settings");
  if (!s) return null;
  return (
    <div className="mx-auto flex max-w-[1250px] flex-col gap-4 px-4 pb-24 md:px-6 md:pb-6">
      <Segmented
        value={tab}
        onChange={setTab}
        className="self-start"
        options={[
          { value: "settings", label: "Settings database" },
          { value: "props", label: "Properties" },
          { value: "features", label: "Hardware features" },
        ]}
      />
      {tab === "props" && <Props key={s.client.id} />}
      {tab === "settings" && <Settings key={s.client.id} />}
      {tab === "features" && <Features key={s.client.id} />}
    </div>
  );
}

const copy = (t: string) =>
  navigator.clipboard.writeText(t).then(
    () => toast({ tone: "success", title: "Copied" }),
    () => toast({ tone: "warn", title: "Clipboard blocked" }),
  );

/* ---------------------------------------------------------------- properties */
function Props() {
  const client = useActive()!.client;
  const [props, setProps] = useState<Record<string, string> | null>(null);
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const load = useCallback(() => void client.props().then(setProps, (e) => toast({ tone: "error", title: "getprop failed", body: String(e) })), [client]);
  useEffect(load, [load]);
  const groups = useMemo(() => {
    const m = new Map<string, [string, string][]>();
    for (const [k, v] of Object.entries(props ?? {})) {
      if (dq && !`${k} ${v}`.toLowerCase().includes(dq.toLowerCase())) continue;
      const g = k.split(".").slice(0, 2).join(".");
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push([k, v]);
    }
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [props, dq]);
  const count = groups.reduce((a, [, r]) => a + r.length, 0);
  return (
    <Card>
      <Toolbar icon={<Cpu />} title="System properties" sub={props ? `${count.toLocaleString()} of ${Object.keys(props).length.toLocaleString()} · getprop` : "Reading…"} q={q} setQ={setQ} onRefresh={load} placeholder="Filter, e.g. ro.build or fingerprint" />
      {!props ? (
        <Loading />
      ) : (
        <div className="max-h-[calc(100vh-260px)] overflow-y-auto px-5 pb-5">
          {groups.map(([g, rows]) => (
            <div key={g} className="mb-3" style={{ contentVisibility: "auto", containIntrinsicSize: `auto ${rows.length * 30 + 30}px` }}>
              <div className="sticky top-0 z-10 bg-panel-solid/90 py-1.5 font-mono text-[11px] font-semibold tracking-wide text-faint uppercase backdrop-blur">{g}</div>
              {rows.map(([k, v]) => (
                <div key={k} className="group flex items-start gap-3 rounded-lg px-2 py-1 hover:bg-panel-2">
                  <span className="w-[42%] shrink-0 truncate font-mono text-[12px] text-muted" title={k}>
                    {k}
                  </span>
                  <span className="min-w-0 flex-1 font-mono text-[12px] break-all">{v || <span className="text-faint">(empty)</span>}</span>
                  <button className="opacity-0 transition-opacity group-hover:opacity-100" onClick={() => copy(`${k}=${v}`)} aria-label={`Copy ${k}`}>
                    <Copy className="size-3.5 text-faint hover:text-fg" />
                  </button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------------- settings */
const KNOWN: Record<string, string> = {
  "global:window_animation_scale": "Window animation speed",
  "global:transition_animation_scale": "Transition animation speed",
  "global:animator_duration_scale": "Animator duration",
  "global:adb_enabled": "USB debugging",
  "global:stay_on_while_plugged_in": "Stay awake while charging (7 = any charger)",
  "global:private_dns_mode": "Private DNS mode (off / opportunistic / hostname)",
  "global:private_dns_specifier": "Private DNS hostname",
  "system:screen_off_timeout": "Screen timeout (ms)",
  "system:show_touches": "Show taps",
  "system:pointer_location": "Pointer location overlay",
  "system:font_scale": "Font size",
  "system:peak_refresh_rate": "Peak refresh rate",
  "system:min_refresh_rate": "Minimum refresh rate",
  "system:screen_brightness": "Brightness (0–255)",
  "secure:ui_night_mode": "Dark theme (1 off, 2 on)",
  "secure:navigation_mode": "Navigation (0 3-button, 2 gestures)",
};

function Settings() {
  const client = useActive()!.client;
  const [rows, setRows] = useState<SystemSetting[] | null>(null);
  const [ns, setNs] = useState<"all" | SystemSetting["namespace"]>("all");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const dq = useDeferredValue(q);
  const load = useCallback(() => void client.settingsList().then(setRows, (e) => toast({ tone: "error", title: "Couldn't read settings", body: String(e) })), [client]);
  useEffect(load, [load]);

  const list = useMemo(
    () =>
      (rows ?? [])
        .filter((r) => (ns === "all" || r.namespace === ns) && (!dq || `${r.key} ${r.value} ${KNOWN[`${r.namespace}:${r.key}`] ?? ""}`.toLowerCase().includes(dq.toLowerCase())))
        .sort((a, b) => Number(!!KNOWN[`${b.namespace}:${b.key}`]) - Number(!!KNOWN[`${a.namespace}:${a.key}`]) || a.namespace.localeCompare(b.namespace) || a.key.localeCompare(b.key)),
    [rows, ns, dq],
  );

  const save = async (r: SystemSetting) => {
    if (r.namespace !== "system") {
      const ok = await confirmDialog({ title: `Change ${r.namespace}/${r.key}?`, body: `New value: “${r.value}”. Wrong values in the ${r.namespace} table can break features until they're changed back.`, confirm: "Save" });
      if (!ok) return;
    }
    let ok = false;
    await withToast(`Setting ${r.key}…`, async () => {
      await client.putSetting(r);
      ok = true;
    }, `${r.key} = ${r.value}`);
    if (ok) setRows((all) => [...(all ?? []).filter((x) => !(x.namespace === r.namespace && x.key === r.key)), r]);
    setEditing(null);
  };

  const counts = useMemo(() => {
    const c = { all: rows?.length ?? 0, global: 0, secure: 0, system: 0 };
    rows?.forEach((r) => c[r.namespace]++);
    return c;
  }, [rows]);

  return (
    <Card>
      <Toolbar
        icon={<SlidersHorizontal />}
        title="Settings database"
        sub="The global, secure and system tables behind every toggle in Settings"
        q={q}
        setQ={setQ}
        onRefresh={load}
        placeholder="Filter keys and values"
        extra={
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>
            Add
          </Button>
        }
      />
      <div className="px-5 pb-3">
        <Segmented size="sm" value={ns} onChange={setNs} options={(["all", "global", "secure", "system"] as const).map((v) => ({ value: v, label: v === "all" ? "All" : v[0].toUpperCase() + v.slice(1), count: counts[v] }))} />
      </div>
      {adding && <AddRow onCancel={() => setAdding(false)} onSave={async (r) => (await save(r), setAdding(false))} />}
      {!rows ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty icon={<Database />} title="No settings match" />
      ) : (
        <div className="max-h-[calc(100vh-320px)] overflow-y-auto px-3 pb-4">
          {list.map((r) => {
            const id = `${r.namespace}:${r.key}`;
            const label = KNOWN[id];
            return (
              <div key={id} className={cx("group flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-panel-2", label && "bg-[color-mix(in_oklab,var(--a)_4%,transparent)]")}>
                <Badge tone={r.namespace === "secure" ? "amber" : r.namespace === "global" ? "info" : "slate"} className="w-[58px] justify-center">
                  {r.namespace}
                </Badge>
                <div className="min-w-0 flex-[1.2]">
                  <div className="truncate font-mono text-[12.5px]" title={r.key}>
                    {r.key}
                  </div>
                  {label && <div className="truncate text-[11px] text-faint">{label}</div>}
                </div>
                {editing === id ? (
                  <form
                    className="flex min-w-0 flex-1 gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void save({ ...r, value: draft });
                    }}
                  >
                    <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(null)} className="h-8 min-w-0 flex-1 rounded-lg border border-[color-mix(in_oklab,var(--a)_50%,transparent)] bg-panel-2 px-2 font-mono text-[12.5px] outline-none" />
                    <Button size="icon-sm" variant="primary" type="submit" aria-label="Save">
                      <Check className="size-3.5" />
                    </Button>
                    <Button size="icon-sm" variant="ghost" type="button" onClick={() => setEditing(null)} aria-label="Cancel">
                      <X className="size-3.5" />
                    </Button>
                  </form>
                ) : (
                  <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => (setEditing(id), setDraft(r.value))} title="Click to edit">
                    <span className="truncate font-mono text-[12.5px] text-muted">{r.value === "" ? <i className="text-faint">empty</i> : r.value}</span>
                    <Pencil className="size-3 shrink-0 text-faint opacity-0 group-hover:opacity-100" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function AddRow({ onSave, onCancel }: { onSave: (r: SystemSetting) => void; onCancel: () => void }) {
  const [ns, setNs] = useState<SystemSetting["namespace"]>("global");
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  return (
    <form
      className="mx-5 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel-2 p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (/^[\w.-]+$/.test(key)) onSave({ namespace: ns, key, value });
        else toast({ tone: "warn", title: "Keys may only use letters, digits, dots, dashes and underscores" });
      }}
    >
      <select value={ns} onChange={(e) => setNs(e.target.value as SystemSetting["namespace"])} className="h-8 rounded-lg border border-line bg-panel px-2 text-sm">
        <option>global</option>
        <option>secure</option>
        <option>system</option>
      </select>
      <input autoFocus placeholder="key" value={key} onChange={(e) => setKey(e.target.value)} className="h-8 min-w-[160px] flex-1 rounded-lg border border-line bg-panel px-2 font-mono text-sm outline-none" />
      <input placeholder="value" value={value} onChange={(e) => setValue(e.target.value)} className="h-8 min-w-[120px] flex-1 rounded-lg border border-line bg-panel px-2 font-mono text-sm outline-none" />
      <Button size="sm" variant="primary" type="submit">
        Put
      </Button>
      <Button size="sm" variant="ghost" type="button" onClick={onCancel}>
        Cancel
      </Button>
    </form>
  );
}

/* ---------------------------------------------------------------- features */
function Features() {
  const client = useActive()!.client;
  const [list, setList] = useState<string[] | null>(null);
  const [q, setQ] = useState("");
  const load = useCallback(() => void client.features().then(setList), [client]);
  useEffect(load, [load]);
  const shown = (list ?? []).filter((f) => !q || f.toLowerCase().includes(q.toLowerCase()));
  const group = (f: string) => (f.startsWith("android.hardware") ? "Hardware" : f.startsWith("android.software") ? "Software" : "Vendor");
  return (
    <Card>
      <Toolbar icon={<Cpu />} title="Hardware & software features" sub={list ? `${list.length} declared · pm list features` : "Reading…"} q={q} setQ={setQ} onRefresh={load} placeholder="Filter, e.g. camera, nfc, uwb" />
      {!list ? (
        <Loading />
      ) : (
        <div className="grid gap-5 px-5 pb-5 md:grid-cols-3">
          {(["Hardware", "Software", "Vendor"] as const).map((g) => {
            const items = shown.filter((f) => group(f) === g);
            return (
              <div key={g}>
                <div className="mb-2 text-xs font-semibold tracking-wide text-faint uppercase">
                  {g} · {items.length}
                </div>
                <div className="space-y-1">
                  {items.map((f) => (
                    <div key={f} className="truncate rounded-lg bg-panel-2 px-2.5 py-1.5 font-mono text-[12px]" title={f}>
                      {f.replace(/^android\.(hardware|software)\./, "")}
                    </div>
                  ))}
                  {!items.length && <div className="text-xs text-faint">None</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------------- shared */
function Toolbar({ icon, title, sub, q, setQ, onRefresh, placeholder, extra }: { icon: React.ReactNode; title: string; sub: string; q: string; setQ: (v: string) => void; onRefresh: () => void; placeholder: string; extra?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 pt-4 pb-3">
      <div className="grid size-8 place-items-center rounded-[10px] bg-panel-3 text-accent [&_svg]:size-4">{icon}</div>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold tracking-tight">{title}</div>
        <div className="truncate text-xs text-muted">{sub}</div>
      </div>
      <SearchInput value={q} onChange={setQ} placeholder={placeholder} className="w-full sm:w-72" />
      {extra}
      <Button size="icon-sm" variant="ghost" onClick={onRefresh} aria-label="Refresh" title="Refresh">
        <RefreshCw className="size-3.5" />
      </Button>
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-2 px-5 pb-5">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-8" />
      ))}
    </div>
  );
}
