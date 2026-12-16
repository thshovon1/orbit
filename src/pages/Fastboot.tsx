import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Battery,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Eraser,
  FileArchive,
  FileUp,
  Lock,
  LockOpen,
  Play,
  Plug,
  Power,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Unplug,
  Usb,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { connectFastboot } from "@/app/connect";
import { toast, useActive, useApp, useFastboot } from "@/app/store";
import type { FastbootReboot, FastbootSlot } from "@/device/fastboot";
import { Badge, Button, Card, CardHeader, confirmDialog, cx, Dialog, formatBytes, ProgressBar, SearchInput, Segmented, Switch } from "@/ui/kit";

interface LogEntry {
  id: number;
  at: number;
  kind: "cmd" | "ok" | "err" | "info";
  text: string;
}
let logSeq = 0;

export default function Fastboot() {
  const client = useFastboot((s) => s.client);
  return client ? <Connected /> : <Disconnected />;
}

/* ---------------------------------------------------------------- not connected */
function Disconnected() {
  const adb = useActive();
  const [busy, setBusy] = useState(false);
  const rebootToBootloader = async () => {
    if (!adb) return;
    const ok = await confirmDialog({ title: "Reboot to bootloader?", body: `${adb.info?.marketName ?? "The device"} will restart into fastboot mode. Its ADB session here will end.`, confirm: "Reboot" });
    if (!ok) return;
    await adb.client.reboot("bootloader");
    toast({ tone: "info", title: "Rebooting to bootloader…", body: "When the bootloader screen appears, click Connect fastboot device." });
  };
  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-24 md:px-6 md:pb-6">
      <Card className="relative overflow-hidden p-8 md:p-10">
        <div className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-accent opacity-15 blur-3xl" />
        <div className="relative max-w-2xl">
          <Badge tone="accent" className="mb-4">
            <Zap className="size-3" /> Fastboot over WebUSB
          </Badge>
          <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">
            Flash, boot and unlock, <span className="text-gradient">no SDK needed</span>
          </h2>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            Flash single images or whole factory zips, switch A/B slots, boot a test image, erase partitions, lock or unlock the bootloader. Everything runs on the fastboot.js engine (the one behind GrapheneOS's web installer), right in this tab.
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <Button
              variant="primary"
              size="lg"
              loading={busy}
              icon={<Usb className="size-4" />}
              onClick={async () => {
                setBusy(true);
                await connectFastboot(false);
                setBusy(false);
              }}
            >
              Connect fastboot device
            </Button>
            <Button size="lg" icon={<Sparkles className="size-4" />} onClick={() => connectFastboot(true)}>
              Try the demo bootloader
            </Button>
            {adb && adb.client.transport !== "demo" && (
              <Button size="lg" variant="outline" icon={<Power className="size-4" />} onClick={rebootToBootloader}>
                Reboot {adb.info?.marketName ?? "device"} to bootloader
              </Button>
            )}
          </div>
        </div>
      </Card>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Step n={1} title="Enter the bootloader">
          From Android: Toolbox → Reboot → Bootloader. From power-off, most phones: <b>Power + Volume down</b>. Samsung has no fastboot (it uses Download mode).
        </Step>
        <Step n={2} title="Plug in and connect">
          Pick the device in the browser prompt. On Windows the bootloader needs a WinUSB driver.{" "}
          <button className="text-accent hover:underline" onClick={() => useApp.getState().navigate("drivers")}>
            Open driver setup →
          </button>
        </Step>
        <Step n={3} title="Flash with care">
          Unlocking wipes the phone. Flashing the wrong image can stop it booting. Keep it charged and the cable still while flashing.
        </Step>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- connected */
function Connected() {
  const fb = useFastboot((s) => s.client)!;
  const [vars, setVars] = useState<Record<string, string> | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const push = useCallback((kind: LogEntry["kind"], text: string) => setLog((l) => [...l.slice(-400), { id: ++logSeq, at: Date.now(), kind, text }]), []);

  const refresh = useCallback(async () => {
    try {
      setVars(await fb.vars());
    } catch (e) {
      push("err", `getvar failed: ${e instanceof Error ? e.message : e}`);
    }
  }, [fb, push]);
  useEffect(() => {
    push("info", `Connected to ${fb.name} (${fb.serial})`);
    void refresh();
  }, [fb, refresh, push]);

  /** Run an operation with log lines, busy state and a toast on error. */
  const op = async <T,>(label: string, fn: () => Promise<T>, done?: string, quiet = false) => {
    setBusy(label);
    push("cmd", label);
    try {
      const r = await fn();
      push("ok", done ?? (typeof r === "string" && r ? r : "OKAY"));
      return r;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      push("err", msg);
      if (!quiet) toast({ tone: "error", title: `${label} failed`, body: msg });
      return undefined;
    } finally {
      setBusy(null);
    }
  };

  const unlocked = vars?.unlocked === "yes";
  const slotCount = Number(vars?.["slot-count"] ?? 0);
  const current = vars?.["current-slot"]?.replace(/^_/, "") ?? null;
  const userspace = vars?.["is-userspace"] === "yes";

  const partitions = useMemo(() => {
    const set = new Set<string>();
    for (const k of Object.keys(vars ?? {})) {
      const m = /^(?:partition-type|has-slot):(.+)$/.exec(k);
      if (m) set.add(m[1].replace(/_(a|b)$/, ""));
    }
    return [...set].sort();
  }, [vars]);

  const reboot = async (target: FastbootReboot) => {
    const label = target ? `reboot-${target}` : "reboot";
    await op(label, () => fb.reboot(target), "Rebooting…");
    if (!target || target === "recovery") toast({ tone: "info", title: "Device is rebooting", body: "This fastboot session will end." });
  };

  return (
    <div className="mx-auto grid max-w-[1400px] gap-4 px-4 pb-24 md:px-6 md:pb-6 xl:grid-cols-[1fr_380px]">
      <div className="flex min-w-0 flex-col gap-4">
        {/* device header */}
        <Card className="p-5">
          <div className="flex flex-wrap items-start gap-4">
            <div className="grid size-12 place-items-center rounded-2xl bg-accent-grad text-accent-fg">
              <Zap className="size-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold tracking-tight">{vars?.product ?? fb.name}</h2>
                <Badge tone={userspace ? "info" : "accent"}>{userspace ? "fastbootd (userspace)" : "Bootloader"}</Badge>
                {vars && (unlocked ? <Badge tone="amber"><LockOpen className="size-3" /> Unlocked</Badge> : <Badge tone="emerald"><Lock className="size-3" /> Locked</Badge>)}
                {fb.kind === "demo" && <Badge tone="amber">Demo</Badge>}
              </div>
              <div className="mt-1 text-sm text-muted">
                {fb.name} · serial <span className="font-mono text-[13px]">{fb.serial}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={refresh}>
                Refresh
              </Button>
              <Button size="sm" variant="ghost" icon={<Unplug className="size-3.5" />} onClick={() => (fb.close(), useFastboot.getState().set(null))}>
                Disconnect
              </Button>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat icon={<Cpu />} label="Bootloader" value={vars?.["version-bootloader"] ?? "–"} />
            <Stat icon={<Plug />} label="Baseband" value={vars?.["version-baseband"] ?? "–"} />
            <Stat icon={<ArrowRightLeft />} label="Active slot" value={slotCount > 1 ? current?.toUpperCase() ?? "?" : "Non-A/B"} />
            <Stat icon={<Battery />} label="Battery" value={vars?.["battery-voltage"] ? `${(Number(vars["battery-voltage"]) / 1000).toFixed(2)} V` : vars?.["battery-soc-ok"] === "yes" ? "OK" : "–"} />
          </div>
        </Card>

        <FlashImage partitions={partitions} hasSlots={slotCount > 1} busy={!!busy} unlocked={unlocked} onFlash={(p, f, slot) => op(`flash ${p}${slot === "current" ? "" : slot === "all" ? " (both slots)" : `_${slot}`} ← ${f.name}`, () => flashWithProgress(fb.flash.bind(fb), p, f, slot), undefined, true)} onBoot={(f) => op(`boot ← ${f.name}`, () => bootWithProgress(fb.boot.bind(fb), f), "Booting the image (not flashed)", true)} />

        <FactoryZip busy={!!busy} unlocked={unlocked} onRun={(zip, wipe, setStep, onReconnect) => op(`update ${zip.name}${wipe ? " -w" : ""}`, () => fb.flashFactoryZip(zip, wipe, setStep, onReconnect), "Factory image flashed — rebooting")} onReconnect={() => fb.reconnect()} />

        <VarsTable vars={vars} />
      </div>

      {/* side column */}
      <div className="flex flex-col gap-4">
        <Card className="p-4">
          <div className="mb-3 text-sm font-semibold">Reboot</div>
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={!!busy} icon={<Power className="size-4" />} onClick={() => reboot("")}>System</Button>
            <Button disabled={!!busy} icon={<RefreshCw className="size-4" />} onClick={() => reboot("bootloader")}>Bootloader</Button>
            <Button disabled={!!busy} onClick={() => reboot("recovery")}>Recovery</Button>
            <Button disabled={!!busy} onClick={() => reboot("fastboot")}>fastbootd</Button>
          </div>
          {slotCount > 1 && (
            <>
              <div className="mt-4 mb-2 text-sm font-semibold">Active slot</div>
              <Segmented
                value={current ?? "a"}
                onChange={async (v) => {
                  const ok = await confirmDialog({ title: `Switch to slot ${v.toUpperCase()}?`, body: "The phone will boot from the other slot next time. Only do this if that slot holds a working system.", confirm: "Switch slot" });
                  if (ok) await op(`set_active:${v}`, () => fb.setActive(v as "a" | "b"), `Active slot is now ${v.toUpperCase()}`).then(refresh);
                }}
                options={[{ value: "a", label: "Slot A" }, { value: "b", label: "Slot B" }]}
              />
            </>
          )}
        </Card>

        <LockCard unlocked={unlocked} busy={!!busy} onCommand={(cmd) => op(cmd, () => fb.command(cmd)).then(refresh)} />
        <EraseCard partitions={partitions} busy={!!busy} onErase={(p) => op(`erase:${p}`, () => fb.erase(p), `Erased ${p}`)} />
        <Console log={log} busy={busy} onRun={(c) => op(c, () => fb.command(c))} onClear={() => setLog([])} />
      </div>
    </div>
  );
}

/* progress plumbing: the flash helpers report into a toast */
async function flashWithProgress(flash: (p: string, f: Blob, s: FastbootSlot, cb: (x: number) => void) => Promise<void>, p: string, f: File, slot: FastbootSlot) {
  const { toast: push, updateToast } = useApp.getState();
  const id = push({ tone: "info", title: `Flashing ${p}…`, body: `${f.name} · ${formatBytes(f.size)}`, progress: 0 });
  try {
    await flash(p, f, slot, (x) => updateToast(id, { progress: x }));
    updateToast(id, { tone: "success", title: `Flashed ${p}`, progress: undefined });
  } catch (e) {
    updateToast(id, { tone: "error", title: `Flashing ${p} failed`, body: e instanceof Error ? e.message : String(e), progress: undefined });
    throw e;
  }
}
async function bootWithProgress(boot: (f: Blob, cb: (x: number) => void) => Promise<void>, f: File) {
  const { toast: push, updateToast } = useApp.getState();
  const id = push({ tone: "info", title: `Uploading ${f.name}…`, progress: 0 });
  try {
    await boot(f, (x) => updateToast(id, { progress: x }));
    updateToast(id, { tone: "success", title: "Image booted", progress: undefined });
  } catch (e) {
    updateToast(id, { tone: "error", title: "Boot failed", body: e instanceof Error ? e.message : String(e), progress: undefined });
    throw e;
  }
}

/* ---------------------------------------------------------------- flash image */
const COMMON_PARTS = ["boot", "init_boot", "vendor_boot", "dtbo", "vbmeta", "vbmeta_system", "recovery", "system", "vendor", "product", "super", "userdata"];

function FlashImage({ partitions, hasSlots, busy, unlocked, onFlash, onBoot }: { partitions: string[]; hasSlots: boolean; busy: boolean; unlocked: boolean; onFlash: (p: string, f: File, slot: FastbootSlot) => Promise<unknown>; onBoot: (f: File) => Promise<unknown> }) {
  const [file, setFile] = useState<File | null>(null);
  const [part, setPart] = useState("");
  const [slot, setSlot] = useState<FastbootSlot>("current");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const options = partitions.length ? partitions : COMMON_PARTS;

  const choose = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    // guess the partition from the file name (boot.img → boot)
    const guess = f.name.toLowerCase().replace(/\.(img|bin|mbn|elf)$/, "").replace(/[-.].*$/, "");
    if (options.includes(guess)) setPart(guess);
  };

  const flash = async () => {
    if (!file || !part) return;
    const critical = ["abl", "xbl", "bootloader", "modem", "radio", "tz", "hyp", "bl1", "bl2", "bl31", "gsa", "ldfw", "frp", "persist", "devinfo"].includes(part);
    const ok = await confirmDialog({
      title: `Flash ${part}?`,
      body: (
        <div className="space-y-2">
          <p>
            Write <b>{file.name}</b> ({formatBytes(file.size)}) to <b>{part}</b>
            {hasSlots && slot !== "current" ? (slot === "all" ? " on both slots" : ` on slot ${slot.toUpperCase()}`) : ""}.
          </p>
          {critical && <p className="text-bad">This is a bootloader/firmware partition. A wrong image here can hard-brick the device.</p>}
        </div>
      ),
      confirm: "Flash",
      danger: true,
    });
    if (ok) await onFlash(part, file, slot);
  };

  return (
    <Card>
      <CardHeader icon={<FileUp />} title="Flash an image" subtitle="Raw or sparse images, split automatically to the bootloader's download size" />
      <div className="grid gap-4 px-5 pb-5 md:grid-cols-[1fr_260px]">
        <button
          onClick={() => input.current?.click()}
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => (e.preventDefault(), setOver(false), choose(e.dataTransfer.files[0]))}
          className={cx(
            "flex min-h-[132px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-4 text-center transition-colors",
            over ? "border-[var(--a)] bg-[color-mix(in_oklab,var(--a)_8%,transparent)]" : "border-line-2 hover:border-[color-mix(in_oklab,var(--a)_50%,transparent)]",
          )}
        >
          <FileUp className="size-6 text-accent" />
          {file ? (
            <>
              <div className="max-w-full truncate text-sm font-medium">{file.name}</div>
              <div className="text-xs text-faint">{formatBytes(file.size)} · click to change</div>
            </>
          ) : (
            <>
              <div className="text-sm font-medium">Drop an .img here or click to choose</div>
              <div className="text-xs text-faint">boot.img, init_boot.img, vbmeta.img, recovery.img…</div>
            </>
          )}
        </button>
        <input ref={input} type="file" className="hidden" onChange={(e) => choose(e.target.files?.[0])} />
        <div className="flex flex-col gap-3">
          <div>
            <div className="mb-1.5 text-xs text-muted">Partition</div>
            <input
              list="fb-parts"
              value={part}
              onChange={(e) => setPart(e.target.value.trim())}
              placeholder="e.g. boot"
              className="h-9 w-full rounded-xl border border-line bg-panel-2 px-3 font-mono text-sm outline-none focus:border-[color-mix(in_oklab,var(--a)_60%,transparent)]"
            />
            <datalist id="fb-parts">
              {options.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>
          {hasSlots && (
            <div>
              <div className="mb-1.5 text-xs text-muted">Slot</div>
              <Segmented size="sm" value={slot} onChange={setSlot} options={[{ value: "current", label: "Current" }, { value: "a", label: "A" }, { value: "b", label: "B" }, { value: "all", label: "Both" }]} />
            </div>
          )}
          <div className="mt-auto flex gap-2">
            <Button className="flex-1" variant="primary" disabled={!file || !part || busy} icon={<Zap className="size-4" />} onClick={flash}>
              Flash
            </Button>
            <Button disabled={!file || busy} icon={<Play className="size-4" />} onClick={() => file && onBoot(file)} title="fastboot boot: run once without flashing">
              Boot
            </Button>
          </div>
          {!unlocked && <div className="text-[11px] text-warn">The bootloader is locked: most flash commands will be refused.</div>}
        </div>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- factory zip */
function FactoryZip({ busy, unlocked, onRun, onReconnect }: { busy: boolean; unlocked: boolean; onRun: (zip: File, wipe: boolean, step: (a: string, i: string, p: number) => void, onReconnect: () => void) => Promise<unknown>; onReconnect: () => Promise<void> }) {
  const [zip, setZip] = useState<File | null>(null);
  const [wipe, setWipe] = useState(true);
  const [steps, setSteps] = useState<{ action: string; item: string; p: number }[]>([]);
  const [needReconnect, setNeedReconnect] = useState(false);
  const [running, setRunning] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const run = async () => {
    if (!zip) return;
    const ok = await confirmDialog({
      title: "Flash this factory image?",
      body: (
        <div className="space-y-2">
          <p>
            Every partition in <b>{zip.name}</b> will be written, like <code>flash-all</code>.
          </p>
          {wipe ? <p className="text-bad">Wipe is on: all apps and data on the phone will be erased.</p> : <p>Wipe is off: data is kept (only works when updating the same OS).</p>}
          <p>Don't unplug the phone until the process finishes.</p>
        </div>
      ),
      confirm: wipe ? "Flash and wipe" : "Flash",
      danger: true,
    });
    if (!ok) return;
    setSteps([]);
    setRunning(true);
    await onRun(
      zip,
      wipe,
      (action, item, p) =>
        setSteps((s) => {
          const last = s[s.length - 1];
          if (last && last.action === action && last.item === item) return [...s.slice(0, -1), { action, item, p }];
          return [...s.map((x) => ({ ...x, p: 1 })), { action, item, p }];
        }),
      () => setNeedReconnect(true),
    );
    setRunning(false);
  };

  const overall = steps.length ? Math.min(1, (steps.length - 1 + (steps[steps.length - 1]?.p ?? 0)) / Math.max(steps.length, 12)) : 0;
  return (
    <Card>
      <CardHeader icon={<FileArchive />} title="Factory image" subtitle="Flash a complete OEM zip (e.g. a Pixel factory image) with automatic reboots between stages" />
      <div className="space-y-4 px-5 pb-5">
        <div className="flex flex-wrap items-center gap-3">
          <Button icon={<FileArchive className="size-4" />} onClick={() => input.current?.click()} disabled={running}>
            {zip ? "Change zip" : "Choose factory .zip"}
          </Button>
          <input ref={input} type="file" accept=".zip" className="hidden" onChange={(e) => setZip(e.target.files?.[0] ?? null)} />
          {zip && (
            <span className="min-w-0 truncate text-sm">
              {zip.name} <span className="text-faint">· {formatBytes(zip.size)}</span>
            </span>
          )}
          <label className="ml-auto flex items-center gap-2 text-sm text-muted">
            Wipe data (-w) <Switch checked={wipe} onChange={setWipe} label="Wipe data" />
          </label>
          <Button variant="primary" icon={<Zap className="size-4" />} disabled={!zip || busy || running} onClick={run}>
            Flash all
          </Button>
        </div>
        {!unlocked && <div className="text-xs text-warn">Unlock the bootloader first — locked devices refuse factory images.</div>}
        <AnimatePresence>
          {needReconnect && (
            <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-3 rounded-xl border border-[color-mix(in_oklab,var(--warn)_35%,transparent)] bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] p-3 text-sm">
              <AlertTriangle className="size-4 shrink-0 text-warn" />
              <span className="flex-1">The device restarted into a new mode. Reconnect it so flashing can continue.</span>
              <Button size="sm" variant="primary" onClick={async () => (await onReconnect(), setNeedReconnect(false))}>
                Reconnect
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
        {steps.length > 0 && (
          <div>
            <ProgressBar value={running ? overall : 1} />
            <div className="mt-3 grid max-h-56 gap-1 overflow-y-auto text-sm sm:grid-cols-2">
              {steps.map((s, i) => (
                <div key={i} className="flex items-center gap-2 rounded-lg bg-panel-2 px-2.5 py-1.5">
                  {s.p >= 1 || i < steps.length - 1 ? <CheckCircle2 className="size-3.5 text-ok" /> : <span className="size-3.5 rounded-full border-2 border-line-2 border-t-[var(--a)] spinner" />}
                  <span className="text-faint capitalize">{s.action}</span>
                  <span className="truncate font-mono text-[12.5px]">{s.item}</span>
                  <span className="tabular ml-auto text-xs text-faint">{Math.round(s.p * 100)}%</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- lock / unlock */
function LockCard({ unlocked, busy, onCommand }: { unlocked: boolean; busy: boolean; onCommand: (c: string) => Promise<unknown> }) {
  const [dlg, setDlg] = useState<null | "unlock" | "lock">(null);
  const [typed, setTyped] = useState("");
  const word = dlg === "unlock" ? "UNLOCK" : "LOCK";
  return (
    <Card className="p-4">
      <div className="mb-1 flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="size-4 text-accent" /> Bootloader lock
      </div>
      <p className="mb-3 text-xs leading-relaxed text-muted">
        {unlocked ? "Unlocked: custom images can be flashed. Re-lock only with stock, signed images installed or the phone won't boot." : "Locked: verified boot is enforced. Unlocking needs “OEM unlocking” enabled in Developer options and wipes all data."}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant={unlocked ? "secondary" : "danger"} disabled={busy || unlocked} icon={<LockOpen className="size-4" />} onClick={() => (setTyped(""), setDlg("unlock"))}>
          Unlock
        </Button>
        <Button disabled={busy || !unlocked} icon={<Lock className="size-4" />} onClick={() => (setTyped(""), setDlg("lock"))}>
          Lock
        </Button>
      </div>
      <Button size="sm" variant="ghost" className="mt-2 w-full" disabled={busy} onClick={() => onCommand("flashing get_unlock_ability")}>
        Check unlock ability
      </Button>
      <Dialog open={!!dlg} onClose={() => setDlg(null)}>
        <div className="p-6">
          <div className="mb-3 grid size-11 place-items-center rounded-2xl bg-[color-mix(in_oklab,var(--danger)_15%,transparent)] text-bad">
            <AlertTriangle className="size-5" />
          </div>
          <h3 className="text-lg font-semibold">{dlg === "unlock" ? "Unlock the bootloader" : "Lock the bootloader"}</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
            {dlg === "unlock" ? (
              <>
                <li>All data on the phone will be erased.</li>
                <li>Banking, payments and DRM apps may stop working.</li>
                <li>You must confirm on the phone with the volume and power keys.</li>
              </>
            ) : (
              <>
                <li>All data on the phone will be erased.</li>
                <li>
                  <b className="text-bad">If any non-stock image is installed, the phone will refuse to boot.</b>
                </li>
                <li>Confirm on the phone with the volume and power keys.</li>
              </>
            )}
          </ul>
          <div className="mt-4 text-sm">
            Type <b className="font-mono">{word}</b> to continue
          </div>
          <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-line bg-panel-2 px-3 font-mono text-sm outline-none focus:border-[color-mix(in_oklab,var(--danger)_60%,transparent)]" />
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDlg(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={typed !== word}
              onClick={() => {
                const c = dlg === "unlock" ? "flashing unlock" : "flashing lock";
                setDlg(null);
                void onCommand(c);
              }}
            >
              {dlg === "unlock" ? "Unlock" : "Lock"} bootloader
            </Button>
          </div>
        </div>
      </Dialog>
    </Card>
  );
}

function EraseCard({ partitions, busy, onErase }: { partitions: string[]; busy: boolean; onErase: (p: string) => Promise<unknown> }) {
  const [part, setPart] = useState("");
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <Eraser className="size-4 text-accent" /> Erase partition
      </div>
      <div className="flex gap-2">
        <select value={part} onChange={(e) => setPart(e.target.value)} className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-panel-2 px-2 font-mono text-sm outline-none">
          <option value="">Choose…</option>
          {(partitions.length ? partitions : ["userdata", "metadata", "misc", "cache"]).map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <Button
          variant="danger"
          disabled={!part || busy}
          onClick={async () => {
            const ok = await confirmDialog({ title: `Erase ${part}?`, body: `Everything on the ${part} partition is destroyed. ${part === "userdata" ? "This is a factory reset." : ""}`, confirm: "Erase", danger: true });
            if (ok) await onErase(part);
          }}
        >
          Erase
        </Button>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- variables */
function VarsTable({ vars }: { vars: Record<string, string> | null }) {
  const [q, setQ] = useState("");
  const rows = useMemo(() => Object.entries(vars ?? {}).filter(([k, v]) => !q || `${k} ${v}`.toLowerCase().includes(q.toLowerCase())), [vars, q]);
  return (
    <Card>
      <CardHeader icon={<Cpu />} title="Bootloader variables" subtitle={vars ? `${Object.keys(vars).length} from getvar all` : "Reading…"} actions={<SearchInput value={q} onChange={setQ} placeholder="Filter variables" className="w-56" />} />
      <div className="max-h-[340px] overflow-y-auto px-5 pb-4">
        <table className="w-full text-[13px]">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k} className="border-t border-line">
                <td className="py-1.5 pr-4 font-mono text-[12px] text-muted">{k}</td>
                <td className="py-1.5 font-mono text-[12px] break-all">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- console */
function Console({ log, busy, onRun, onClear }: { log: LogEntry[]; busy: string | null; onRun: (c: string) => Promise<unknown>; onClear: () => void }) {
  const [cmd, setCmd] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // scroll the console itself, never the page
    const box = end.current?.parentElement;
    if (box) box.scrollTop = box.scrollHeight;
  }, [log.length]);
  const color = { cmd: "text-accent", ok: "text-ok", err: "text-bad", info: "text-faint" } as const;
  return (
    <Card className="flex min-h-[280px] flex-1 flex-col p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <TerminalSquare className="size-4 text-accent" /> Console
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClear}>
          Clear
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-[color-mix(in_oklab,var(--bg)_70%,black)] p-3 font-mono text-[12px] leading-relaxed">
        {log.map((l) => (
          <div key={l.id} className={cx("break-words whitespace-pre-wrap", color[l.kind])}>
            {l.kind === "cmd" ? "$ fastboot " : l.kind === "ok" ? "  " : l.kind === "err" ? "  ✗ " : "# "}
            {l.text}
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-2 text-faint">
            <span className="size-3 rounded-full border-2 border-line-2 border-t-[var(--a)] spinner" /> working…
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const c = cmd.trim().replace(/^fastboot\s+/, "");
          if (!c) return;
          // accept AOSP-style "getvar x" as well as raw "getvar:x"
          const raw = /^(getvar|erase|set_active)\s+/.test(c) ? c.replace(/\s+/, ":") : c;
          void onRun(raw);
          setCmd("");
        }}
      >
        <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="getvar product · oem device-info" className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-panel-2 px-3 font-mono text-[13px] outline-none focus:border-[color-mix(in_oklab,var(--a)_60%,transparent)]" />
        <Button size="icon" variant="primary" type="submit" disabled={!!busy} aria-label="Run">
          <Send className="size-4" />
        </Button>
      </form>
    </Card>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl bg-panel-2 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[11px] text-faint [&_svg]:size-3.5">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 truncate font-mono text-[12.5px] font-medium" title={value}>
        {value}
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <div className="mb-2 flex items-center gap-2 font-medium">
        <span className="grid size-6 place-items-center rounded-full bg-accent-grad text-xs text-accent-fg">{n}</span>
        {title}
        <ChevronRight className="ml-auto size-4 text-faint" />
      </div>
      <p className="text-sm leading-relaxed text-muted">{children}</p>
    </Card>
  );
}
