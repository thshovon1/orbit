import { useApp, type DeviceSession } from "@/app/store";
import type { DeviceClient } from "@/device/types";

export type BroadcastKind = "shell" | "install" | "push" | "reboot";
export type BroadcastStatus = "running" | "ok" | "failed";

export interface BroadcastTarget {
  id: string;
  name: string;
  serial: string;
  status: BroadcastStatus;
  output: string;
  /** 0..1, for installs and file sends */
  progress?: number;
  started: number;
  ended?: number;
}

export interface BroadcastRun {
  id: number;
  kind: BroadcastKind;
  label: string;
  started: number;
  ended?: number;
  targets: BroadcastTarget[];
}

export const describeDevice = (s: DeviceSession | undefined) => ({
  name: s?.info?.marketName || s?.info?.model || s?.client.serial || "Unknown device",
  serial: s?.client.serial ?? "",
});

/** Returns why a shell command looks destructive, or null. */
export function isDestructive(cmd: string): string | null {
  const c = ` ${cmd.toLowerCase()} `;
  if (/\brm\s+(-\S+\s+)*(-[a-z]*r[a-z]*|--recursive)(\s|$)/.test(c)) return "recursive delete";
  if (/\bpm\s+(uninstall|clear)\b/.test(c) || /\bcmd\s+package\s+uninstall\b/.test(c)) return "removes apps or app data";
  if (/\b(reboot|shutdown)\b|\bsvc\s+power\s+(reboot|shutdown)\b/.test(c)) return "reboots the device";
  if (/\bwipe\b|--wipe_data|\bfactory[-_ ]?reset\b|\bmaster_clear\b/.test(c)) return "wipes data";
  if (/\b(format|mkfs(\.\w+)?|mke2fs|make_ext4fs)\b/.test(c) || /\bdd\b.*\bof=/.test(c)) return "formats or overwrites storage";
  return null;
}

let seq = 0;

/**
 * Run `job` on every client in parallel. Each device fails on its own (error, disconnect, removed from
 * Orbit, or "Stop waiting") without affecting the others. `onRun` receives every state change.
 */
export async function broadcast(
  kind: BroadcastKind,
  label: string,
  ids: string[],
  job: (client: DeviceClient, progress: (p: number) => void) => Promise<string>,
  onRun: (update: (cur: BroadcastRun | null) => BroadcastRun | null) => void,
  onStop: (stop: () => void) => void,
  opts?: { okOnDisconnect?: string },
): Promise<void> {
  const runId = ++seq;
  const now = Date.now();
  const sessions = useApp.getState().sessions;
  const live = ids.filter((id) => sessions[id]).map((id) => ({ id, session: sessions[id] }));
  onRun(() => ({
    id: runId,
    kind,
    label,
    started: now,
    targets: live.map(({ id, session }) => ({ id, ...describeDevice(session), status: "running", output: "", progress: 0, started: now })),
  }));
  const patch = (id: string, p: Partial<BroadcastTarget>) =>
    onRun((cur) => (cur?.id === runId ? { ...cur, targets: cur.targets.map((t) => (t.id === id ? { ...t, ...p } : t)) } : cur));

  let stop!: () => void;
  const stopped = new Promise<never>((_, rej) => (stop = () => rej(new Error("Stopped waiting for this device"))));
  stopped.catch(() => {});
  onStop(stop);

  // a device that leaves Orbit (unplugged, disconnected from the switcher) fails right away
  const gone = new Map<string, () => void>();
  const unsub = useApp.subscribe((st) => {
    for (const [id, fire] of gone) if (!st.sessions[id]) fire();
  });

  await Promise.all(
    live.map(async ({ id, session }) => {
      const client = session.client;
      const left = new Promise<"left">((res) => {
        gone.set(id, () => res("left"));
        void client.disconnected.then(() => res("left"));
      });
      if (!useApp.getState().sessions[id]) gone.get(id)?.();
      let lastPct = -1;
      const progress = (p: number) => {
        const pct = Math.round(Math.max(0, Math.min(1, p)) * 100);
        if (pct !== lastPct) patch(id, { progress: pct / 100 });
        lastPct = pct;
      };
      try {
        const out = await Promise.race([job(client, progress), left, stopped]);
        if (out === "left") {
          if (opts?.okOnDisconnect) patch(id, { status: "ok", output: opts.okOnDisconnect, progress: 1, ended: Date.now() });
          else patch(id, { status: "failed", output: "Device disconnected before it finished", ended: Date.now() });
        } else patch(id, { status: "ok", output: out, progress: 1, ended: Date.now() });
      } catch (e) {
        patch(id, { status: "failed", output: e instanceof Error ? e.message : String(e), ended: Date.now() });
      } finally {
        gone.delete(id);
      }
    }),
  );
  unsub();
  onRun((cur) => (cur?.id === runId ? { ...cur, ended: Date.now() } : cur));
}
