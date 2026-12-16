import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { DeviceClient, DeviceInfo, Vitals } from "@/device/types";
import type { FastbootClient } from "@/device/fastboot";

/* ------------------------------ settings ------------------------------ */
export type Theme = "dark" | "light" | "system";
export type Accent = "violet" | "blue" | "teal" | "lime" | "amber" | "rose";

export interface Settings {
  theme: Theme;
  accent: Accent;
  reduceMotion: boolean;
  pollMs: number;
  confirmDestructive: boolean;
  mirrorQuality: "fast" | "balanced" | "crisp" | "native";
  mirrorFps: number;
  showTouches: boolean;
  mirrorAudio: boolean;
  bridgeUrl: string;
  recentHosts: string[];
  /** desktop app: look for a newer release on GitHub once a day */
  autoUpdateCheck: boolean;
  /** desktop app: release version the user chose "Later" for */
  updateSnoozed: string;
  set: (patch: Partial<Omit<Settings, "set">>) => void;
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      theme: "dark",
      accent: "violet",
      reduceMotion: false,
      pollMs: 2000,
      confirmDestructive: true,
      mirrorQuality: "balanced",
      mirrorFps: 60,
      showTouches: true,
      mirrorAudio: true,
      bridgeUrl: "",
      recentHosts: [],
      autoUpdateCheck: true,
      updateSnoozed: "",
      set: (patch) => set(patch),
    }),
    { name: "orbit.settings", version: 1 },
  ),
);

export function applyTheme(theme: Theme, accent: Accent) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.dataset.accent = accent;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#07080b" : "#f6f7fb");
  // desktop app: tint the native caption buttons to match
  window.orbitNative?.setTitleBar(dark ? "#07080b" : "#f4f5f9", dark ? "#c9ccd6" : "#2b2f3a");
}

/* ------------------------------ routing ------------------------------ */
export const ROUTES = ["overview", "fleet", "mirror", "camera", "apps", "files", "shell", "logcat", "performance", "system", "toolbox", "fastboot", "drivers", "catalog", "settings", "backup"] as const;
export type Route = (typeof ROUTES)[number];

