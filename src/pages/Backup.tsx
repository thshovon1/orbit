import {
  AlertTriangle,
  ArchiveRestore,
  Boxes,
  Check,
  CheckCircle2,
  Circle,
  FileArchive,
  FolderOpen,
  FolderPlus,
  HardDriveDownload,
  MinusCircle,
  Package,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast, useActive } from "@/app/store";
import {
  backupFileName,
  createBackup,
  diffSettings,
  isAbort,
  normalizePath,
  readBackup,
  restoreBackup,
  walkFolder,
  type BackupStep,
  type LoadedBackup,
  type ManifestItem,
  type Namespace,
  type RestoreResult,
} from "@/device/backup";
import { knowledgeOf } from "@/device/knowledge";
import type { AppPackage, DeviceClient, DeviceInfo, SystemSetting } from "@/device/types";
import { Badge, Button, Card, CardHeader, confirmDialog, cx, download, Empty, formatBytes, Input, ProgressBar, SearchInput, Segmented, Skeleton, Spinner, Switch } from "@/ui/kit";
import { ProfilesPanel } from "./ProfilesPanel";

type Tab = "backup" | "restore" | "profiles";

export default function Backup() {
  const s = useActive();
  const [tab, setTab] = useState<Tab>("backup");
  const [seen, setSeen] = useState<Set<Tab>>(new Set(["backup"]));
  if (!s) return null;
  const pick = (t: Tab) => (setTab(t), setSeen((cur) => new Set(cur).add(t)));
  return (
    <div className="mx-auto flex max-w-[1250px] flex-col gap-4 px-4 pb-24 md:px-6 md:pb-6">
      <Segmented
        value={tab}
        onChange={pick}
        className="self-start"
        options={[
          { value: "backup", label: "Back up" },
          { value: "restore", label: "Restore" },
          { value: "profiles", label: "Profiles" },
        ]}
      />
      {/* Tabs stay mounted so a running backup or restore keeps its progress when you look elsewhere. */}
      <div className={cx(tab !== "backup" && "hidden")}>
        <BackupTab key={s.client.id} client={s.client} info={s.info} />
      </div>
      {seen.has("restore") && (
        <div className={cx(tab !== "restore" && "hidden")}>
          <RestoreTab key={s.client.id} client={s.client} info={s.info} />
        </div>
      )}
      {seen.has("profiles") && (
        <div className={cx(tab !== "profiles" && "hidden")}>
          <ProfilesPanel />
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- shared bits */

function Check2({ checked, onChange, label, disabled, partial }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; partial?: boolean }) {
  return (
    <button
      role="checkbox"
      aria-checked={partial ? "mixed" : checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "grid size-[18px] shrink-0 place-items-center rounded-md border transition-colors disabled:opacity-40",
        checked || partial ? "border-transparent bg-accent-grad text-accent-fg" : "border-line-2 hover:border-[var(--a)]",
      )}
    >
      {checked ? <Check className="size-3" strokeWidth={3} /> : partial ? <span className="h-0.5 w-2 rounded bg-current" /> : null}
    </button>
  );
}

function OptionRow({
  checked,
  onChange,
  title,
  sub,
  icon,
  right,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  sub?: ReactNode;
  icon?: ReactNode;
  right?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className={cx("flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors", checked ? "bg-[color-mix(in_oklab,var(--a)_8%,transparent)]" : "hover:bg-panel-2")}>
      <Check2 checked={checked} onChange={onChange} label={title} disabled={disabled} />
      {icon && <span className="text-faint [&_svg]:size-4">{icon}</span>}
      <button className="min-w-0 flex-1 text-left" onClick={() => !disabled && onChange(!checked)} tabIndex={-1}>
        <div className="truncate text-sm font-medium">{title}</div>
        {sub && <div className="truncate text-xs text-muted">{sub}</div>}
      </button>
      {right}
    </div>
  );
}

const STATUS_ICON: Record<BackupStep["status"] | RestoreResult["status"], ReactNode> = {
  pending: <Circle className="size-4 text-faint" />,
  running: <Spinner className="size-4 !text-accent" />,
  done: <CheckCircle2 className="size-4 text-ok" />,
  ok: <CheckCircle2 className="size-4 text-ok" />,
  failed: <XCircle className="size-4 text-bad" />,
  skipped: <MinusCircle className="size-4 text-faint" />,
};

function StatusList({
  rows,
}: {
  rows: {
    id: string;
    label: string;
    status: keyof typeof STATUS_ICON;
    detail?: string;
  }[];
}) {
  return (
    <div className="max-h-[420px] space-y-0.5 overflow-y-auto px-3 pb-4" data-testid="status-list">
      {rows.map((r) => (
        <div key={r.id} className="flex items-start gap-3 rounded-xl px-2 py-1.5 hover:bg-panel-2" data-status={r.status}>
          <span className="mt-0.5">{STATUS_ICON[r.status]}</span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm">{r.label}</div>
            {r.detail && <div className={cx("text-xs break-words", r.status === "failed" ? "text-bad" : "text-muted")}>{r.detail}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

const plural = (n: number, w: string) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;

/* ---------------------------------------------------------------- back up */

const PRESET_FOLDERS = ["DCIM", "Pictures", "Download", "Documents"].map((f) => `/sdcard/${f}`);
type FolderScan = { state: "loading" } | { state: "ok"; files: number; bytes: number } | { state: "error"; error: string };

interface Run {
  steps: BackupStep[];
  overall: number;
  phase: "running" | "done" | "failed" | "cancelled";
  error?: string;
  size?: number;
  name?: string;
  startedAt: number;
}

function BackupTab({ client, info }: { client: DeviceClient; info: DeviceInfo | null }) {
  const [pkgs, setPkgs] = useState<AppPackage[] | null>(null);
  const [apkSize, setApkSize] = useState<Record<string, number>>({});
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const [apps, setApps] = useState<Set<string>>(new Set());
  const [states, setStates] = useState(true);
  const [settings, setSettings] = useState(true);
  const [folders, setFolders] = useState<string[]>([]);
  const [custom, setCustom] = useState<string[]>([]);
  const [customDraft, setCustomDraft] = useState("");
  const [scan, setScan] = useState<Record<string, FolderScan>>({});
  const [run, setRun] = useState<Run | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let live = true;
    client.packages().then(
      async (all) => {
        if (!live) return;
        const user = all.filter((p) => !p.system && p.installed).sort((a, b) => knowledgeOf(a.name, false).label.localeCompare(knowledgeOf(b.name, false).label));
        setPkgs(user);
        // APK sizes for the estimate, a few at a time
        const queue = [...user];
        const worker = async () => {
          for (let p = queue.shift(); p && live; p = queue.shift()) {
            const name = p.name;
            const size = await client
              .apkFiles(name)
              .then((f) => f.reduce((a, x) => a + x.size, 0))
              .catch(() => 0);
            if (live) setApkSize((cur) => ({ ...cur, [name]: size }));
          }
        };
        await Promise.all([worker(), worker(), worker()]);
      },
      (e) => {
        if (!live) return;
        setPkgs([]);
        toast({ tone: "error", title: "Couldn't list apps", body: String(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [client]);

  const measure = useCallback(
    (path: string) => {
      setScan((cur) => ({ ...cur, [path]: { state: "loading" } }));
      walkFolder(client, path).then(
        (files) =>
          setScan((cur) => ({
            ...cur,
            [path]: {
              state: "ok",
              files: files.length,
              bytes: files.reduce((a, f) => a + f.size, 0),
            },
          })),
        (e) =>
          setScan((cur) => ({
            ...cur,
            [path]: {
              state: "error",
              error: /no such|not a dir/i.test(String(e)) ? "Folder not found" : String(e instanceof Error ? e.message : e),
            },
          })),
      );
    },
    [client],
  );

  const toggleFolder = (path: string, on: boolean) => {
    setFolders((cur) => (on ? [...cur.filter((x) => x !== path), path] : cur.filter((x) => x !== path)));
    if (on && !scan[path]) measure(path);
  };

  const addCustom = () => {
    const raw = customDraft.trim();
    if (!raw.startsWith("/"))
      return toast({
        tone: "warn",
        title: "Use an absolute path",
        body: "For example /sdcard/Music or /sdcard/WhatsApp/Media",
      });
    const path = normalizePath(raw);
    if (path === "/")
      return toast({
        tone: "warn",
        title: "Pick a folder, not the whole filesystem",
      });
    if (!PRESET_FOLDERS.includes(path) && !custom.includes(path)) setCustom((c) => [...c, path]);
    toggleFolder(path, true);
    setCustomDraft("");
  };

  const shown = useMemo(() => {
    const n = dq.trim().toLowerCase();
    return (pkgs ?? []).filter((p) => !n || p.name.toLowerCase().includes(n) || knowledgeOf(p.name, false).label.toLowerCase().includes(n));
  }, [pkgs, dq]);
  const allShownOn = shown.length > 0 && shown.every((p) => apps.has(p.name));
  const someShownOn = shown.some((p) => apps.has(p.name));

  const estimate = useMemo(() => {
    let bytes = 0;
    let unknown = false;
    for (const a of apps) {
      if (apkSize[a] === undefined) unknown = true;
      bytes += apkSize[a] ?? 0;
    }
    let files = 0;
    for (const f of folders) {
      const sc = scan[f];
      if (sc?.state === "ok") {
        bytes += sc.bytes;
        files += sc.files;
      } else if (sc?.state === "loading") unknown = true;
    }
    return { bytes, files, unknown };
  }, [apps, apkSize, folders, scan]);

  const nothing = !apps.size && !states && !settings && !folders.length;
  const running = run?.phase === "running";

  const start = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    const startedAt = Date.now();
    setRun({ steps: [], overall: 0, phase: "running", startedAt });
    try {
      const di = info ?? (await client.info());
      const blob = await createBackup(
        client,
        di,
        { apps: [...apps], appStates: states, settings, folders },
        (steps, overall) => setRun((r) => (r && r.phase === "running" ? { ...r, steps, overall } : r)),
        ac.signal,
      );
      const name = backupFileName(di);
      download(blob, name);
      setRun((r) => r && { ...r, phase: "done", overall: 1, size: blob.size, name });
      toast({
        tone: "success",
        title: "Backup saved",
        body: `${name} · ${formatBytes(blob.size)}`,
      });
    } catch (e) {
      if (isAbort(e)) {
        setRun((r) => r && { ...r, phase: "cancelled" });
        toast({
          tone: "info",
          title: "Backup cancelled",
          body: "Nothing was saved.",
        });
      } else {
        const msg = e instanceof Error ? e.message : String(e);
        setRun((r) => r && { ...r, phase: "failed", error: msg });
        toast({ tone: "error", title: "Backup failed", body: msg });
      }
    } finally {
      abortRef.current = null;
    }
  };

  const failedSteps = run?.steps.filter((s) => s.status === "failed").length ?? 0;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <Card className="flex min-h-[420px] flex-col overflow-hidden">
        <CardHeader
          icon={<Boxes />}
          title="Apps"
          subtitle={pkgs ? `${apps.size} of ${plural(pkgs.length, "user app")} selected · APKs only, app data stays on the phone` : "Reading installed apps…"}
        />
        <div className="flex items-center gap-2 px-5 pb-3">
          <Check2
            checked={allShownOn}
            partial={!allShownOn && someShownOn}
            label="Select all apps"
            disabled={!shown.length || running}
            onChange={(on) =>
              setApps((cur) => {
                const n = new Set(cur);
                for (const p of shown)
                  if (on) n.add(p.name);
                  else n.delete(p.name);
                return n;
              })
            }
          />
          <span className="text-xs text-muted">All</span>
          <SearchInput value={q} onChange={setQ} placeholder="Search apps" className="ml-2 flex-1" />
        </div>
        {/* On wide screens the list fills the card and scrolls, matching the height of the options column. */}
        <div className="relative min-h-0 flex-1">
          <div className="max-h-[460px] overflow-y-auto px-3 pb-4 lg:absolute lg:inset-0 lg:max-h-none">
            {!pkgs ? (
              <div className="space-y-2 px-2">
                {Array.from({ length: 7 }, (_, i) => (
                  <Skeleton key={i} className="h-11" />
                ))}
              </div>
            ) : !shown.length ? (
              <Empty icon={<Package />} title={pkgs.length ? "No apps match" : "No user apps installed"} />
            ) : (
              shown.map((p) => {
                const label = knowledgeOf(p.name, false).label;
                return (
                  <OptionRow
                    key={p.name}
                    checked={apps.has(p.name)}
                    disabled={running}
                    onChange={(on) =>
                      setApps((cur) => {
                        const n = new Set(cur);
                        if (on) n.add(p.name);
                        else n.delete(p.name);
                        return n;
                      })
                    }
                    title={label}
                    sub={<span className="font-mono">{p.name}</span>}
                    right={
                      <span className="flex items-center gap-1.5">
                        {!p.enabled && <Badge tone="amber">Disabled</Badge>}
                        <span className="tabular w-16 text-right text-xs text-faint">{apkSize[p.name] !== undefined ? formatBytes(apkSize[p.name]) : "…"}</span>
                      </span>
                    }
                  />
                );
              })
            )}
          </div>
        </div>
      </Card>

      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader icon={<SlidersHorizontal />} title="Settings and app states" subtitle="Small, and quick to back up" />
          <div className="space-y-1 px-3 pb-4">
            <OptionRow checked={states} onChange={setStates} disabled={running} title="App states" sub="Which apps are disabled or removed, so a debloat can be re-applied" />
            <OptionRow checked={settings} onChange={setSettings} disabled={running} title="Settings" sub="The global, secure and system tables" />
          </div>
        </Card>

        <Card>
          <CardHeader icon={<FolderOpen />} title="Folders" subtitle="Copied with their sub-folders from shared storage" />
          <div className="space-y-1 px-3">
            {[...PRESET_FOLDERS, ...custom].map((path) => {
              const sc = scan[path];
              const on = folders.includes(path);
              return (
                <OptionRow
                  key={path}
                  checked={on}
                  disabled={running}
                  onChange={(v) => toggleFolder(path, v)}
                  title={path.replace(/^\/sdcard\//, "")}
                  sub={<span className="font-mono">{path}</span>}
                  right={
                    <span className="flex items-center gap-1.5">
                      {sc?.state === "loading" && <Spinner className="size-3.5" />}
                      {sc?.state === "ok" && (
                        <span className="tabular text-xs text-faint">
                          {plural(sc.files, "file")} · {formatBytes(sc.bytes)}
                        </span>
                      )}
                      {sc?.state === "error" && <Badge tone="rose">{sc.error}</Badge>}
                      {custom.includes(path) && !running && (
                        <Button size="icon-sm" variant="ghost" aria-label={`Remove ${path}`} onClick={() => (toggleFolder(path, false), setCustom((c) => c.filter((x) => x !== path)))}>
                          <X className="size-3.5" />
                        </Button>
                      )}
                    </span>
                  }
                />
              );
            })}
          </div>
          <form
            className="flex gap-2 px-5 pt-2 pb-4"
            onSubmit={(e) => {
              e.preventDefault();
              addCustom();
            }}
          >
            <Input
              value={customDraft}
              onChange={(e) => setCustomDraft(e.target.value)}
              placeholder="Another folder, e.g. /sdcard/Music"
              className="flex-1"
              aria-label="Custom folder path"
              disabled={running}
            />
            <Button type="submit" size="md" icon={<FolderPlus className="size-4" />} disabled={running || !customDraft.trim()}>
              Add
            </Button>
          </form>
        </Card>

        <Card glow>
          <CardHeader
            icon={<HardDriveDownload />}
            title={
              run?.phase === "running"
                ? "Backing up…"
                : run?.phase === "done"
                  ? "Backup saved"
                  : run?.phase === "cancelled"
                    ? "Backup cancelled"
                    : run?.phase === "failed"
                      ? "Backup failed"
                      : "Back up"
            }
            subtitle={
              run?.phase === "done"
                ? `${run.name} · ${formatBytes(run.size ?? 0)}${failedSteps ? ` · ${plural(failedSteps, "item")} failed` : ""}`
                : run?.phase === "cancelled"
                  ? "Nothing was saved"
                  : run?.phase === "failed"
                    ? run.error
                    : nothing
                      ? "Choose something to back up"
                      : `About ${estimate.unknown ? "≥ " : ""}${formatBytes(estimate.bytes)} · ${plural(apps.size, "app")}${folders.length ? ` · ${plural(estimate.files, "file")}` : ""}${settings ? " · settings" : ""}`
            }
            actions={
              running ? (
                <Button variant="danger" icon={<X className="size-4" />} onClick={() => abortRef.current?.abort()}>
                  Cancel
                </Button>
              ) : (
                <Button variant="primary" icon={<FileArchive className="size-4" />} disabled={nothing} onClick={() => void start()}>
                  {run ? "Back up again" : "Back up now"}
                </Button>
              )
            }
          />
          {run && (
            <>
              <div className="flex items-center gap-3 px-5 pb-3">
                <ProgressBar value={run.overall} className="flex-1" tone={run.phase === "failed" ? "bad" : run.phase === "cancelled" ? "warn" : run.phase === "done" ? "ok" : "accent"} />
                <span className="tabular w-10 text-right text-xs text-muted">{Math.round(run.overall * 100)}%</span>
              </div>
              <StatusList rows={run.steps} />
            </>
          )}
          {!run && (
            <p className="px-5 pb-4 text-xs leading-relaxed text-muted">
              Saves one <span className="font-mono">.orbitbackup</span> file to your computer. Android doesn't let ADB read app data, so apps come back as fresh installs. Sizes are estimates before
              compression.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- restore */

interface Restoring {
  done: number;
  total: number;
  label: string;
  results: RestoreResult[];
  finished: boolean;
}

function RestoreTab({ client, info }: { client: DeviceClient; info: DeviceInfo | null }) {
  const [backup, setBackup] = useState<LoadedBackup | null>(null);
  const [opening, setOpening] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [diff, setDiff] = useState<Record<Namespace, SystemSetting[]> | null>(null);
  const [selApps, setSelApps] = useState<Set<string>>(new Set());
  const [reinstall, setReinstall] = useState(false);
  const [selStates, setSelStates] = useState(true);
  const [selNs, setSelNs] = useState<Set<Namespace>>(new Set());
  const [selFolders, setSelFolders] = useState<Set<string>>(new Set());
  const [restoring, setRestoring] = useState<Restoring | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const appItems = useMemo(() => (backup?.manifest.items ?? []).filter((i): i is Extract<ManifestItem, { kind: "app" }> => i.kind === "app"), [backup]);
  const folderItems = useMemo(() => (backup?.manifest.items ?? []).filter((i): i is Extract<ManifestItem, { kind: "folder" }> => i.kind === "folder"), [backup]);
  const stateItem = backup?.manifest.items.find((i): i is Extract<ManifestItem, { kind: "app-states" }> => i.kind === "app-states");
  const nsItems = useMemo(() => (backup?.manifest.items ?? []).filter((i): i is Extract<ManifestItem, { kind: "settings" }> => i.kind === "settings"), [backup]);

  const refreshDiff = useCallback(
    (b: LoadedBackup) => {
      setDiff(null);
      if (!b.settings.length) return;
      diffSettings(client, b).then(
        (d) => {
          setDiff(d);
          setSelNs(new Set((Object.keys(d) as Namespace[]).filter((ns) => d[ns].length)));
        },
        (e) =>
          toast({
            tone: "error",
            title: "Couldn't read this phone's settings",
            body: String(e),
          }),
      );
    },
    [client],
  );

  const open = async (file: File | undefined) => {
    if (!file) return;
    setOpening(true);
    try {
      const b = await readBackup(file);
      setBackup(b);
      setRestoring(null);
      setSelApps(new Set(b.manifest.items.flatMap((i) => (i.kind === "app" ? [i.pkg] : []))));
      setSelFolders(new Set(b.manifest.items.flatMap((i) => (i.kind === "folder" ? [i.path] : []))));
      setSelStates(b.manifest.items.some((i) => i.kind === "app-states"));
      setSelNs(new Set());
      refreshDiff(b);
    } catch (e) {
      toast({
        tone: "error",
        title: "Couldn't open backup",
        body: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setOpening(false);
    }
  };

  const nothing = !selApps.size && !(selStates && stateItem) && !selNs.size && !selFolders.size;
  const busy = !!restoring && !restoring.finished;

  const start = async () => {
    if (!backup) return;
    const sensitive = (["global", "secure"] as const).filter((ns) => selNs.has(ns) && (diff?.[ns].length ?? 0) > 0);
    if (sensitive.length) {
      const keys = sensitive.flatMap((ns) => diff![ns].map((r) => `${ns}/${r.key}`));
      const ok = await confirmDialog({
        title: `Change ${plural(keys.length, sensitive.length === 2 ? "global and secure setting" : `${sensitive[0]} setting`)}?`,
        body: (
          <>
            Only values that differ from this phone are written:{" "}
            <span className="font-mono text-[12px]">
              {keys.slice(0, 6).join(", ")}
              {keys.length > 6 ? `, +${keys.length - 6} more` : ""}
            </span>
            . Wrong values in these tables can break features until they're changed back. Device-specific keys such as android_id and USB debugging are never copied.
          </>
        ),
        confirm: "Restore",
      });
      if (!ok) return;
    }
    setRestoring({
      done: 0,
      total: 1,
      label: "Starting",
      results: [],
      finished: false,
    });
    try {
      const results = await restoreBackup(
        client,
        backup,
        {
          apps: [...selApps],
          reinstall,
          appStates: selStates && !!stateItem,
          settings: [...selNs],
          folders: [...selFolders],
        },
        (done, total, label, results) => setRestoring({ done, total, label, results, finished: false }),
      );
      setRestoring((r) => ({
        done: r?.total ?? 1,
        total: r?.total ?? 1,
        label: "Finished",
        results,
        finished: true,
      }));
      const failed = results.filter((r) => r.status === "failed").length;
      toast({
        tone: failed ? "warn" : "success",
        title: failed ? `Restore finished with ${plural(failed, "failure")}` : "Restore finished",
      });
    } catch (e) {
      setRestoring((r) => ({
        done: r?.done ?? 0,
        total: r?.total ?? 1,
        label: "Stopped",
        results: [
          ...(r?.results ?? []),
          {
            id: "error",
            label: "Restore stopped",
            status: "failed",
            detail: e instanceof Error ? e.message : String(e),
          },
        ],
        finished: true,
      }));
      toast({
        tone: "error",
        title: "Restore failed",
        body: e instanceof Error ? e.message : String(e),
      });
    }
    refreshDiff(backup);
  };

  const fileInput = <input ref={fileRef} type="file" accept=".orbitbackup,.zip" hidden aria-label="Backup file" onChange={(e) => (void open(e.target.files?.[0]), (e.target.value = ""))} />;
  const dropProps = {
    onDragOver: (e: React.DragEvent) => (e.preventDefault(), setDragging(true)),
    onDragLeave: () => setDragging(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      void open(e.dataTransfer.files[0]);
    },
  };

  if (!backup)
    return (
      <Card {...dropProps} className={cx("transition-colors", dragging && "ring-2 ring-[var(--a)]")} data-testid="restore-drop">
        {fileInput}
        <Empty
          icon={opening ? <Spinner className="size-6" /> : <ArchiveRestore />}
          title={opening ? "Reading backup…" : "Open a backup"}
          body={
            <>
              Drop an <span className="font-mono">.orbitbackup</span> file here, or pick one. You choose what to restore before anything changes on the phone.
            </>
          }
          action={
            <Button variant="primary" icon={<Upload className="size-4" />} onClick={() => fileRef.current?.click()} loading={opening}>
              Open backup
            </Button>
          }
        />
      </Card>
    );

  const m = backup.manifest;
  const sameDevice = !!info && m.device.serial === (info.serial || client.serial);
  const counts = restoring?.finished
    ? {
        ok: 0,
        skipped: 0,
        failed: 0,
        ...Object.fromEntries((["ok", "skipped", "failed"] as const).map((k) => [k, restoring.results.filter((r) => r.status === k).length])),
      }
    : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]" {...dropProps}>
      {fileInput}
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader
            icon={<Smartphone />}
            title={m.device.marketName || m.device.model}
            subtitle={`${m.device.model} · Android ${m.device.androidVersion} (API ${m.device.sdk})`}
            actions={
              <Button size="sm" variant="ghost" icon={<Upload className="size-3.5" />} onClick={() => fileRef.current?.click()} disabled={busy}>
                Open another
              </Button>
            }
          />
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 px-5 pb-4 text-sm">
            <dt className="text-muted">File</dt>
            <dd className="truncate font-mono text-[12.5px]" title={backup.fileName}>
              {backup.fileName}
            </dd>
            <dt className="text-muted">Created</dt>
            <dd>{new Date(m.createdAt).toLocaleString()}</dd>
            <dt className="text-muted">Size</dt>
            <dd className="tabular">{formatBytes(backup.size)}</dd>
            <dt className="text-muted">Contents</dt>
            <dd>
              {[
                appItems.length && plural(appItems.length, "app"),
                stateItem && "app states",
                nsItems.length && "settings",
                folderItems.length &&
                  plural(
                    folderItems.reduce((a, f) => a + f.files.length, 0),
                    "file",
                  ),
              ]
                .filter(Boolean)
                .join(" · ") || "Empty"}
            </dd>
            <dt className="text-muted">Made with</dt>
            <dd>Orbit {m.orbitVersion}</dd>
          </dl>
          {info && !sameDevice && (
            <div className="mx-5 mb-4 flex items-start gap-2 rounded-xl border border-line bg-panel-2 px-3 py-2 text-xs text-muted">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" />
              <span>
                This backup is from another phone ({m.device.serial}). Restoring to {info.marketName} ({info.serial || client.serial}). Apps built for a different CPU or newer Android may not install.
              </span>
            </div>
          )}
        </Card>

        <Card glow>
          <CardHeader
            icon={<RotateCcw />}
            title={busy ? "Restoring…" : restoring?.finished ? "Restore finished" : "Restore"}
            subtitle={
              busy
                ? restoring!.label
                : counts
                  ? `${counts.ok} done · ${counts.skipped} skipped · ${counts.failed} failed`
                  : nothing
                    ? "Choose something to restore"
                    : "Nothing changes until you press Restore"
            }
            actions={
              <Button variant="primary" icon={<ArchiveRestore className="size-4" />} disabled={nothing || busy} loading={busy} onClick={() => void start()}>
                Restore selected
              </Button>
            }
          />
          {restoring && (
            <>
              <div className="flex items-center gap-3 px-5 pb-3">
                <ProgressBar value={restoring.total ? restoring.done / restoring.total : 0} className="flex-1" tone={counts ? (counts.failed ? "warn" : "ok") : "accent"} />
                <span className="tabular text-xs text-muted">
                  {restoring.done}/{restoring.total}
                </span>
              </div>
              {counts && (
                <div className="flex gap-1.5 px-5 pb-2" data-testid="restore-summary">
                  <Badge tone="emerald">{counts.ok} ok</Badge>
                  <Badge tone="slate">{counts.skipped} skipped</Badge>
                  <Badge tone={counts.failed ? "rose" : "slate"}>{counts.failed} failed</Badge>
                </div>
              )}
              <StatusList rows={restoring.results} />
            </>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader icon={<FileArchive />} title="What to restore" subtitle="Everything is selected; untick what you don't want" />
        <div className="max-h-[calc(100vh-240px)] space-y-4 overflow-y-auto px-3 pb-4">
          {appItems.length > 0 && (
            <Section
              title={`Apps · ${selApps.size} of ${appItems.length}`}
              all={selApps.size === appItems.length}
              some={selApps.size > 0}
              onAll={(on) => setSelApps(new Set(on ? appItems.map((a) => a.pkg) : []))}
              disabled={busy}
              extra={
                <label className="flex items-center gap-2 text-xs text-muted">
                  Reinstall apps already on the phone
                  <Switch checked={reinstall} onChange={setReinstall} label="Reinstall apps already on the phone" disabled={busy} />
                </label>
              }
            >
              {appItems.map((a) => (
                <OptionRow
                  key={a.pkg}
                  checked={selApps.has(a.pkg)}
                  disabled={busy}
                  onChange={(on) =>
                    setSelApps((cur) => {
                      const n = new Set(cur);
                      if (on) n.add(a.pkg);
                      else n.delete(a.pkg);
                      return n;
                    })
                  }
                  title={a.label}
                  sub={
                    <span className="font-mono">
                      {a.pkg}
                      {a.version ? ` · ${a.version}` : ""}
                    </span>
                  }
                  right={
                    <span className="flex items-center gap-1.5">
                      {a.apks.length > 1 && <Badge tone="info">{a.apks.length} splits</Badge>}
                      <span className="tabular w-16 text-right text-xs text-faint">{formatBytes(a.bytes)}</span>
                    </span>
                  }
                />
              ))}
            </Section>
          )}

          {(stateItem || nsItems.length > 0) && (
            <Section title="Settings and app states">
              {stateItem && (
                <OptionRow
                  checked={selStates}
                  onChange={setSelStates}
                  disabled={busy}
                  title="App states"
                  sub={`Disable ${plural(stateItem.disabled, "app")} and remove ${plural(stateItem.removed, "system app")} again (core packages are left alone)`}
                />
              )}
              {nsItems.map((n) => {
                const d = diff?.[n.namespace];
                return (
                  <OptionRow
                    key={n.namespace}
                    checked={selNs.has(n.namespace)}
                    disabled={busy || !d?.length}
                    onChange={(on) =>
                      setSelNs((cur) => {
                        const s = new Set(cur);
                        if (on) s.add(n.namespace);
                        else s.delete(n.namespace);
                        return s;
                      })
                    }
                    title={`${n.namespace[0].toUpperCase()}${n.namespace.slice(1)} settings`}
                    sub={
                      !d
                        ? "Comparing with this phone…"
                        : d.length
                          ? `${plural(d.length, "value")} differ from this phone: ${d
                              .slice(0, 3)
                              .map((r) => r.key)
                              .join(", ")}${d.length > 3 ? "…" : ""}`
                          : `All ${n.count} match this phone`
                    }
                    right={n.namespace !== "system" && d?.length ? <Badge tone={n.namespace === "secure" ? "amber" : "info"}>Asks first</Badge> : undefined}
                  />
                );
              })}
            </Section>
          )}

          {folderItems.length > 0 && (
            <Section
              title="Files"
              all={selFolders.size === folderItems.length}
              some={selFolders.size > 0}
              onAll={(on) => setSelFolders(new Set(on ? folderItems.map((f) => f.path) : []))}
              disabled={busy}
            >
              {folderItems.map((f) => (
                <OptionRow
                  key={f.path}
                  checked={selFolders.has(f.path)}
                  disabled={busy}
                  onChange={(on) =>
                    setSelFolders((cur) => {
                      const n = new Set(cur);
                      if (on) n.add(f.path);
                      else n.delete(f.path);
                      return n;
                    })
                  }
                  icon={<FolderOpen />}
                  title={f.path}
                  sub={`${plural(f.files.length, "file")} · ${formatBytes(f.bytes)} · copied back to the same path, replacing files with the same name`}
                />
              ))}
            </Section>
          )}
        </div>
      </Card>
    </div>
  );
}

function Section({
  title,
  children,
  all,
  some,
  onAll,
  disabled,
  extra,
}: {
  title: string;
  children: ReactNode;
  all?: boolean;
  some?: boolean;
  onAll?: (on: boolean) => void;
  disabled?: boolean;
  extra?: ReactNode;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 px-2.5 pb-1.5">
        {onAll && <Check2 checked={!!all} partial={!all && some} onChange={onAll} label={`Select all: ${title}`} disabled={disabled} />}
        <span className="text-xs font-semibold tracking-wide text-faint uppercase">{title}</span>
        {extra && <span className="ml-auto">{extra}</span>}
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}
