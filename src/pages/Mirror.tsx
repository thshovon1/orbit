import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  BellRing,
  Camera,
  Circle,
  ClipboardPaste,
  Expand,
  Home,
  Keyboard,
  Layers,
  Loader2,
  MonitorOff,
  Play,
  Power,
  RotateCw,
  Square,
  Upload,
  Volume1,
  Volume2,
  VolumeX,
  Speaker,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast, useActive, useSettings, withToast } from "@/app/store";
import type { MirrorSession, MirrorStats, NavKey } from "@/device/types";
import { AudioMeter } from "@/ui/AudioMeter";
import { Badge, Button, Card, cx, download, Empty, Segmented, Switch } from "@/ui/kit";

const QUALITY = {
  fast: { maxSize: 1024, bitRate: 4_000_000, label: "Fast" },
  balanced: { maxSize: 1600, bitRate: 8_000_000, label: "Balanced" },
  crisp: { maxSize: 2400, bitRate: 16_000_000, label: "Crisp" },
  native: { maxSize: 0, bitRate: 24_000_000, label: "Native" },
} as const;

// Browser KeyboardEvent.code → Android keycode for non-text keys.
const KEYCODES: Record<string, number> = {
  Backspace: 67,
  Enter: 66,
  Tab: 61,
  ArrowLeft: 21,
  ArrowRight: 22,
  ArrowUp: 19,
  ArrowDown: 20,
  Delete: 112,
  Home: 122,
  End: 123,
  PageUp: 92,
  PageDown: 93,
};

