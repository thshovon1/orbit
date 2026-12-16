import { CircleCheck, CircleX, Copy, FileUp, History, LoaderCircle, Package, Play, Power, RadioTower, Square, Terminal, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast, useApp } from "@/app/store";
import { broadcast, describeDevice, isDestructive, type BroadcastKind, type BroadcastRun, type BroadcastTarget } from "@/pages/fleet/broadcast";
import { deviceAbis, planInstall, runInstallJob } from "@/device/install";
import type { RebootMode } from "@/device/types";
import { toastCopy } from "@/lib/util";
import { Badge, Button, Card, CardHeader, confirmDialog, cx, formatBytes, Input, ProgressBar } from "@/ui/kit";

const HISTORY_KEY = "orbit.broadcast.history";
const readHistory = (): string[] => {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
    return Array.isArray(h) ? h.filter((x) => typeof x === "string").slice(0, 10) : [];
  } catch {
    return [];
  }
};

const REBOOTS: { mode: RebootMode; label: string }[] = [
  { mode: "system", label: "System" },
  { mode: "recovery", label: "Recovery" },
  { mode: "bootloader", label: "Bootloader" },
];
const DOWNLOAD_DIR = "/sdcard/Download";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const fmtMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** Run shell commands, installs, file pushes and reboots on several connected devices at once. */
export function BroadcastPanel({ clientIds }: { clientIds: string[] }) {
  const sessions = useApp((s) => s.sessions);
  const targets = useMemo(() => clientIds.filter((id) => sessions[id]), [clientIds, sessions]);
  const [cmd, setCmd] = useState("");
  const [history, setHistory] = useState<string[]>(readHistory);
  const [run, setRun] = useState<BroadcastRun | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const installRef = useRef<HTMLInputElement>(null);
  const pushRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = !!run && !run.ended;
  const none = targets.length === 0;
  const devices = plural(targets.length, "device");

  // re-render while running so the per-device timers move
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [busy]);
  // stop waiting if the panel goes away mid-run
  useEffect(() => () => stopRef.current?.(), []);

  const start = async (kind: BroadcastKind, label: string, job: Parameters<typeof broadcast>[3], opts?: { okOnDisconnect?: string }) => {
    const ids = targets.filter((id) => useApp.getState().sessions[id]);
    if (!ids.length) return;
    await broadcast(kind, label, ids, job, setRun, (stop) => (stopRef.current = stop), opts);
    stopRef.current = null;
  };

  const runShell = async (raw = cmd) => {
    const c = raw.trim();
    if (!c) {
      toast({ tone: "warn", title: "Type a command first" });
      inputRef.current?.focus();
      return;
    }
    if (busy || none) return;
    const why = isDestructive(c);
    if (
      why &&
      !(await confirmDialog({
        title: `Run on ${devices}?`,
        body: (
          <>
            This command looks destructive ({why}). It runs on every device below at the same time and can't be undone.
            <code className="mt-3 block rounded-lg bg-panel-3 px-2.5 py-1.5 font-mono text-[12px] break-all text-fg">{c}</code>
          </>
        ),
        confirm: "Run anyway",
        danger: true,
      }))
    )
      return;
    const next = [c, ...history.filter((h) => h !== c)].slice(0, 10);
    setHistory(next);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    await start("shell", `$ ${c}`, async (client) => {
      const out = await client.shell(c);
      return out.replace(/\s+$/, "");
    });
  };

  const installAll = async (list: FileList) => {
    const files = Array.from(list);
    if (!files.length || busy) return;
    const jobs = await planInstall(files);
    const bad = jobs.filter((j) => j.kind === "invalid");
    for (const j of bad) toast({ tone: "warn", title: j.title });
    const ok = jobs.filter((j) => j.kind !== "invalid");
    if (!ok.length) return;
    const names = files.filter((f) => !bad.some((b) => b.file === f)).map((f) => f.name);
    if (
      !(await confirmDialog({
        title: `Install on ${devices}?`,
        body: (
          <>
            {names.slice(0, 5).join(", ")}
            {names.length > 5 ? ` and ${names.length - 5} more` : ""} will be installed on every connected device. Bundles get the right ABI split for each phone.
          </>
        ),
        confirm: "Install",
      }))
    )
      return;
    await start("install", `Install ${names.length > 1 ? plural(names.length, "file") : names[0]}`, async (client, progress) => {
      const abis = deviceAbis(useApp.getState().sessions[client.id]?.info);
      const lines: string[] = [];
      for (const [i, job] of ok.entries()) {
        const r = await runInstallJob(client, job, abis, (p) => progress((i + p) / ok.length));
        lines.push(`${job.kind === "split" ? plural(job.files.length, "split APK") : job.file.name}: ${r}`);
      }
      return lines.join("\n");
    });
  };

  const pushAll = async (list: FileList) => {
    const files = Array.from(list);
    if (!files.length || busy) return;
    const total = files.reduce((a, f) => a + f.size, 0);
    if (
      !(await confirmDialog({
        title: `Send ${plural(files.length, "file")} to ${devices}?`,
        body: `${files.slice(0, 5).map((f) => f.name).join(", ")}${files.length > 5 ? ` and ${files.length - 5} more` : ""} (${formatBytes(total)}) will be copied to ${DOWNLOAD_DIR} on every device. Files with the same name are replaced.`,
        confirm: "Send",
      }))
    )
      return;
    await start("push", `Send ${files.length > 1 ? plural(files.length, "file") : files[0].name} to ${DOWNLOAD_DIR}`, async (client, progress) => {
      const lines: string[] = [];
      let done = 0;
      for (const f of files) {
        await client.push(DOWNLOAD_DIR, f, (x) => progress(total ? (done + (x.sent / Math.max(1, x.total)) * f.size) / total : 1));
        done += f.size;
        lines.push(`${f.name} → ${DOWNLOAD_DIR}/${f.name} (${formatBytes(f.size)})`);
      }
      return lines.join("\n");
    });
  };

  const rebootAll = async (r: (typeof REBOOTS)[number]) => {
    if (busy || none) return;
    if (
      !(await confirmDialog({
        title: r.mode === "system" ? `Restart ${devices}?` : `Reboot ${devices} to ${r.label.toLowerCase()}?`,
        body: "Every device will disconnect from Orbit. Anything running on them is interrupted.",
        confirm: "Reboot all",
        danger: true,
      }))
    )
      return;
    await start(
      "reboot",
      `Reboot to ${r.label.toLowerCase()}`,
      async (client) => {
        await client.reboot(r.mode);
        return `Sent reboot to ${r.label.toLowerCase()}`;
      },
      { okOnDisconnect: `Rebooting to ${r.label.toLowerCase()}; device disconnected` },
    );
  };

  const report = (r: BroadcastRun) => {
    const ok = r.targets.filter((t) => t.status === "ok").length;
    const failed = r.targets.filter((t) => t.status === "failed").length;
    return [
      `Orbit broadcast · ${r.label} · ${new Date(r.started).toLocaleString()}`,
      `${plural(r.targets.length, "device")} · ${ok} ok · ${failed} failed`,
      ...r.targets.map((t) => `\n== ${t.name} (${t.serial}) · ${t.status}${t.ended ? ` · ${fmtMs(t.ended - t.started)}` : ""} ==\n${t.output || "(no output)"}`),
    ].join("\n");
  };

  const counts = run ? { ok: run.targets.filter((t) => t.status === "ok").length, failed: run.targets.filter((t) => t.status === "failed").length } : null;

  return (
    <Card>
      <CardHeader
        icon={<RadioTower />}
        title="Run on all connected devices"
        subtitle={none ? "No devices connected" : `${devices} · commands, installs, file sends and reboots run on each at the same time`}
        actions={<Badge tone={none ? "slate" : "accent"}>{plural(targets.length, "target")}</Badge>}
      />
      <div className="space-y-4 px-5 pb-5">
        {none ? (
          <div className="rounded-2xl border border-dashed border-line-2 bg-panel-2 px-4 py-3 text-sm text-muted">Connect one or more phones (USB, Wi-Fi or the demo device) and they show up here as targets.</div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {targets.map((id) => (
              <Badge key={id} tone="neutral" dot className="text-fg">
                {describeDevice(sessions[id]).name}
              </Badge>
            ))}
          </div>
        )}

        {/* shell */}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void runShell();
          }}
        >
          <Input
            ref={inputRef}
            icon={<Terminal />}
            value={cmd}
            onChange={(e) => setCmd(e.target.value)}
            placeholder="Shell command, e.g. getprop ro.product.model"
            aria-label="Shell command"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            disabled={none}
            className="min-w-0 flex-1 [&_input]:font-mono"
          />
          <Button type="submit" variant="primary" icon={<Play className="size-3.5" />} disabled={none || busy}>
            Run on all
          </Button>
        </form>

        {history.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 flex items-center gap-1.5 text-xs text-muted">
              <History className="size-3.5" /> Recent
            </span>
            {history.map((h) => (
              <button
                key={h}
                type="button"
                title="Click to reuse"
                onClick={() => {
                  setCmd(h);
                  inputRef.current?.focus();
                }}
                className="max-w-[280px] truncate rounded-lg border border-line bg-panel-2 px-2 py-0.5 font-mono text-[11.5px] text-muted hover:border-line-2 hover:text-fg"
              >
                {h}
              </button>
            ))}
            <Button
              size="icon-sm"
              variant="ghost"
              title="Clear recent commands"
              aria-label="Clear recent commands"
              onClick={() => {
                setHistory([]);
                localStorage.removeItem(HISTORY_KEY);
              }}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        )}

        {/* quick actions */}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button size="sm" icon={<Package className="size-3.5" />} disabled={none || busy} onClick={() => installRef.current?.click()}>
            Install APK or bundle
          </Button>
          <input ref={installRef} type="file" accept=".apk,.apks,.xapk,.apkm" multiple hidden data-testid="broadcast-install" onChange={(e) => {
            if (e.target.files) void installAll(e.target.files);
            e.target.value = "";
          }} />
          <Button size="sm" icon={<FileUp className="size-3.5" />} disabled={none || busy} onClick={() => pushRef.current?.click()}>
            Send files to Download
          </Button>
          <input ref={pushRef} type="file" multiple hidden data-testid="broadcast-push" onChange={(e) => {
            if (e.target.files) void pushAll(e.target.files);
            e.target.value = "";
          }} />
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1.5 text-xs text-muted">
              <Power className="size-3.5" /> Reboot all
            </span>
            {REBOOTS.map((r) => (
              <Button key={r.mode} size="sm" variant="outline" disabled={none || busy} onClick={() => void rebootAll(r)}>
                {r.label}
              </Button>
            ))}
          </div>
        </div>

        {/* results */}
        {run && (
          <div className="space-y-3 border-t border-line pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className={cx("truncate text-[13px] font-medium", run.kind === "shell" && "font-mono")} data-testid="broadcast-label">{run.label}</div>
                <div className="text-xs text-muted">
                  {busy ? `Running on ${plural(run.targets.length, "device")}…` : `${counts!.ok} ok · ${counts!.failed} failed · ${fmtMs((run.ended ?? Date.now()) - run.started)}`}
                </div>
              </div>
              {busy && (
                <Button size="sm" variant="ghost" icon={<Square className="size-3.5" />} onClick={() => stopRef.current?.()}>
                  Stop waiting
                </Button>
              )}
              <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void toastCopy(report(run), "Report")}>
                Copy all
              </Button>
              {!busy && (
                <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => setRun(null)}>
                  Clear
                </Button>
              )}
            </div>
            <div className={cx("grid gap-3", run.targets.length > 1 && "lg:grid-cols-2")}>
              {run.targets.map((t) => (
                <ResultPane key={t.id} t={t} showProgress={run.kind === "install" || run.kind === "push"} />
              ))}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

