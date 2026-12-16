import { motion } from "motion/react";
import { ArrowRight, Boxes, Camera, Check, Database, FolderOpen, Gauge, Lock, Plug, ScreenShare, ShieldCheck, Smartphone, Server, Sparkles, SquareTerminal, Usb, Wifi, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { connectAdbServer, connectDemo, connectUsbDevice, listKnownDevices } from "@/app/connect";
import { isDesktop } from "@/native";
import { useApp } from "@/app/store";
import { Badge, Button, Card, cx, Dialog } from "@/ui/kit";
import { WirelessConnect } from "./Wireless";

type Known = Awaited<ReturnType<typeof listKnownDevices>>[number];

const FEATURES: { icon: typeof Boxes; title: string; body: string; route?: "fastboot" | "drivers" | "catalog" }[] = [
  { icon: ScreenShare, title: "Mirror with audio", body: "scrcpy 3.3 over WebCodecs: touch, keys, clipboard, Opus audio, recording." },
  { icon: Camera, title: "Phone as webcam", body: "Any lens up to 4K, studio effects, PiP and a clean feed for Meet, Zoom or OBS." },
  { icon: Zap, title: "Fastboot flasher", body: "Images, factory zips, A/B slots, boot, erase, unlock — straight over WebUSB.", route: "fastboot" },
  { icon: Boxes, title: "Debloater & APKs", body: "Tiered package safety, undo journal, split-APK bundles, backups, permissions." },
  { icon: Plug, title: "Driver doctor", body: "Live USB inspector, Windows driver script, Linux udev rules, fixes.", route: "drivers" },
  { icon: Database, title: "42k-device catalog", body: "Every Play-certified model and codename, plus unlock policy and boot keys.", route: "catalog" },
  { icon: FolderOpen, title: "Files & system", body: "File manager, settings database editor, properties and hardware features." },
  { icon: SquareTerminal, title: "Shell & logcat", body: "Full PTY terminal and a 50k-line virtualised log with live filters." },
  { icon: Gauge, title: "Live telemetry", body: "CPU, per-core clocks, memory, thermals, battery current, processes." },
];

export function Welcome() {
  const connecting = useApp((s) => s.connecting);
  const navigate = useApp((s) => s.navigate);
  const [known, setKnown] = useState<Known[]>([]);
  const [wifi, setWifi] = useState(false);
  const supported = typeof navigator !== "undefined" && "usb" in navigator;
  useEffect(() => {
    void listKnownDevices().then(setKnown);
    const open = () => setWifi(true);
    addEventListener("orbit:wifi", open);
    return () => removeEventListener("orbit:wifi", open);
  }, []);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-4 pb-28 md:px-6 md:pb-10">
      <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_.9fr]">
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
          <Badge tone="accent" className="mb-5">
            <Zap className="size-3" /> {isDesktop ? "Orbit for desktop · drivers, adb and Wi-Fi built in" : "Zero install · zero drivers on macOS, Linux & ChromeOS"}
          </Badge>
          <h2 className="text-[clamp(36px,5.4vw,64px)] leading-[1.02] font-semibold tracking-[-0.035em]">
            <span className="text-gradient">Your Android,</span>
            <br />
            <span className="text-fg">{isDesktop ? "on your desktop." : "in a browser tab."}</span>
          </h2>
          <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-muted">
            {isDesktop ? "Orbit speaks ADB and fastboot directly over USB, or through Google's adb server when a vendor driver needs it." : "Orbit speaks ADB and fastboot directly over WebUSB."} Mirror with sound, turn the phone into a 4K webcam, debloat, flash firmware, move files, read logs and open a shell. {isDesktop ? "" : "Nothing to install and no background service. "}Your data stays on the cable.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button variant="primary" size="lg" onClick={() => connectUsbDevice()} loading={connecting?.stage === "picking" || connecting?.stage === "authorizing"} icon={<Usb className="size-[18px]" />} disabled={!supported}>
              Connect over USB
            </Button>
            <Button size="lg" variant="outline" onClick={() => connectDemo()} icon={<Sparkles className="size-[18px] text-accent" />}>
              Try the demo device
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <button className="flex items-center gap-1.5 text-muted hover:text-fg" onClick={() => setWifi(true)}>
              <Wifi className="size-4 text-accent" /> Connect over Wi-Fi
            </button>
            {isDesktop && (
              <button className="flex items-center gap-1.5 text-muted hover:text-fg" onClick={() => void connectAdbServer()}>
                <Server className="size-4 text-accent" /> Use adb server
              </button>
            )}
            <button className="flex items-center gap-1.5 text-muted hover:text-fg" onClick={() => navigate("fastboot")}>
              <Zap className="size-4 text-accent" /> Phone in fastboot mode
            </button>
            <button className="flex items-center gap-1.5 text-muted hover:text-fg" onClick={() => navigate("drivers")}>
              <Plug className="size-4 text-accent" /> Connection problems?
            </button>
          </div>
          <Dialog open={wifi} onClose={() => setWifi(false)}>
            <div className="p-6">
              <div className="mb-1 flex items-center gap-2 text-lg font-semibold">
                <Wifi className="size-5 text-accent" /> Connect over Wi-Fi
              </div>
              <p className="mb-4 text-sm text-muted">{isDesktop ? "Pair with a code on Android 11+, or connect to a phone already in adb tcpip mode." : "Wireless ADB through Orbit Bridge, a 200-line local relay."}</p>
              <WirelessConnect compact onConnected={() => setWifi(false)} />
            </div>
          </Dialog>
          {connecting?.stage === "authorizing" && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-5 flex items-center gap-3 rounded-2xl border border-[color-mix(in_oklab,var(--a)_35%,transparent)] bg-[color-mix(in_oklab,var(--a)_10%,transparent)] px-4 py-3 text-sm">
              <Smartphone className="size-4 text-accent" />
              Check your phone and tap <b>Allow</b> on the “Allow USB debugging?” prompt.
            </motion.div>
          )}
          {!supported && (
            <div className="mt-5 rounded-2xl border border-[color-mix(in_oklab,var(--warn)_30%,transparent)] bg-[color-mix(in_oklab,var(--warn)_10%,transparent)] px-4 py-3 text-sm text-fg">
              This browser has no WebUSB. Open Orbit in Chrome, Edge, Opera, Brave or Arc to connect a real device. The demo works everywhere.
            </div>
          )}
          {known.length > 0 && (
            <div className="mt-6">
              <div className="mb-2 text-xs font-medium tracking-wide text-faint uppercase">Previously paired</div>
              <div className="flex flex-wrap gap-2">
                {known.map((d) => (
                  <Button key={d.serial} variant="secondary" onClick={() => connectUsbDevice(d)} icon={<Smartphone className="size-4" />}>
                    {d.name} <span className="text-faint">{d.serial}</span>
                  </Button>
                ))}
              </div>
            </div>
          )}
        </motion.div>
        <OrbitArt />
      </div>

      <div className="mt-14 grid grid-cols-1 gap-4 lg:grid-cols-[.8fr_1.4fr]">
        <Card className="p-6">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="size-4 text-accent" /> Three steps to connect
          </div>
          <ol className="space-y-4">
            {[
              ["Enable Developer options", "Settings → About phone → tap Build number 7 times."],
              ["Turn on USB debugging", "Settings → System → Developer options → USB debugging."],
              ["Plug in and press Connect", "Pick your phone in the browser dialog, then tap Allow on the phone."],
            ].map(([t, b], i) => (
              <li key={t} className="flex gap-3.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-grad text-xs font-semibold text-accent-fg">{i + 1}</span>
                <div>
                  <div className="text-sm font-medium">{t}</div>
                  <div className="text-[13px] text-muted">{b}</div>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-5 space-y-2 rounded-xl border border-line bg-panel-2 p-3.5 text-[12.5px] leading-relaxed text-muted">
            <div className="flex gap-2">
              <Lock className="mt-0.5 size-3.5 shrink-0 text-faint" />
              <span>Orbit's ADB key is generated by Web Crypto and stored in this browser only. Orbit has no server; nothing leaves your machine.</span>
            </div>
            <div className="flex gap-2">
              <Check className="mt-0.5 size-3.5 shrink-0 text-faint" />
              <span>
                If a desktop <code className="font-mono text-fg">adb</code> server is running, it owns the USB interface. Run <code className="font-mono text-fg">adb kill-server</code> first. Windows 10/11 binds WinUSB to ADB automatically; vendor drivers (Samsung) can block it. See Drivers &amp; setup.
              </span>
            </div>
          </div>
        </Card>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {FEATURES.map((f, i) => (
            <motion.div key={f.title} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.04, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
              <Card glow className={cx("h-full p-5", f.route && "cursor-pointer")} onClick={f.route ? () => navigate(f.route!) : undefined}>
                <f.icon className="mb-3 size-5 text-accent" strokeWidth={1.8} />
                <div className="text-sm font-semibold">{f.title}</div>
                <div className="mt-1 text-[13px] leading-relaxed text-muted">{f.body}</div>
              </Card>
            </motion.div>
          ))}
        </div>
      </div>
      <button onClick={() => connectDemo()} className="mx-auto mt-10 flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        No phone handy? Explore everything with the simulated device <ArrowRight className="size-4" />
      </button>
    </div>
  );
}

function OrbitArt() {
  return (
    <div className="relative mx-auto hidden aspect-square w-full max-w-[440px] lg:block" aria-hidden>
      <div className="absolute inset-[18%] rounded-full bg-accent opacity-25 blur-[80px]" />
      {[0, 1, 2].map((i) => (
        <motion.div
          key={i}
          className="absolute inset-0 rounded-full border border-line-2"
          style={{ inset: `${i * 11}%`, rotateX: 64, rotateZ: -24 + i * 22 }}
          animate={{ rotateZ: [-24 + i * 22, 336 + i * 22] }}
          transition={{ duration: 26 + i * 8, repeat: Infinity, ease: "linear" }}
        >
          <span className={cx("absolute top-1/2 -left-1.5 size-3 rounded-full shadow-[0_0_20px_var(--a)]", i === 1 ? "bg-[var(--a2)]" : "bg-accent")} />
        </motion.div>
      ))}
      <motion.div
        className="absolute top-[21%] left-[35.5%] h-[58%] w-[29%] rounded-[28px] border border-line-2 bg-panel-solid p-1.5 shadow-[0_40px_80px_-30px_rgb(0_0_0/.6)]"
        animate={{ y: [-8, 8, -8] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
      >
        <div className="relative h-full overflow-hidden rounded-[22px]" style={{ background: "radial-gradient(120% 80% at 20% 10%, var(--a), transparent 60%), radial-gradient(90% 70% at 90% 90%, var(--a2), transparent 60%), #0b0b16" }}>
          <div className="absolute top-2 left-1/2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-black/60" />
          <div className="absolute inset-x-3 top-9 text-[30px] font-extralight tracking-tight text-white">09:41</div>
          <div className="absolute inset-x-3 bottom-5 grid grid-cols-4 gap-2">
            {Array.from({ length: 8 }, (_, i) => (
              <span key={i} className="aspect-square rounded-[9px] bg-white/20 backdrop-blur" style={{ opacity: 0.5 + (i % 3) * 0.2 }} />
            ))}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
