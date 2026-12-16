import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import { Ban, Boxes, Check, CircleSlash, Download, History, Info, Layers, Package, Play, RefreshCw, RotateCcw, ShieldAlert, Square, Trash2, Upload, X, Eraser } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast, useActive, useSettings, withToast } from "@/app/store";
import { knowledgeOf, TIER_META, type Tier } from "@/device/knowledge";
import { PACKAGES_CHANGED } from "@/device/profiles";
import { ProfilesPanel } from "@/pages/ProfilesPanel";
import type { AppPackage, PackageAction, PackageDetails, PermissionState } from "@/device/types";
import { Badge, Button, Card, confirmDialog, cx, download, Drawer, Empty, formatBytes, hashHue, SearchInput, Segmented, Skeleton, Switch, type Tone } from "@/ui/kit";

type Scope = "all" | "user" | "system" | "disabled" | "removed";
interface Row extends AppPackage {
  label: string;
  tier: Tier;
  note: string;
  vendor?: string;
}
interface Journal {
  pkg: string;
  action: PackageAction;
  at: number;
}

const PAST: Record<PackageAction, string> = { disable: "Disabled", enable: "Enabled", uninstall: "Removed", restore: "Restored", "force-stop": "Stopped", "clear-data": "Cleared", launch: "Launched" };
const journalKey = (serial: string) => `orbit.journal.${serial}`;
const readJournal = (serial: string): Journal[] => JSON.parse(localStorage.getItem(journalKey(serial)) ?? "[]");
const writeJournal = (serial: string, j: Journal[]) => localStorage.setItem(journalKey(serial), JSON.stringify(j.slice(-500)));