function ResultPane({ t, showProgress }: { t: BroadcastTarget; showProgress: boolean }) {
  const ms = (t.ended ?? Date.now()) - t.started;
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel-2" data-status={t.status} aria-label={`Result for ${t.name}`}>
      <div className="flex items-center gap-2 px-3 py-2">
        {t.status === "running" ? <LoaderCircle className="spinner size-4 text-accent" /> : t.status === "ok" ? <CircleCheck className="size-4 text-ok" /> : <CircleX className="size-4 text-bad" />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{t.name}</div>
          <div className="truncate font-mono text-[11px] text-faint">{t.serial}</div>
        </div>
        <Badge tone={t.status === "running" ? "accent" : t.status === "ok" ? "emerald" : "rose"}>{t.status === "running" ? "Running" : t.status === "ok" ? "OK" : "Failed"}</Badge>
        <span className="tabular w-14 text-right text-xs text-muted">{fmtMs(ms)}</span>
        <Button size="icon-sm" variant="ghost" title="Copy output" aria-label={`Copy output from ${t.name}`} disabled={!t.output} onClick={() => void toastCopy(t.output, `${t.name} output`)}>
          <Copy className="size-3.5" />
        </Button>
      </div>
      {showProgress && t.status === "running" && <ProgressBar value={t.progress ?? 0} className="mx-3 mb-2" />}
      <pre className={cx("max-h-64 min-h-[44px] overflow-auto border-t border-line px-3 py-2 font-mono text-[12px] leading-relaxed whitespace-pre-wrap break-all", t.status === "failed" ? "text-bad" : "text-fg")}>
        {t.output || (t.status === "running" ? "…" : "(no output)")}
      </pre>
    </div>
  );
}