export default function Mirror() {
  const s = useActive();
  const settings = useSettings();
  const [session, setSession] = useState<MirrorSession | null>(null);
  const [starting, setStarting] = useState(false);
  const [size, setSize] = useState({ w: 9, h: 19.5 });
  const [stats, setStats] = useState<MirrorStats | null>(null);
  const [keys, setKeys] = useState(true);
  const [screenOff, setScreenOff] = useState(false);
  const [rec, setRec] = useState<{ started: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [touches, setTouches] = useState<{ id: number; x: number; y: number }[]>([]);
  const [vol, setVol] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasHost = useRef<HTMLDivElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const sessionRef = useRef<MirrorSession | null>(null);
  sessionRef.current = session;

  const client = s?.client;

  const start = useCallback(async () => {
    if (!client) return;
    setStarting(true);
    try {
      const q = QUALITY[settings.mirrorQuality];
      const ses = await client.mirror({ maxSize: q.maxSize, bitRate: q.bitRate, maxFps: settings.mirrorFps, turnScreenOff: false, audio: settings.mirrorAudio });
      if (ses.audio) {
        ses.audio.volume = vol;
        ses.audio.muted = muted;
      } else if (settings.mirrorAudio && ses.audioError) toast({ tone: "warn", title: "Mirroring without audio", body: ses.audioError });
      setSession(ses);
      setSize({ w: ses.size.width, h: ses.size.height });
      ses.onResize((w, h) => setSize({ w, h }));
      ses.ended.then(() => setSession((cur) => (cur === ses ? null : cur)));
    } catch (e) {
      toast({ tone: "error", title: "Mirroring failed to start", body: e instanceof Error ? e.message : String(e) });
    } finally {
      setStarting(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, settings.mirrorQuality, settings.mirrorFps, settings.mirrorAudio]);

  useEffect(() => {
    if (!session?.audio) return;
    session.audio.volume = vol;
    session.audio.muted = muted;
  }, [session, vol, muted]);

  const stop = useCallback(async () => {
    recorder.current?.stop();
    const ses = sessionRef.current;
    setSession(null);
    await ses?.stop().catch(() => {});
  }, []);

  // attach canvas
  useEffect(() => {
    if (!session || !canvasHost.current) return;
    const c = session.canvas;
    c.className = "block h-full w-full";
    c.style.imageRendering = "auto";
    canvasHost.current.replaceChildren(c);
    const t = setInterval(() => setStats(session.stats()), 1000);
    return () => clearInterval(t);
  }, [session]);

  // stop on unmount / device change
  useEffect(() => () => void sessionRef.current?.stop().catch(() => {}), [client]);

  // auto-start
  useEffect(() => {
    if (client && !sessionRef.current) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  const norm = (e: React.PointerEvent | React.WheelEvent) => {
    const r = canvasHost.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };

  const onPointer = (e: React.PointerEvent, action: "down" | "move" | "up") => {
    if (!session) return;
    if (action === "move" && e.buttons === 0) return;
    if (action === "down") (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const { x, y } = norm(e);
    session.touch(action, x, y, e.pointerId);
    if (settings.showTouches) setTouches((t) => (action === "up" ? t.filter((p) => p.id !== e.pointerId) : [...t.filter((p) => p.id !== e.pointerId), { id: e.pointerId, x, y }]));
    stageRef.current?.focus({ preventScroll: true });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!session || !keys) return;
    if (e.metaKey || (e.ctrlKey && e.key !== "v")) return;
    if (e.ctrlKey && e.key === "v") return; // handled by onPaste
    e.preventDefault();
    if (e.key === "Escape") return session.key("back");
    const code = KEYCODES[e.key];
    if (code) {
      session.keycode(code, "down");
      session.keycode(code, "up");
    } else if (e.key.length === 1) session.text(e.key);
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const t = e.clipboardData.getData("text");
    if (t && session) {
      e.preventDefault();
      session.setClipboard(t);
      toast({ tone: "success", title: "Pasted into device", body: t.length > 60 ? t.slice(0, 60) + "…" : t });
    }
  };

  const nav = (k: NavKey) => session?.key(k);

  const snapshot = async () => {
    const blob = await session?.snapshot();
    if (!blob) return toast({ tone: "error", title: "No frame to capture yet" });
    download(blob, `orbit-mirror-${Date.now()}.png`);
    try {
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      toast({ tone: "success", title: "Screenshot saved and copied" });
    } catch {
      toast({ tone: "success", title: "Screenshot saved" });
    }
  };

  const toggleRecord = () => {
    if (rec) {
      recorder.current?.stop();
      return;
    }
    if (!session) return;
    const stream = session.canvas.captureStream(settings.mirrorFps);
    session.audio?.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    const type = ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4;codecs=avc1", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12_000_000 });
    const chunks: Blob[] = [];
    mr.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
    mr.onstop = () => {
      setRec(null);
      recorder.current = null;
      const blob = new Blob(chunks, { type: type.split(";")[0] || "video/webm" });
      if (blob.size) {
        download(blob, `orbit-recording-${Date.now()}.${type.includes("mp4") ? "mp4" : "webm"}`);
        toast({ tone: "success", title: "Recording saved" });
      }
    };
    mr.start(1000);
    recorder.current = mr;
    setRec({ started: Date.now() });
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!client) return;
    for (const f of Array.from(e.dataTransfer.files)) {
      if (/\.apk$/i.test(f.name)) await withToast(`Installing ${f.name}…`, (p) => client.installApk(f, (x) => p(x.sent / x.total)), `Installed ${f.name}`);
      else await withToast(`Sending ${f.name}…`, (p) => client.push("/sdcard/Download", f, (x) => p(x.sent / x.total)), `${f.name} → /sdcard/Download`);
    }
  };

  const fullscreen = () => void stageRef.current?.parentElement?.requestFullscreen?.();
  const portrait = size.h >= size.w;

  if (!s) return null;

  return (
    <div className="mx-auto flex h-full max-w-[1400px] flex-col gap-4 px-4 pb-24 md:px-6 md:pb-6 lg:flex-row">
      {/* Stage */}
      <Card
        className="relative flex min-h-[520px] flex-1 items-center justify-center overflow-hidden p-4"
        onDragOver={(e) => (e.preventDefault(), setDragging(true))}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_45%,color-mix(in_oklab,var(--a)_12%,transparent),transparent_70%)]" />
        {session ? (
          <div
            ref={stageRef}
            tabIndex={0}
            data-capture-keys={keys ? "" : undefined}
            onKeyDown={onKey}
            onPaste={onPaste}
            className="relative outline-none"
            style={{ aspectRatio: `${size.w} / ${size.h}`, height: portrait ? "min(calc(100vh - 190px), 100%)" : undefined, width: portrait ? undefined : "min(100%, 1100px)", maxHeight: "calc(100vh - 190px)", maxWidth: "100%" }}
          >
            {/* bezel */}
            <div className="absolute -inset-[10px] rounded-[38px] border border-line-2 bg-[linear-gradient(145deg,#2a2c36,#0d0e13)] shadow-[0_50px_100px_-40px_rgb(0_0_0/.8),inset_0_1px_0_rgb(255_255_255/.12)]" />
            <div
              ref={canvasHost}
              className="relative h-full w-full touch-none overflow-hidden rounded-[28px] bg-black select-none"
              onPointerDown={(e) => onPointer(e, "down")}
              onPointerMove={(e) => onPointer(e, "move")}
              onPointerUp={(e) => onPointer(e, "up")}
              onPointerCancel={(e) => onPointer(e, "up")}
              onWheel={(e) => {
                const { x, y } = norm(e);
                session.scroll(x, y, Math.sign(e.deltaX), Math.sign(e.deltaY));
              }}
              onContextMenu={(e) => (e.preventDefault(), session.key("back"))}
            />
            {touches.map((t) => (
              <span key={t.id} className="pointer-events-none absolute size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/80 bg-white/25" style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }} />
            ))}
            {rec && (
              <div className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white backdrop-blur">
                <span className="size-2 animate-pulse rounded-full bg-red-500" /> REC <RecTimer since={rec.started} />
              </div>
            )}
          </div>
        ) : (
          <Empty
            icon={starting ? <Loader2 className="spinner" /> : <Play />}
            title={starting ? "Starting mirror…" : "Mirroring is stopped"}
            body={starting ? (s.client.transport !== "demo" ? "Pushing the scrcpy server and opening the video stream." : "Spinning up the simulated display.") : "Start a low-latency H.264 stream of the device screen with full touch and keyboard control."}
            action={!starting && <Button variant="primary" icon={<Play className="size-4" />} onClick={start}>Start mirroring</Button>}
          />
        )}
        <AnimatePresence>
          {dragging && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-3 z-10 grid place-items-center rounded-[18px] border-2 border-dashed border-[var(--a)] bg-[color-mix(in_oklab,var(--a)_12%,var(--bg))]/80 backdrop-blur">
              <div className="text-center">
                <Upload className="mx-auto mb-2 size-8 text-accent" />
                <div className="font-semibold">Drop to install APKs or send files</div>
                <div className="text-sm text-muted">Other files land in /sdcard/Download</div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Card>

      {/* Controls */}
      <div className="flex w-full shrink-0 flex-col gap-4 lg:w-[300px]">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-sm font-semibold">Stream</div>
            {session ? <Badge tone="emerald" dot>Live</Badge> : <Badge>Idle</Badge>}
          </div>
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-xs text-muted">Quality</div>
              <Segmented size="sm" value={settings.mirrorQuality} onChange={(v) => settings.set({ mirrorQuality: v })} options={Object.entries(QUALITY).map(([k, v]) => ({ value: k as keyof typeof QUALITY, label: v.label }))} />
            </div>
            <div>
              <div className="mb-1.5 text-xs text-muted">Max frame rate</div>
              <Segmented size="sm" value={String(settings.mirrorFps)} onChange={(v) => settings.set({ mirrorFps: Number(v) })} options={["30", "60", "90", "120"].map((v) => ({ value: v, label: v }))} />
            </div>
            <div className="flex gap-2 pt-1">
              {session ? (
                <>
                  <Button className="flex-1" variant="danger" icon={<Square className="size-3.5" />} onClick={stop}>
                    Stop
                  </Button>
                  <Button className="flex-1" onClick={async () => (await stop(), void start())} title="Apply quality changes">
                    Restart
                  </Button>
                </>
              ) : (
                <Button className="flex-1" variant="primary" loading={starting} icon={<Play className="size-4" />} onClick={start}>
                  Start
                </Button>
              )}
            </div>
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Speaker className="size-4 text-accent" /> Audio
            </div>
            <Switch checked={settings.mirrorAudio} onChange={(v) => settings.set({ mirrorAudio: v })} label="Forward device audio" />
          </div>
          {session?.audio ? (
            <div className="space-y-2.5">
              <AudioMeter audio={session.audio} className="h-10 w-full" bars={32} />
              <div className="flex items-center gap-2">
                <Button size="icon-sm" variant="ghost" onClick={() => setMuted((m) => !m)} aria-label={muted ? "Unmute" : "Mute"}>
                  {muted || vol === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
                </Button>
                <input type="range" className="range flex-1" min={0} max={1} step={0.01} value={muted ? 0 : vol} onChange={(e) => (setVol(Number(e.target.value)), setMuted(false))} aria-label="Volume" />
                <span className="tabular w-9 text-right text-xs text-faint">{Math.round((muted ? 0 : vol) * 100)}%</span>
              </div>
              <div className="text-[11px] text-faint">
                {session.audio.codec} · {(session.audio.latency() * 1000).toFixed(0)} ms buffer · included in recordings
              </div>
            </div>
          ) : (
            <div className="text-xs leading-relaxed text-faint">
              {settings.mirrorAudio ? (session ? (session.audioError ?? "No audio stream.") : "Device audio plays here when mirroring starts (Android 11+).") : "Audio forwarding is off. Turn it on and restart the stream."}
            </div>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-3 text-sm font-semibold">Device controls</div>
          <div className="grid grid-cols-3 gap-2">
            <Ctl icon={<ArrowLeft />} label="Back" onClick={() => nav("back")} disabled={!session} />
            <Ctl icon={<Home />} label="Home" onClick={() => nav("home")} disabled={!session} />
            <Ctl icon={<Layers />} label="Recents" onClick={() => nav("recents")} disabled={!session} />
            <Ctl icon={<Volume1 />} label="Vol −" onClick={() => nav("volume-down")} disabled={!session} />
            <Ctl icon={<Volume2 />} label="Vol +" onClick={() => nav("volume-up")} disabled={!session} />
            <Ctl icon={<Power />} label="Power" onClick={() => nav("power")} disabled={!session} />
            <Ctl icon={<RotateCw />} label="Rotate" onClick={() => session?.rotate()} disabled={!session} />
            <Ctl icon={<BellRing />} label="Shade" onClick={() => session?.notifications(true)} disabled={!session} />
            <Ctl
              icon={<ClipboardPaste />}
              label="Paste"
              disabled={!session}
              onClick={async () => {
                try {
                  const t = await navigator.clipboard.readText();
                  if (t) session?.setClipboard(t);
                  toast({ tone: "success", title: "Clipboard sent to device" });
                } catch {
                  toast({ tone: "warn", title: "Press Ctrl+V on the screen instead", body: "The browser blocked clipboard access." });
                }
              }}
            />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Ctl icon={<Camera />} label="Capture" onClick={snapshot} disabled={!session} />
            <Ctl icon={rec ? <Square className="text-bad" /> : <Circle className="text-bad" />} label={rec ? "Stop rec" : "Record"} onClick={toggleRecord} disabled={!session} active={!!rec} />
            <Ctl icon={<Expand />} label="Full" onClick={fullscreen} disabled={!session} />
          </div>
          <div className="mt-4 space-y-3 border-t border-line pt-4 text-sm">
            <label className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-muted">
                <Keyboard className="size-4" /> Type into device
              </span>
              <Switch checked={keys} onChange={setKeys} label="Keyboard capture" />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-muted">
                <MonitorOff className="size-4" /> Phone screen off
              </span>
              <Switch
                checked={screenOff}
                disabled={!session}
                onChange={(v) => {
                  setScreenOff(v);
                  session?.screenPower(!v);
                }}
                label="Phone screen off"
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span className="text-muted">Show touches</span>
              <Switch checked={settings.showTouches} onChange={(v) => settings.set({ showTouches: v })} label="Show touches" />
            </label>
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-2 text-sm font-semibold">Telemetry</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <Hud label="Frame rate" value={stats ? `${stats.fps.toFixed(0)} fps` : "–"} />
            <Hud label="Resolution" value={stats ? `${stats.width}×${stats.height}` : "–"} />
            <Hud label="Frames" value={stats ? stats.frames.toLocaleString() : "–"} />
            <Hud label="Skipped" value={stats ? stats.dropped.toLocaleString() : "–"} />
          </div>
          <div className="mt-2 truncate text-[11px] text-faint">{stats?.codec ?? "Decoder idle"}</div>
          <div className="mt-3 text-[11px] leading-relaxed text-faint">Click the screen to focus, then type. Right-click = Back, Esc = Back, wheel scrolls, Ctrl+V pastes. Drop APKs to install.</div>
        </Card>
      </div>
    </div>
  );
}

function Ctl({ icon, label, onClick, disabled, active }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean; active?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "flex flex-col items-center gap-1 rounded-xl border border-line bg-panel-2 py-2.5 text-[11px] text-muted transition-all hover:border-line-2 hover:bg-panel-3 hover:text-fg active:scale-95 disabled:opacity-40 [&_svg]:size-[18px]",
        active && "border-[color-mix(in_oklab,var(--danger)_40%,transparent)] text-fg",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function Hud({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-panel-2 px-2.5 py-2">
      <div className="text-faint">{label}</div>
      <div className="tabular mt-0.5 font-semibold text-fg">{value}</div>
    </div>
  );
}

function RecTimer({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, []);
  const s = Math.floor((Date.now() - since) / 1000);
  return <span className="tabular">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}</span>;
}