export default function Apps() {
  const s = useActive();
  const client = s?.client;
  const confirmDestructive = useSettings((x) => x.confirmDestructive);
  const [pkgs, setPkgs] = useState<AppPackage[] | null>(null);
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const [scope, setScope] = useState<Scope>("all");
  const [tiers, setTiers] = useState<Set<Tier>>(new Set());
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<Row | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [journal, setJournal] = useState<Journal[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const parentRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!client) return;
    try {
      setPkgs(await client.packages());
    } catch (e) {
      toast({ tone: "error", title: "Couldn't list packages", body: String(e) });
      setPkgs([]);
    }
  }, [client]);
  useEffect(() => {
    setPkgs(null);
    void load();
    if (client) setJournal(readJournal(client.serial));
  }, [load, client]);
  // Profiles apply changes outside this page; pick them up.
  useEffect(() => {
    const h = () => {
      void load();
      if (client) setJournal(readJournal(client.serial));
    };
    addEventListener(PACKAGES_CHANGED, h);
    return () => removeEventListener(PACKAGES_CHANGED, h);
  }, [load, client]);

  const rows: Row[] = useMemo(() => (pkgs ?? []).map((p) => ({ ...p, ...knowledgeOf(p.name, p.system) })), [pkgs]);
  const counts = useMemo(() => {
    const c = { all: rows.length, user: 0, system: 0, disabled: 0, removed: 0 } as Record<Scope, number>;
    const t = {} as Record<Tier, number>;
    for (const r of rows) {
      if (!r.system) c.user++;
      else c.system++;
      if (!r.enabled) c.disabled++;
      if (!r.installed) c.removed++;
      if (r.installed) t[r.tier] = (t[r.tier] ?? 0) + 1;
    }
    return { scope: c, tier: t };
  }, [rows]);

  const filtered = useMemo(() => {
    const needle = dq.trim().toLowerCase();
    return rows.filter((r) => {
      if (scope === "user" && r.system) return false;
      if (scope === "system" && !r.system) return false;
      if (scope === "disabled" && r.enabled) return false;
      if (scope === "removed" && r.installed) return false;
      if (scope !== "removed" && scope !== "all" && !r.installed) return false;
      if (tiers.size && !tiers.has(r.tier)) return false;
      return !needle || r.name.toLowerCase().includes(needle) || r.label.toLowerCase().includes(needle) || (r.vendor ?? "").toLowerCase().includes(needle);
    });
  }, [rows, dq, scope, tiers]);

  const virt = useVirtualizer({ count: filtered.length, getScrollElement: () => parentRef.current, estimateSize: () => 64, overscan: 12 });

  const act = async (targets: Row[], action: PackageAction) => {
    if (!client || !targets.length) return;
    const blocked = targets.filter((t) => t.tier === "unsafe" && (action === "disable" || action === "uninstall"));
    const run = targets.filter((t) => !blocked.includes(t));
    if (blocked.length) toast({ tone: "warn", title: `Skipped ${blocked.length} core package${blocked.length > 1 ? "s" : ""}`, body: "Orbit never removes system-critical components." });
    if (!run.length) return;
    const destructive = action === "uninstall" || action === "clear-data";
    if (destructive && confirmDestructive) {
      const risky = run.filter((r) => r.tier === "expert" || r.tier === "unknown");
      const ok = await confirmDialog({
        title: action === "uninstall" ? `Remove ${run.length} app${run.length > 1 ? "s" : ""}?` : `Clear data for ${run[0].label}?`,
        body:
          action === "uninstall" ? (
            <>
              System apps are removed for user 0 only and can be restored from History at any time. User-installed apps are fully uninstalled.
              {risky.length > 0 && (
                <span className="mt-2 block text-warn">
                  {risky.length} selected package{risky.length > 1 ? "s are" : " is"} Expert or Unknown tier: {risky.slice(0, 4).map((r) => r.label).join(", ")}
                  {risky.length > 4 ? "…" : ""}
                </span>
              )}
            </>
          ) : (
            "All app data, accounts and settings for this app will be erased."
          ),
        confirm: action === "uninstall" ? "Remove" : "Clear data",
        danger: true,
      });
      if (!ok) return;
    }
    const verb: Record<PackageAction, string> = { disable: "Disabling", enable: "Enabling", uninstall: "Removing", restore: "Restoring", "force-stop": "Stopping", "clear-data": "Clearing", launch: "Launching" };
    let okCount = 0;
    const failures: string[] = [];
    await withToast(
      `${verb[action]} ${run.length > 1 ? `${run.length} apps` : run[0].label}…`,
      async (progress) => {
        for (const [i, r] of run.entries()) {
          try {
            await client.packageAction(r.name, action, r.system);
            okCount++;
            if (["disable", "uninstall", "enable", "restore"].includes(action)) {
              const j = [...readJournal(client.serial), { pkg: r.name, action, at: Date.now() }];
              writeJournal(client.serial, j);
              setJournal(j);
            }
          } catch (e) {
            failures.push(`${r.label}: ${e instanceof Error ? e.message : e}`);
          }
          progress((i + 1) / run.length);
        }
        if (failures.length && !okCount) throw new Error(failures.slice(0, 3).join("\n"));
      },
      () => `${PAST[action]} ${okCount} app${okCount === 1 ? "" : "s"}${failures.length ? ` · ${failures.length} failed` : ""}`,
    );
    setSel(new Set());
    if (action !== "launch" && action !== "force-stop") void load();
  };

  const undoAll = async () => {
    if (!client) return;
    const removed = new Set<string>();
    for (const j of readJournal(client.serial)) {
      if (j.action === "disable" || j.action === "uninstall") removed.add(j.pkg);
      if (j.action === "enable" || j.action === "restore") removed.delete(j.pkg);
    }
    const targets = rows.filter((r) => removed.has(r.name) && (!r.installed || !r.enabled));
    if (!targets.length) return toast({ tone: "info", title: "Nothing to restore" });
    if (!(await confirmDialog({ title: `Restore ${targets.length} apps?`, body: "Every app Orbit disabled or removed on this device will be re-enabled and reinstalled for user 0.", confirm: "Restore all" }))) return;
    for (const t of targets) {
      if (!t.installed) await client.packageAction(t.name, "restore").catch(() => {});
      if (!t.enabled) await client.packageAction(t.name, "enable").catch(() => {});
    }
    writeJournal(client.serial, []);
    setJournal([]);
    toast({ tone: "success", title: `Restored ${targets.length} apps` });
    void load();
  };

  const installFiles = async (list: FileList | File[]) => {
    if (!client) return;
    const files = Array.from(list);
    const { expandBundle, isBundle, looksLikeSplitSet } = await import("@/device/bundles");
    const abis = s?.info?.abi ? [s.info.abi, ...(s.info.abi.includes("64") ? ["armeabi-v7a"] : [])] : ["arm64-v8a"];
    // base.apk + split_*.apk picked together → one split install session
    if (looksLikeSplitSet(files)) {
      await withToast(`Installing ${files.length} split APKs…`, (p) => client.installSplitApks(files, (x) => p(x.sent / x.total)), (r) => `Installed split app · ${r}`);
      return void load();
    }
    for (const f of files) {
      if (isBundle(f.name) || /\.zip$/i.test(f.name)) {
        await withToast(
          `Installing ${f.name}…`,
          async (p) => {
            const b = await expandBundle(f, abis);
            const r = await client.installSplitApks(b.apks, (x) => p((x.sent / x.total) * (b.obbs.length ? 0.8 : 1)));
            for (const [i, o] of b.obbs.entries()) {
              const dir = o.devicePath.slice(0, o.devicePath.lastIndexOf("/"));
              await client.mkdir(dir).catch(() => {});
              await client.push(dir, o.file, (x) => p(0.8 + ((i + x.sent / x.total) / b.obbs.length) * 0.2));
            }
            return `${b.apks.length} APK${b.apks.length > 1 ? "s" : ""}${b.obbs.length ? ` + ${b.obbs.length} OBB` : ""}${b.skipped.length ? ` (skipped ${b.skipped.length} other-ABI split${b.skipped.length > 1 ? "s" : ""})` : ""} · ${r}`;
          },
          (r) => `Installed ${f.name} · ${r}`,
        );
      } else if (/\.apk$/i.test(f.name)) {
        await withToast(`Installing ${f.name}…`, (p) => client.installApk(f, (x) => p(x.sent / x.total)), `Installed ${f.name}`);
      } else toast({ tone: "warn", title: `${f.name} is not an APK or app bundle` });
    }
    void load();
  };

  const selected = rows.filter((r) => sel.has(r.name));
  const toggleTier = (t: Tier) => setTiers((cur) => {
    const n = new Set(cur);
    if (n.has(t)) n.delete(t);
    else n.add(t);
    return n;
  });

  if (!s) return null;

  return (
    <div
      className="mx-auto flex h-full max-w-[1400px] flex-col gap-4 px-4 pb-24 md:px-6 md:pb-6"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void installFiles(e.dataTransfer.files);
      }}
    >
      {/* Tier summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {(Object.keys(TIER_META) as Tier[]).map((t) => {
          const m = TIER_META[t];
          const on = tiers.has(t);
          return (
            <button key={t} onClick={() => toggleTier(t)} className={cx("panel panel-hover ring-glow p-4 text-left", on && "is-active")} aria-pressed={on}>
              <div className="flex items-center justify-between">
                <Badge tone={m.tone as Tone} dot>
                  {m.label}
                </Badge>
                {on && <Check className="size-4 text-accent" />}
              </div>
              <div className="tabular mt-3 text-2xl font-semibold tracking-tight">{pkgs ? (counts.tier[t] ?? 0) : "–"}</div>
              <div className="mt-0.5 line-clamp-1 text-xs text-muted">{m.desc}</div>
            </button>
          );
        })}
      </div>

      <Card className="flex min-h-[480px] flex-1 flex-col overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchInput value={q} onChange={setQ} placeholder="Search name, package or vendor…" className="w-full sm:w-72" />
          <div className="max-w-full overflow-x-auto">
          <Segmented
            size="sm"
            value={scope}
            onChange={setScope}
            options={(["all", "user", "system", "disabled", "removed"] as Scope[]).map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1), count: pkgs ? counts.scope[v] : undefined }))}
          />
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="ghost" icon={<Layers className="size-3.5" />} onClick={() => setProfilesOpen(true)}>
              Profiles
            </Button>
            <Button size="sm" variant="ghost" icon={<History className="size-3.5" />} onClick={() => setHistoryOpen(true)}>
              History{journal.length ? ` · ${journal.length}` : ""}
            </Button>
            <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={() => download(new Blob([JSON.stringify(rows.map(({ name, label, system, enabled, installed, tier }) => ({ name, label, system, enabled, installed, tier })), null, 2)], { type: "application/json" }), `packages-${s.client.serial}.json`)} disabled={!pkgs}>
              Export
            </Button>
            <Button size="sm" variant="ghost" icon={<RefreshCw className={cx("size-3.5", !pkgs && "spinner")} />} onClick={() => (setPkgs(null), void load())}>
              Refresh
            </Button>
            <Button size="sm" variant="primary" icon={<Upload className="size-3.5" />} onClick={() => fileRef.current?.click()}>
              Install APK
            </Button>
            <input ref={fileRef} type="file" accept=".apk,.apks,.xapk,.apkm" multiple hidden onChange={(e) => e.target.files && void installFiles(e.target.files)} />
          </div>
        </div>

        {/* List */}
        <div ref={parentRef} className="min-h-0 flex-1 overflow-y-auto">
          {!pkgs ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          ) : !filtered.length ? (
            <Empty icon={<Boxes />} title="No apps match" body="Try another search, scope or tier filter." />
          ) : (
            <div style={{ height: virt.getTotalSize(), position: "relative" }}>
              {virt.getVirtualItems().map((vi) => {
                const r = filtered[vi.index];
                const checked = sel.has(r.name);
                return (
                  <div key={r.name} className="absolute inset-x-0 px-2" style={{ height: vi.size, transform: `translateY(${vi.start}px)` }}>
                    <div className={cx("group flex h-[60px] items-center gap-3 rounded-xl px-2.5 transition-colors", checked ? "bg-[color-mix(in_oklab,var(--a)_10%,transparent)]" : "hover:bg-panel-2")}>
                      <button
                        aria-label={`Select ${r.label}`}
                        onClick={() =>
                          setSel((cur) => {
                            const n = new Set(cur);
                            if (n.has(r.name)) n.delete(r.name);
                            else n.add(r.name);
                            return n;
                          })
                        }
                        className={cx("grid size-[18px] shrink-0 place-items-center rounded-md border transition-colors", checked ? "border-transparent bg-accent-grad text-accent-fg" : "border-line-2 hover:border-[var(--a)]")}
                      >
                        {checked && <Check className="size-3" strokeWidth={3} />}
                      </button>
                      <AppIcon name={r.name} label={r.label} dim={!r.enabled || !r.installed} />
                      <button className="min-w-0 flex-1 text-left" onClick={() => setDetail(r)}>
                        <div className={cx("truncate text-sm font-medium", (!r.enabled || !r.installed) && "text-muted line-through decoration-faint")}>{r.label}</div>
                        <div className="truncate font-mono text-[11.5px] text-faint">{r.name}</div>
                      </button>
                      <div className="hidden items-center gap-1.5 sm:flex">
                        {!r.installed && <Badge tone="rose">Removed</Badge>}
                        {r.installed && !r.enabled && <Badge tone="amber">Disabled</Badge>}
                        <Badge tone={r.system ? "neutral" : "info"}>{r.system ? "System" : "User"}</Badge>
                        <Badge tone={TIER_META[r.tier].tone as Tone}>{TIER_META[r.tier].label}</Badge>
                      </div>
                      <div className="flex items-center gap-0.5 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100">
                        {!r.installed ? (
                          <Button size="icon-sm" variant="ghost" title="Restore" onClick={() => act([r], "restore")}>
                            <RotateCcw className="size-3.5" />
                          </Button>
                        ) : (
                          <>
                            {r.enabled ? (
                              <Button size="icon-sm" variant="ghost" title="Disable" disabled={r.tier === "unsafe"} onClick={() => act([r], "disable")}>
                                <CircleSlash className="size-3.5" />
                              </Button>
                            ) : (
                              <Button size="icon-sm" variant="ghost" title="Enable" onClick={() => act([r], "enable")}>
                                <Play className="size-3.5" />
                              </Button>
                            )}
                            <Button size="icon-sm" variant="ghost" title="Remove" disabled={r.tier === "unsafe"} onClick={() => act([r], "uninstall")} className="hover:!text-bad">
                              <Trash2 className="size-3.5" />
                            </Button>
                          </>
                        )}
                        <Button size="icon-sm" variant="ghost" title="Details" onClick={() => setDetail(r)}>
                          <Info className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs text-faint">
          <span>
            {filtered.length.toLocaleString()} of {rows.length.toLocaleString()} packages
          </span>
          <button className="hover:text-fg" onClick={() => setSel(new Set(filtered.filter((r) => r.installed && r.tier !== "unsafe").map((r) => r.name)))}>
            Select all visible
          </button>
        </div>
      </Card>

      {/* Bulk bar */}
      <AnimatePresence>
        {selected.length > 0 && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ type: "spring", bounce: 0.25, duration: 0.45 }}
            className="panel fixed bottom-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 !bg-panel-solid py-2 pr-2 pl-4 md:bottom-6"
          >
            <span className="mr-2 text-sm font-medium whitespace-nowrap">{selected.length} selected</span>
            <Button size="sm" icon={<Ban className="size-3.5" />} onClick={() => act(selected, "disable")}>
              Disable
            </Button>
            <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => act(selected, "uninstall")}>
              Remove
            </Button>
            <Button size="sm" icon={<RotateCcw className="size-3.5" />} onClick={() => act(selected, "restore")}>
              Restore
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => setSel(new Set())} aria-label="Clear selection">
              <X className="size-4" />
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <AppDrawer row={detail} onClose={() => setDetail(null)} onAction={(r, a) => act([r], a)} />

      <Drawer open={profilesOpen} onClose={() => setProfilesOpen(false)} title={<div className="font-semibold">Profiles</div>}>
        <div className="p-4">
          <ProfilesPanel />
        </div>
      </Drawer>

      <Drawer open={historyOpen} onClose={() => setHistoryOpen(false)} title={<div className="font-semibold">Change history</div>}>
        <div className="p-5">
          <p className="text-sm text-muted">Every enable, disable, removal and restore Orbit makes on this device is journaled in this browser, so you can roll everything back in one click.</p>
          <Button className="mt-4 w-full" variant="primary" icon={<RotateCcw className="size-4" />} onClick={undoAll} disabled={!journal.length}>
            Restore everything Orbit changed
          </Button>
          <div className="mt-5 space-y-1">
            {!journal.length && <div className="py-8 text-center text-sm text-faint">No changes yet</div>}
            {[...journal].reverse().map((j, i) => (
              <div key={i} className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-panel-2">
                <Badge tone={j.action === "uninstall" ? "rose" : j.action === "disable" ? "amber" : "emerald"}>{j.action}</Badge>
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{j.pkg}</span>
                <span className="text-xs text-faint">{new Date(j.at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      </Drawer>
    </div>
  );
}

export function AppIcon({ name, label, dim, size = 36 }: { name: string; label: string; dim?: boolean; size?: number }) {
  const h = hashHue(name);
  return (
    <div
      className={cx("grid shrink-0 place-items-center rounded-[11px] text-[13px] font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/.25)]", dim && "opacity-40 grayscale")}
      style={{ width: size, height: size, background: `linear-gradient(135deg, hsl(${h} 72% 60%), hsl(${(h + 45) % 360} 70% 42%))` }}
      aria-hidden
    >
      {label.replace(/[^A-Za-z0-9]/g, "").slice(0, 2) || <Package className="size-4" />}
    </div>
  );
}

function AppDrawer({ row, onClose, onAction }: { row: Row | null; onClose: () => void; onAction: (r: Row, a: PackageAction) => void }) {
  const s = useActive();
  const [d, setD] = useState<PackageDetails | null>(null);
  useEffect(() => {
    setD(null);
    if (row && s) void s.client.packageDetails(row.name).then(setD).catch(() => {});
  }, [row, s]);
  return (
    <Drawer
      open={!!row}
      onClose={onClose}
      title={
        row && (
          <div className="flex items-center gap-3">
            <AppIcon name={row.name} label={row.label} size={40} />
            <div className="min-w-0">
              <div className="truncate font-semibold">{row.label}</div>
              <div className="truncate font-mono text-xs text-faint">{row.name}</div>
            </div>
          </div>
        )
      }
    >
      {row && (
        <div className="space-y-5 p-5">
          <div className="rounded-xl border border-line bg-panel-2 p-4">
            <div className="flex items-center gap-2">
              <Badge tone={TIER_META[row.tier].tone as Tone} dot>
                {TIER_META[row.tier].label}
              </Badge>
              {row.vendor && <Badge>{row.vendor}</Badge>}
              <Badge tone={row.system ? "neutral" : "info"}>{row.system ? "System" : "User"}</Badge>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-muted">{row.note}</p>
            {row.tier === "unsafe" && (
              <p className="mt-2 flex items-center gap-2 text-xs text-bad">
                <ShieldAlert className="size-3.5" /> Removal is blocked to protect your device.
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button icon={<Play className="size-3.5" />} onClick={() => onAction(row, "launch")} disabled={!row.installed || !row.enabled}>
              Launch
            </Button>
            <Button icon={<Square className="size-3.5" />} onClick={() => onAction(row, "force-stop")}>
              Force stop
            </Button>
            {row.enabled ? (
              <Button icon={<CircleSlash className="size-3.5" />} onClick={() => onAction(row, "disable")} disabled={row.tier === "unsafe" || !row.installed}>
                Disable
              </Button>
            ) : (
              <Button icon={<Play className="size-3.5" />} onClick={() => onAction(row, "enable")}>
                Enable
              </Button>
            )}
            <Button icon={<Eraser className="size-3.5" />} onClick={() => onAction(row, "clear-data")} disabled={row.tier === "unsafe"}>
              Clear data
            </Button>
            {row.installed ? (
              <Button variant="danger" className="col-span-2" icon={<Trash2 className="size-3.5" />} onClick={() => onAction(row, "uninstall")} disabled={row.tier === "unsafe"}>
                {row.system ? "Remove for user 0" : "Uninstall"}
              </Button>
            ) : (
              <Button variant="primary" className="col-span-2" icon={<RotateCcw className="size-3.5" />} onClick={() => onAction(row, "restore")}>
                Restore
              </Button>
            )}
          </div>
          <div>
            <div className="mb-2 text-xs font-medium tracking-wide text-faint uppercase">Package</div>
            <dl className="divide-y divide-line rounded-xl border border-line text-sm">
              {(
                [
                  ["Version", d ? `${d.versionName} (${d.versionCode})` : null],
                  ["Target / min SDK", d ? `${d.targetSdk} / ${d.minSdk}` : null],
                  ["Installer", d?.installer ?? null],
                  ["First installed", d?.firstInstall ?? null],
                  ["Last updated", d?.lastUpdate ?? null],
                  ["UID", row.uid ? String(row.uid) : "—"],
                  ["APK path", row.path],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="flex gap-3 px-3.5 py-2.5">
                  <dt className="w-32 shrink-0 text-muted">{k}</dt>
                  <dd className="min-w-0 flex-1 font-mono text-[12px] break-all">{v ?? <Skeleton className="h-4 w-24" />}</dd>
                </div>
              ))}
            </dl>
          </div>
          <SaveApk row={row} version={d?.versionName} />
          <PermissionsPanel name={row.name} />
        </div>
      )}
    </Drawer>
  );
}

/* ---------------------------------------------------------------- APK backup */
function SaveApk({ row, version }: { row: Row; version?: string }) {
  const s = useActive();
  const [files, setFiles] = useState<{ name: string; path: string; size: number }[] | null>(null);
  useEffect(() => {
    setFiles(null);
    if (s) void s.client.apkFiles(row.name).then(setFiles).catch(() => setFiles([]));
  }, [row.name, s]);
  const total = files?.reduce((a, f) => a + f.size, 0) ?? 0;
  const save = async () => {
    if (!s || !files?.length) return;
    const base = `${row.name}${version ? `-${version}` : ""}`;
    await withToast(
      `Extracting ${row.label}…`,
      async (p) => {
        const parts: { name: string; data: Uint8Array }[] = [];
        let done = 0;
        for (const f of files) {
          const blob = await s.client.pull(f.path, (x) => p((done + x.sent) / Math.max(1, total)));
          done += f.size;
          parts.push({ name: f.name, data: new Uint8Array(await blob.arrayBuffer()) });
        }
        if (parts.length === 1) download(new Blob([parts[0].data as BlobPart], { type: "application/vnd.android.package-archive" }), `${base}.apk`);
        else {
          const { packApks } = await import("@/device/bundles");
          download(await packApks(parts), `${base}.apks`);
        }
      },
      files.length > 1 ? `Saved ${base}.apks (${files.length} splits)` : `Saved ${base}.apk`,
    );
  };
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 p-3.5">
      <Download className="size-4 shrink-0 text-accent" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">Back up the APK</div>
        <div className="text-xs text-faint">{files === null ? "Locating files…" : files.length ? `${files.length > 1 ? `${files.length} split APKs → .apks bundle` : "Single APK"} · ${formatBytes(total)}` : "Not available"}</div>
      </div>
      <Button size="sm" onClick={save} disabled={!files?.length}>
        Save
      </Button>
    </div>
  );
}

/* ---------------------------------------------------------------- permissions */
function PermissionsPanel({ name }: { name: string }) {
  const s = useActive();
  const [perms, setPerms] = useState<PermissionState[] | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    setPerms(null);
    if (s) void s.client.permissions(name).then(setPerms).catch(() => setPerms([]));
  }, [name, s]);
  const runtime = perms?.filter((p) => p.runtime) ?? [];
  const install = perms?.filter((p) => !p.runtime) ?? [];
  const short = (p: string) => p.replace(/^android\.permission\./, "").replace(/^com\.google\.android\./, "g.").replace(/_/g, " ").toLowerCase();
  const toggle = async (p: PermissionState, grant: boolean) => {
    if (!s) return;
    setPending(p.name);
    try {
      await s.client.setPermission(name, p.name, grant);
      setPerms((all) => all?.map((x) => (x.name === p.name ? { ...x, granted: grant } : x)) ?? null);
      toast({ tone: "success", title: `${grant ? "Granted" : "Revoked"} ${short(p.name)}` });
    } catch (e) {
      toast({ tone: "error", title: "Permission change failed", body: e instanceof Error ? e.message : String(e) });
    } finally {
      setPending(null);
    }
  };
  return (
    <div>
      <div className="mb-2 flex items-center text-xs font-medium tracking-wide text-faint uppercase">
        Runtime permissions {perms && `· ${runtime.filter((p) => p.granted).length}/${runtime.length} granted`}
      </div>
      {!perms ? (
        <Skeleton className="h-24 w-full" />
      ) : runtime.length === 0 ? (
        <div className="rounded-xl border border-line px-3.5 py-3 text-sm text-faint">This app requests no runtime permissions.</div>
      ) : (
        <div className="divide-y divide-line rounded-xl border border-line">
          {runtime.map((p) => (
            <label key={p.name} className="flex items-center gap-3 px-3.5 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm capitalize">{short(p.name)}</span>
                <span className="block truncate font-mono text-[10.5px] text-faint">{p.name}</span>
              </span>
              {pending === p.name ? <span className="size-4 rounded-full border-2 border-line-2 border-t-[var(--a)] spinner" /> : <Switch checked={p.granted} onChange={(v) => toggle(p, v)} label={`${short(p.name)} permission`} />}
            </label>
          ))}
        </div>
      )}
      {install.length > 0 && (
        <>
          <div className="mt-4 mb-2 text-xs font-medium tracking-wide text-faint uppercase">Install-time · {install.length}</div>
          <div className="flex flex-wrap gap-1.5">
            {install.map((p) => (
              <span key={p.name} className="rounded-md border border-line bg-panel-2 px-2 py-1 font-mono text-[11px] text-muted" title={p.name}>
                {p.name.replace(/^android\.permission\./, "")}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
