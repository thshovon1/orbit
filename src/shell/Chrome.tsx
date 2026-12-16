import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, CheckCircle2, ChevronDown, Command, Info, Monitor, Moon, Plus, Server, Smartphone, Sun, Unplug, Usb, Wifi, X, XCircle, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { connectAdbServer, connectDemo, connectUsbDevice, DEMO_LIMIT, demoCount } from "@/app/connect";
import { isDesktop } from "@/native";
import { useActive, useApp, useSettings } from "@/app/store";
import { Badge, Button, cx, Kbd, ProgressBar } from "@/ui/kit";
import { NAV } from "./nav";

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden>
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--a)" />
          <stop offset="1" stopColor="var(--a2)" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="128" fill="var(--panel-solid)" stroke="var(--line-2)" strokeWidth="8" />
      <ellipse cx="256" cy="256" rx="178" ry="70" fill="none" stroke="url(#lg)" strokeWidth="26" transform="rotate(-32 256 256)" />
      <circle cx="256" cy="256" r="74" fill="url(#lg)" />
      <circle cx="398" cy="168" r="24" fill="var(--a2)" />
    </svg>
  );
}

/* --------------------------------------------------------------- Sidebar */
export function Sidebar() {
  const route = useApp((s) => s.route);
  const navigate = useApp((s) => s.navigate);
  const hasDevice = useApp((s) => !!s.activeId);
  return (
    <nav className="relative z-10 hidden h-full w-[232px] shrink-0 flex-col gap-1 px-3 pt-4 pb-3 md:flex" aria-label="Main">
      <div className="app-drag sidebar-brand mb-5 flex items-center gap-2.5 px-2.5">
        <Logo />
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-tight">Orbit</div>
          <div className="text-[11px] text-faint">Android Device Studio</div>
        </div>
      </div>
      <div className="-mr-1 flex min-h-0 flex-1 flex-col overflow-y-auto pr-1">
        {NAV.map((n, i) => {
          const active = route === n.route;
          const disabled = n.needsDevice && !hasDevice;
          const header = n.group && n.group !== NAV[i - 1]?.group;
          return (
            <div key={n.route} className={cx(n.route === "settings" && "mt-auto pt-3")}>
              {header && <div className={cx("px-2.5 pb-1 text-[10.5px] font-semibold tracking-[.08em] text-faint uppercase", i > 0 && "pt-3")}>{n.group}</div>}
              <button
                onClick={() => navigate(n.route)}
                disabled={disabled}
                className={cx(
                  "group relative flex h-[34px] w-full items-center gap-3 rounded-xl px-2.5 text-[13.5px] font-medium transition-colors disabled:opacity-35",
                  active ? "text-fg" : "text-muted hover:text-fg",
                )}
              >
                {active && (
                  <motion.span layoutId="nav-active" className="nav-pill absolute inset-0 -z-10 rounded-xl border border-line-2" transition={{ type: "spring", bounce: 0.15, duration: 0.5 }}>
                    <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r-full bg-accent-grad shadow-[0_0_12px_var(--a)]" />
                  </motion.span>
                )}
                <n.icon className={cx("size-[18px] transition-colors", active ? "text-accent" : "text-faint group-hover:text-muted")} strokeWidth={1.8} />
                <span className="flex-1 text-left">{n.label}</span>
                <span className="kbd opacity-0 transition-opacity group-hover:opacity-100">{n.key.toUpperCase()}</span>
              </button>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

/* Mobile bottom bar */
export function BottomNav() {
  const route = useApp((s) => s.route);
  const navigate = useApp((s) => s.navigate);
  const hasDevice = useApp((s) => !!s.activeId);
  return (
    <nav className="panel fixed inset-x-2 bottom-2 z-30 flex justify-around !rounded-2xl px-1 py-1.5 md:hidden">
      {NAV.filter((n) => (hasDevice ? ["overview", "mirror", "apps", "files", "shell", "settings"] : ["overview", "fastboot", "drivers", "catalog", "settings"]).includes(n.route)).map((n) => (
        <button key={n.route} disabled={n.needsDevice && !hasDevice} onClick={() => navigate(n.route)} className={cx("flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] disabled:opacity-35", route === n.route ? "text-accent" : "text-muted")}>
          <n.icon className="size-5" strokeWidth={1.8} />
          {n.label.split(" ")[0]}
        </button>
      ))}
    </nav>
  );
}

export const transportLabel = (t: string) => ({ usb: "USB", tcp: "Wi-Fi", adb: "adb server", demo: "Demo" })[t] ?? t;

/* --------------------------------------------------------------- Topbar */
export function Topbar() {
  const route = useApp((s) => s.route);
  const setPalette = useApp((s) => s.setPalette);
  const item = NAV.find((n) => n.route === route)!;
  const { theme, set } = useSettings();
  const nextTheme = theme === "dark" ? "light" : theme === "light" ? "system" : "dark";
  const ThemeIcon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  return (
    <header className="app-drag topbar relative z-20 flex h-16 shrink-0 items-center gap-3 px-4 md:px-6">
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[19px] font-semibold tracking-tight">{item.label}</h1>
        <p className="hidden truncate text-xs text-muted sm:block">{item.desc}</p>
      </div>
      <button onClick={() => setPalette(true)} className="hidden h-9 w-64 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm text-faint shadow-[var(--shadow)] backdrop-blur-xl transition-colors hover:border-line-2 hover:text-muted lg:flex">
        <Command className="size-4" />
        <span className="flex-1 text-left">Search or run a command</span>
        <Kbd>⌘K</Kbd>
      </button>
      <Button size="icon" variant="ghost" className="lg:hidden" onClick={() => setPalette(true)} aria-label="Command palette">
        <Command className="size-4" />
      </Button>
      <Button size="icon" variant="ghost" onClick={() => set({ theme: nextTheme })} aria-label={`Theme: ${theme}`} title={`Theme: ${theme}`}>
        <ThemeIcon className="size-4" />
      </Button>
      <DeviceSwitcher />
    </header>
  );
}

function DeviceSwitcher() {
  const [open, setOpen] = useState(false);
  const sessions = useApp((s) => s.sessions);
  const activeId = useApp((s) => s.activeId);
  const setActive = useApp((s) => s.setActive);
  const removeDevice = useApp((s) => s.removeDevice);
  const connecting = useApp((s) => s.connecting);
  const active = useActive();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    addEventListener("pointerdown", h);
    return () => removeEventListener("pointerdown", h);
  }, [open]);
  const list = Object.values(sessions);

  if (!active)
    return (
      <Button variant="primary" onClick={() => connectUsbDevice()} loading={!!connecting} icon={<Usb className="size-4" />}>
        <span className="hidden sm:inline">Connect device</span>
      </Button>
    );

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex h-10 items-center gap-2.5 rounded-xl border border-line bg-panel py-1 pr-2.5 pl-1.5 shadow-[var(--shadow)] backdrop-blur-xl transition-colors hover:border-line-2">
        <span className="relative grid size-7 place-items-center rounded-lg bg-accent-grad text-accent-fg">
          <Smartphone className="size-3.5" />
          <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-[var(--panel-solid)] bg-ok" />
        </span>
        <span className="hidden max-w-[160px] text-left leading-tight sm:block">
          <span className="block truncate text-[13px] font-semibold">{active.info?.marketName ?? "Connecting…"}</span>
          <span className="block truncate text-[11px] text-faint">{active.client.transport === "demo" ? "Demo · simulated" : `${transportLabel(active.client.transport)} · ${active.client.serial}`}</span>
        </span>
        <ChevronDown className={cx("size-4 text-faint transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ type: "spring", bounce: 0.15, duration: 0.3 }}
            className="panel absolute right-0 mt-2 w-80 origin-top-right !bg-panel-solid p-1.5"
          >
            <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium tracking-wide text-faint uppercase">Connected · {list.length}</div>
            {list.map((s) => (
              <div key={s.client.id} className={cx("group flex items-center gap-3 rounded-xl px-2.5 py-2", s.client.id === activeId ? "bg-panel-3" : "hover:bg-panel-2")}>
                <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => (setActive(s.client.id), setOpen(false))}>
                  <Smartphone className="size-4 shrink-0 text-muted" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{s.info?.marketName ?? s.client.serial}</span>
                    <span className="block truncate text-xs text-faint">
                      Android {s.info?.androidVersion ?? "…"} · {s.client.transport === "demo" ? "demo" : `${transportLabel(s.client.transport)} ${s.client.serial}`}
                    </span>
                  </span>
                </button>
                {s.client.id === activeId && <Badge tone="accent">Active</Badge>}
                <Button size="icon-sm" variant="ghost" title="Disconnect" aria-label="Disconnect" onClick={() => removeDevice(s.client.id)}>
                  <Unplug className="size-3.5" />
                </Button>
              </div>
            ))}
            <div className="my-1 h-px bg-line" />
            <button onClick={() => (setOpen(false), connectUsbDevice())} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-muted hover:bg-panel-2 hover:text-fg">
              <Plus className="size-4" /> Pair another USB device
            </button>
            {isDesktop && (
              <button onClick={() => (setOpen(false), void connectAdbServer())} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-muted hover:bg-panel-2 hover:text-fg">
                <Server className="size-4" /> Connect via adb server
              </button>
            )}
            <button onClick={() => (setOpen(false), useApp.getState().navigate("toolbox"), setTimeout(() => document.getElementById("wireless")?.scrollIntoView({ behavior: "smooth" }), 400))} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-muted hover:bg-panel-2 hover:text-fg">
              <Wifi className="size-4" /> Connect over Wi-Fi
            </button>
            {demoCount(sessions) < DEMO_LIMIT && (
              <button onClick={() => (setOpen(false), connectDemo())} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-muted hover:bg-panel-2 hover:text-fg">
                <Sparkles className="size-4" /> Add demo device
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* --------------------------------------------------------------- Toaster */
export function Toaster() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismiss);
  const icons = { info: Info, success: CheckCircle2, error: XCircle, warn: AlertTriangle };
  const colors = { info: "text-info", success: "text-ok", error: "text-bad", warn: "text-warn" };
  return (
    <div className="pointer-events-none fixed right-4 bottom-20 z-[60] flex w-[min(380px,calc(100vw-32px))] flex-col gap-2 md:bottom-4" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const Icon = icons[t.tone];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}
              transition={{ type: "spring", bounce: 0.2, duration: 0.45 }}
              className="panel pointer-events-auto !bg-panel-solid px-4 py-3"
            >
              <div className="flex items-start gap-3">
                {t.progress !== undefined ? <span className="mt-0.5 size-4 shrink-0 rounded-full border-2 border-line-2 border-t-[var(--a)] spinner" /> : <Icon className={cx("mt-0.5 size-4 shrink-0", colors[t.tone])} />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{t.title}</div>
                  {t.body && <div className="mt-0.5 text-xs break-words text-muted">{t.body}</div>}
                  {t.progress !== undefined && <ProgressBar value={t.progress} className="mt-2" />}
                  {t.action && (
                    <button onClick={() => (dismiss(t.id), t.action!.run())} className="mt-2 rounded-lg border border-line-2 bg-panel-2 px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:bg-panel-3">
                      {t.action.label}
                    </button>
                  )}
                </div>
                <button onClick={() => dismiss(t.id)} className="text-faint hover:text-fg" aria-label="Dismiss">
                  <X className="size-3.5" />
                </button>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