function routeFromHash(): Route {
  const r = location.hash.replace(/^#\/?/, "") as Route;
  return ROUTES.includes(r) ? r : "overview";
}

/* ------------------------------ toasts ------------------------------ */
export interface Toast {
  id: number;
  tone: "info" | "success" | "error" | "warn";
  title: string;
  body?: string;
  progress?: number; // 0..1
  action?: { label: string; run: () => void };
}

/* ------------------------------ devices ------------------------------ */
export interface Sample {
  t: number;
  cpu: number; // 0..100
  mem: number; // 0..100
  temp: number | null;
  batt: number;
  current: number | null;
}

export interface DeviceSession {
  client: DeviceClient;
  info: DeviceInfo | null;
  vitals: Vitals | null;
  samples: Sample[];
  connectedAt: number;
  error?: string;
}

interface AppState {
  route: Route;
  sessions: Record<string, DeviceSession>;
  activeId: string | null;
  connecting: null | { stage: "picking" | "authorizing" | "loading"; label?: string };
  paletteOpen: boolean;
  toasts: Toast[];
  navigate: (r: Route) => void;
  setPalette: (open: boolean) => void;
  setConnecting: (c: AppState["connecting"]) => void;
  addDevice: (client: DeviceClient) => Promise<void>;
  removeDevice: (id: string) => void;
  setActive: (id: string) => void;
  toast: (t: Omit<Toast, "id">) => number;
  updateToast: (id: number, patch: Partial<Toast>) => void;
  dismiss: (id: number) => void;
}

let toastSeq = 0;
const MAX_SAMPLES = 150;

export const useApp = create<AppState>()((set, get) => ({
  route: routeFromHash(),
  sessions: {},
  activeId: null,
  connecting: null,
  paletteOpen: false,
  toasts: [],
  navigate: (route) => {
    if (location.hash !== `#/${route}`) history.pushState(null, "", `#/${route}`);
    set({ route });
  },
  setPalette: (paletteOpen) => set({ paletteOpen }),
  setConnecting: (connecting) => set({ connecting }),
  addDevice: async (client) => {
    const existing = get().sessions[client.id];
    if (existing) {
      set({ activeId: client.id });
      return;
    }
    set((s) => ({
      sessions: { ...s.sessions, [client.id]: { client, info: null, vitals: null, samples: [], connectedAt: Date.now() } },
      activeId: client.id,
    }));
    client.disconnected.then(() => {
      const s = get().sessions[client.id];
      if (!s) return;
      get().toast({ tone: "warn", title: `${s.info?.marketName ?? client.serial} disconnected` });
      get().removeDevice(client.id);
    });
    try {
      const info = await client.info();
      patchSession(client.id, { info });
    } catch (e) {
      patchSession(client.id, { error: String(e) });
    }
    startSampler(client.id);
  },
  removeDevice: (id) => {
    const s = get().sessions[id];
    stopSampler(id);
    if (s) void s.client.close().catch(() => {});
    set((st) => {
      const sessions = { ...st.sessions };
      delete sessions[id];
      const ids = Object.keys(sessions);
      return { sessions, activeId: st.activeId === id ? (ids[0] ?? null) : st.activeId };
    });
  },
  setActive: (activeId) => set({ activeId }),
  toast: (t) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { ...t, id }] }));
    if (t.progress === undefined) setTimeout(() => get().dismiss(id), t.action ? 12000 : t.tone === "error" ? 7000 : 3800);
    return id;
  },
  updateToast: (id, patch) => {
    set((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
    if (patch.progress === undefined && "tone" in patch) setTimeout(() => get().dismiss(id), 3200);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

addEventListener("popstate", () => useApp.setState({ route: routeFromHash() }));
addEventListener("hashchange", () => useApp.setState({ route: routeFromHash() }));

function patchSession(id: string, patch: Partial<DeviceSession>) {
  useApp.setState((s) => (s.sessions[id] ? { sessions: { ...s.sessions, [id]: { ...s.sessions[id], ...patch } } } : s));
}

export const toast = (t: Omit<Toast, "id">) => useApp.getState().toast(t);

/** Run an async action with a progress/result toast. */
export async function withToast<T>(title: string, fn: (progress: (p: number) => void) => Promise<T>, success?: string | ((r: T) => string)): Promise<T | undefined> {
  const { toast: push, updateToast } = useApp.getState();
  const id = push({ tone: "info", title, progress: 0 });
  try {
    const r = await fn((p) => updateToast(id, { progress: Math.max(0, Math.min(1, p)) }));
    updateToast(id, { tone: "success", title: typeof success === "function" ? success(r) : (success ?? title.replace(/…$/, "") + " — done"), progress: undefined });
    return r;
  } catch (e) {
    updateToast(id, { tone: "error", title: `${title.replace(/…$/, "")} failed`, body: e instanceof Error ? e.message : String(e), progress: undefined });
    return undefined;
  }
}

/* --------------------------- vitals sampler --------------------------- */
// One sampler per device; pauses when the tab is hidden so idle tabs cost nothing.
const samplers = new Map<string, { timer: number; stopped: boolean }>();

function startSampler(id: string) {
  if (samplers.has(id)) return;
  const st = { timer: 0, stopped: false };
  samplers.set(id, st);
  let prev: Vitals | null = null;
  const tick = async () => {
    if (st.stopped) return;
    const session = useApp.getState().sessions[id];
    if (!session) {
      // removed while info() was loading: forget this sampler so a reconnect starts a fresh one
      if (samplers.get(id) === st) samplers.delete(id);
      return;
    }
    // Only the device on screen is sampled at full rate; background devices every 4×.
    const active = useApp.getState().activeId === id;
    if (!document.hidden) {
      try {
        const v = await session.client.vitals();
        const dTotal = prev ? v.cpu.total - prev.cpu.total : 0;
        const cpu = prev && dTotal > 0 ? Math.max(0, Math.min(100, (1 - (v.cpu.idle - prev.cpu.idle) / dTotal) * 100)) : NaN;
        prev = v;
        const sample: Sample = {
          t: v.at,
          cpu,
          mem: v.mem.totalKb ? (1 - v.mem.availableKb / v.mem.totalKb) * 100 : 0,
          temp: v.thermalC ?? v.battery.temperatureC,
          batt: v.battery.level,
          current: v.battery.currentMa,
        };
        const cur = useApp.getState().sessions[id];
        if (cur) patchSession(id, { vitals: v, samples: Number.isNaN(cpu) ? cur.samples : [...cur.samples.slice(-(MAX_SAMPLES - 1)), sample] });
      } catch {
        /* transient; next tick retries */
      }
    }
    if (st.stopped) return; // disconnected while the read was in flight
    const ms = useSettings.getState().pollMs * (active ? 1 : 4);
    st.timer = window.setTimeout(tick, ms);
  };
  void tick();
}

function stopSampler(id: string) {
  const st = samplers.get(id);
  if (!st) return;
  st.stopped = true;
  clearTimeout(st.timer);
  samplers.delete(id);
}

/* ------------------------------ selectors ------------------------------ */
/* ------------------------------ fastboot ------------------------------ */
export const useFastboot = create<{ client: FastbootClient | null; set: (c: FastbootClient | null) => void }>()((set) => ({
  client: null,
  set: (client) => set({ client }),
}));

export const useActive = () => useApp((s) => (s.activeId ? s.sessions[s.activeId] : undefined));
export const useActiveClient = () => useApp((s) => (s.activeId ? s.sessions[s.activeId]?.client : undefined));
