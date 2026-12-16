import { AnimatePresence, motion } from "motion/react";
import { Camera, CornerDownLeft, Moon, Palette as PaletteIcon, Power, RotateCcw, Search, Sparkles, Sun, Usb, Wifi, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { connectDemo, connectFastboot, connectUsbDevice } from "@/app/connect";
import { useApp, useSettings, withToast, type Accent } from "@/app/store";
import { confirmDialog, cx, download, Kbd } from "@/ui/kit";
import { NAV } from "./nav";

interface Cmd {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: LucideIcon;
  run: () => void;
  needsDevice?: boolean;
}

function score(q: string, text: string) {
  if (!q) return 1;
  const t = text.toLowerCase();
  const s = q.toLowerCase();
  if (t.includes(s)) return 100 - t.indexOf(s);
  let i = 0;
  let sc = 0;
  for (const ch of t) {
    if (ch === s[i]) {
      i++;
      sc += 2;
    }
    if (i === s.length) return sc;
  }
  return 0;
}

export function CommandPalette() {
  const open = useApp((s) => s.paletteOpen);
  const setPalette = useApp((s) => s.setPalette);
  const navigate = useApp((s) => s.navigate);
  const hasDevice = useApp((s) => !!s.activeId);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const cmds = useMemo<Cmd[]>(() => {
    const client = () => {
      const s = useApp.getState();
      return s.activeId ? s.sessions[s.activeId].client : undefined;
    };
    const reboot = (mode: "system" | "bootloader" | "recovery", label: string): Cmd => ({
      id: `reboot-${mode}`,
      label: `Reboot to ${label}`,
      group: "Device",
      icon: mode === "system" ? RotateCcw : Power,
      needsDevice: true,
      run: async () => {
        if (await confirmDialog({ title: `Reboot to ${label}?`, body: "The device will disconnect from Orbit while it restarts.", confirm: "Reboot", danger: true })) void withToast(`Rebooting to ${label}…`, () => client()!.reboot(mode));
      },
    });
    const accents: Accent[] = ["violet", "blue", "teal", "lime", "amber", "rose"];
    return [
      ...NAV.map((n) => ({ id: `go-${n.route}`, label: `Go to ${n.label}`, hint: n.desc, group: "Navigate", icon: n.icon, needsDevice: n.needsDevice, run: () => navigate(n.route) })),
      { id: "usb", label: "Pair a USB device", hint: "WebUSB · ADB", group: "Connect", icon: Usb, run: () => connectUsbDevice() },
      { id: "demo", label: "Add the demo device", hint: "Explore every feature without a phone", group: "Connect", icon: Sparkles, run: () => connectDemo() },
      { id: "fastboot-usb", label: "Connect a fastboot device", hint: "Bootloader / fastbootd over WebUSB", group: "Connect", icon: Zap, run: () => (navigate("fastboot"), void connectFastboot(false)) },
      { id: "fastboot-demo", label: "Open the demo bootloader", hint: "Try flashing without a phone", group: "Connect", icon: Zap, run: () => (navigate("fastboot"), void connectFastboot(true)) },
      { id: "wifi", label: "Connect over Wi-Fi", hint: "Wireless ADB through Orbit Bridge", group: "Connect", icon: Wifi, run: () => {
          if (useApp.getState().activeId) {
            navigate("toolbox");
            setTimeout(() => document.getElementById("wireless")?.scrollIntoView({ behavior: "smooth" }), 400);
          } else {
            navigate("overview");
            setTimeout(() => dispatchEvent(new Event("orbit:wifi")), 50);
          }
        } },
      { id: "webcam", label: "Start the phone webcam", hint: "Camera page", group: "Device", icon: Camera, needsDevice: true, run: () => navigate("camera") },
      {
        id: "shot",
        label: "Take a screenshot",
        hint: "Saves a PNG",
        group: "Device",
        icon: Camera,
        needsDevice: true,
        run: () => void withToast("Capturing screenshot…", async () => download(await client()!.screenshot(), `orbit-${Date.now()}.png`), "Screenshot saved"),
      },
      reboot("system", "system"),
      reboot("recovery", "recovery"),
      reboot("bootloader", "bootloader"),
      { id: "dark", label: "Use dark theme", group: "Appearance", icon: Moon, run: () => useSettings.getState().set({ theme: "dark" }) },
      { id: "light", label: "Use light theme", group: "Appearance", icon: Sun, run: () => useSettings.getState().set({ theme: "light" }) },
      ...accents.map((a) => ({ id: `accent-${a}`, label: `Accent: ${a[0].toUpperCase()}${a.slice(1)}`, group: "Appearance", icon: PaletteIcon, run: () => useSettings.getState().set({ accent: a }) })),
    ];
  }, [navigate]);

  const results = useMemo(
    () =>
      cmds
        .filter((c) => !c.needsDevice || hasDevice)
        .map((c) => ({ c, s: Math.max(score(q, c.label), score(q, c.hint ?? "") * 0.6, score(q, c.group) * 0.3) }))
        .filter((r) => r.s > 0)
        .sort((a, b) => b.s - a.s)
        .map((r) => r.c),
    [cmds, q, hasDevice],
  );

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);
  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const run = (c: Cmd) => {
    setPalette(false);
    c.run();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(results.length - 1, s + 1)));
    else if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(0, s - 1)));
    else if (e.key === "Enter" && results[sel]) run(results[sel]);
    else if (e.key === "Escape") setPalette(false);
  };

  let lastGroup = "";
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setPalette(false)} />
          <motion.div
            className="panel relative w-full max-w-xl overflow-hidden !bg-panel-solid"
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ type: "spring", bounce: 0.2, duration: 0.35 }}
            role="dialog"
            aria-label="Command palette"
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search className="size-4 text-faint" />
              <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Type a command or page…" className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint" />
              <Kbd>Esc</Kbd>
            </div>
            <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-1.5">
              {!results.length && <div className="py-10 text-center text-sm text-faint">No matching commands</div>}
              {results.map((c, i) => {
                const header = c.group !== lastGroup && !q ? c.group : null;
                lastGroup = c.group;
                return (
                  <div key={c.id}>
                    {header && <div className="px-3 pt-3 pb-1 text-[11px] font-medium tracking-wide text-faint uppercase">{header}</div>}
                    <button data-idx={i} onMouseMove={() => setSel(i)} onClick={() => run(c)} className={cx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left", i === sel ? "bg-panel-3" : "")}>
                      <c.icon className={cx("size-4 shrink-0", i === sel ? "text-accent" : "text-faint")} />
                      <span className="flex-1 truncate text-sm">{c.label}</span>
                      {c.hint && <span className="hidden truncate text-xs text-faint sm:block">{c.hint}</span>}
                      {i === sel && <CornerDownLeft className="size-3.5 text-faint" />}
                    </button>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
