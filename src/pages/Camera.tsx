import { AnimatePresence, motion } from "motion/react";
import {
  Aperture,
  Camera as CameraIcon,
  Circle,
  ExternalLink,
  FlipHorizontal2,
  Grid3x3,
  Loader2,
  Mic,
  MicOff,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCw,
  Square,
  SunMedium,
  SwitchCamera,
  Video,
  ZoomIn,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast, useActive } from "@/app/store";
import type { CameraInfo, CameraSession, MirrorStats } from "@/device/types";
import { AudioMeter } from "@/ui/AudioMeter";
import { Badge, Button, Card, CardHeader, cx, download, Empty, Segmented, Switch } from "@/ui/kit";

const RES = {
  "720p": { maxSize: 1280, label: "720p" },
  "1080p": { maxSize: 1920, label: "1080p" },
  "1440p": { maxSize: 2560, label: "1440p" },
  "4k": { maxSize: 3840, label: "4K" },
} as const;
type Res = keyof typeof RES;

interface Fx {
  mirror: boolean;
  rotate: 0 | 90 | 180 | 270;
  zoom: number;
  panX: number;
  panY: number;
  brightness: number;
  contrast: number;
  saturate: number;
  warmth: number;
  vignette: boolean;
  label: string;
}
const DEFAULT_FX: Fx = { mirror: false, rotate: 0, zoom: 1, panX: 0, panY: 0, brightness: 100, contrast: 100, saturate: 100, warmth: 0, vignette: false, label: "" };

const FACING_LABEL: Record<CameraInfo["facing"], string> = { back: "Rear", front: "Front", external: "External" };

export default function CameraPage() {
  const s = useActive();
  const client = s?.client;
  const [cams, setCams] = useState<CameraInfo[] | null>(null);
  const [camErr, setCamErr] = useState<string | null>(null);
  const [camId, setCamId] = useState<string | null>(null);
  const [res, setRes] = useState<Res>("1080p");
  const [fps, setFps] = useState(30);
  const [aspect, setAspect] = useState<"16:9" | "4:3">("16:9");
  const [mic, setMic] = useState(false);
  const [session, setSession] = useState<CameraSession | null>(null);
  const [starting, setStarting] = useState(false);
  const [fx, setFx] = useState<Fx>(DEFAULT_FX);
  const [grid, setGrid] = useState(false);
  const [stats, setStats] = useState<MirrorStats | null>(null);
  const [rec, setRec] = useState<number | null>(null);
  const [pip, setPip] = useState(false);
  const out = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef(fx);
  fxRef.current = fx;
  const sessionRef = useRef<CameraSession | null>(null);
  sessionRef.current = session;
  const recorder = useRef<MediaRecorder | null>(null);
  const pipVideo = useRef<HTMLVideoElement | null>(null);
  const outStream = useRef<MediaStream | null>(null);

  const loadCams = useCallback(async () => {
    if (!client) return;
    setCams(null);
    setCamErr(null);
    try {
      const list = await client.listCameras();
      setCams(list);
      setCamId((cur) => cur ?? list.find((c) => c.facing === "front")?.id ?? list[0]?.id ?? null);
    } catch (e) {
      setCamErr(e instanceof Error ? e.message : String(e));
      setCams([]);
    }
  }, [client]);
  useEffect(() => void loadCams(), [loadCams]);

  const stop = useCallback(async () => {
    recorder.current?.stop();
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {});
    const ses = sessionRef.current;
    setSession(null);
    outStream.current = null;
    await ses?.stop().catch(() => {});
  }, []);
  useEffect(() => () => void sessionRef.current?.stop().catch(() => {}), [client]);

  const start = async (id = camId) => {
    if (!client || !id) return;
    if (sessionRef.current) await stop();
    setStarting(true);
    try {
      const cam = cams?.find((c) => c.id === id);
      const ses = await client.camera({ cameraId: id, facing: cam?.facing, maxSize: RES[res].maxSize, aspect, fps, bitRate: res === "4k" ? 20_000_000 : 10_000_000, mic });
      setSession(ses);
      if (mic && !ses.audio && ses.audioError) toast({ tone: "warn", title: "Microphone unavailable", body: ses.audioError });
      ses.ended.then(() => setSession((c) => (c === ses ? null : c)));
      // front cameras feel natural mirrored, like every video-call app
      setFx((f) => ({ ...f, mirror: cam?.facing === "front" }));
    } catch (e) {
      toast({ tone: "error", title: "Camera failed to start", body: e instanceof Error ? e.message : String(e) });
    } finally {
      setStarting(false);
    }
  };

  /* compositor: source canvas → effects → output canvas (what PiP/recording/pop-out see) */
  useEffect(() => {
    if (!session || !out.current) return;
    const src = session.canvas;
    const dst = out.current;
    const ctx = dst.getContext("2d")!;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const f = fxRef.current;
      const sw = src.width || 1;
      const sh = src.height || 1;
      const rot = f.rotate % 180 !== 0;
      const ow = rot ? sh : sw;
      const oh = rot ? sw : sh;
      if (dst.width !== ow || dst.height !== oh) (dst.width = ow), (dst.height = oh);
      ctx.save();
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, ow, oh);
      const warm = f.warmth;
      ctx.filter = `brightness(${f.brightness}%) contrast(${f.contrast}%) saturate(${f.saturate}%)${warm ? ` sepia(${Math.abs(warm) * 0.4}%) hue-rotate(${warm < 0 ? 180 : 0}deg)` : ""}`;
      ctx.translate(ow / 2, oh / 2);
      ctx.rotate((f.rotate * Math.PI) / 180);
      ctx.scale(f.mirror ? -f.zoom : f.zoom, f.zoom);
      ctx.translate(-sw / 2 - f.panX * sw * 0.5 * (1 - 1 / f.zoom), -sh / 2 - f.panY * sh * 0.5 * (1 - 1 / f.zoom));
      ctx.drawImage(src, 0, 0);
      ctx.restore();
      if (f.vignette) {
        const g = ctx.createRadialGradient(ow / 2, oh / 2, Math.min(ow, oh) * 0.35, ow / 2, oh / 2, Math.max(ow, oh) * 0.7);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(1, "rgba(0,0,0,.55)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, ow, oh);
      }
      if (f.label) {
        const u = oh / 720;
        ctx.font = `600 ${26 * u}px "Geist Variable", system-ui, sans-serif`;
        const tw = ctx.measureText(f.label).width;
        const x = 36 * u;
        const y = oh - 56 * u;
        ctx.fillStyle = "rgba(10,10,16,.62)";
        ctx.beginPath();
        ctx.roundRect(x - 16 * u, y - 34 * u, tw + 32 * u + 8 * u, 50 * u, 12 * u);
        ctx.fill();
        ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--a").trim() || "#8b5cf6";
        ctx.fillRect(x - 16 * u, y - 34 * u, 5 * u, 50 * u);
        ctx.fillStyle = "#fff";
        ctx.fillText(f.label, x + 4 * u, y);
      }
    };
    draw();
    const t = setInterval(() => setStats(session.stats()), 1000);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(t);
    };
  }, [session]);

  const outputStream = () => {
    if (!outStream.current && out.current) {
      const v = out.current.captureStream(fps);
      session?.audio?.stream.getAudioTracks().forEach((t) => v.addTrack(t));
      outStream.current = v;
    }
    return outStream.current;
  };

  const snapshot = () =>
    out.current?.toBlob((b) => {
      if (!b) return;
      download(b, `orbit-camera-${Date.now()}.png`);
      toast({ tone: "success", title: "Photo saved" });
    }, "image/png");

  const toggleRecord = () => {
    if (rec) return recorder.current?.stop();
    const stream = outputStream();
    if (!stream) return;
    const type = ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4;codecs=avc1", "video/webm;codecs=vp9,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12_000_000 });
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = () => {
      setRec(null);
      recorder.current = null;
      const blob = new Blob(chunks, { type: type.split(";")[0] || "video/webm" });
      if (blob.size) download(blob, `orbit-camera-${Date.now()}.${type.includes("mp4") ? "mp4" : "webm"}`);
    };
    mr.start(1000);
    recorder.current = mr;
    setRec(Date.now());
  };

  const togglePip = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return;
      }
      const stream = outputStream();
      if (!stream) return;
      const v = (pipVideo.current ??= Object.assign(document.createElement("video"), { muted: true, playsInline: true }));
      v.srcObject = stream;
      await v.play();
      await v.requestPictureInPicture();
      setPip(true);
      v.addEventListener("leavepictureinpicture", () => setPip(false), { once: true });
    } catch (e) {
      toast({ tone: "error", title: "Picture-in-picture unavailable", body: e instanceof Error ? e.message : String(e) });
    }
  };

  const popOut = () => {
    const stream = outputStream();
    if (!stream) return;
    const w = window.open("", "orbit-camera-feed", "popup,width=1280,height=720");
    if (!w) return toast({ tone: "warn", title: "Pop-up blocked", body: "Allow pop-ups for Orbit, or use picture-in-picture." });
    w.document.title = "Orbit Camera — clean feed";
    w.document.body.style.cssText = "margin:0;background:#000;display:grid;place-items:center;height:100vh;overflow:hidden";
    w.document.body.replaceChildren();
    const v = w.document.createElement("video");
    v.autoplay = true;
    v.muted = true;
    v.playsInline = true;
    v.style.cssText = "width:100vw;height:100vh;object-fit:contain";
    v.srcObject = stream;
    w.document.body.append(v);
    void v.play().catch(() => {});
  };

  const patch = (p: Partial<Fx>) => setFx((f) => ({ ...f, ...p }));
  const selected = cams?.find((c) => c.id === camId);

  if (!s) return null;
  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-4 pb-24 md:px-6 md:pb-6 xl:flex-row">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <Card className="relative overflow-hidden p-3">
          <div className="relative grid aspect-video w-full place-items-center overflow-hidden rounded-[14px] bg-black">
            {session ? (
              <>
                <canvas ref={out} className="h-full w-full object-contain" />
                {grid && (
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    {Array.from({ length: 9 }, (_, i) => (
                      <div key={i} className="border border-white/15" />
                    ))}
                  </div>
                )}
                <div className="absolute top-3 left-3 flex gap-1.5">
                  <Badge tone="emerald" dot className="!bg-black/55 backdrop-blur">
                    Live
                  </Badge>
                  {selected && <Badge className="!bg-black/55 !text-white/80 backdrop-blur">{FACING_LABEL[selected.facing]} · {stats ? `${stats.width}×${stats.height}` : "…"}</Badge>}
                  {pip && <Badge tone="info" className="!bg-black/55 backdrop-blur">In PiP</Badge>}
                </div>
                {rec && (
                  <div className="absolute top-3 right-3 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white backdrop-blur">
                    <span className="size-2 animate-pulse rounded-full bg-red-500" /> REC <Elapsed since={rec} />
                  </div>
                )}
              </>
            ) : (
              <Empty
                className="text-white/80"
                icon={starting ? <Loader2 className="spinner" /> : <Video />}
                title={starting ? "Opening camera…" : "Camera is off"}
                body={starting ? "Starting the scrcpy camera source on the phone." : "Stream any of the phone's cameras in up to 4K. Needs Android 12+."}
                action={
                  !starting && (
                    <Button variant="primary" icon={<Play className="size-4" />} onClick={() => start()} disabled={!camId}>
                      Start camera
                    </Button>
                  )
                }
              />
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {session ? (
              <Button variant="danger" icon={<Square className="size-3.5" />} onClick={stop}>
                Stop
              </Button>
            ) : (
              <Button variant="primary" loading={starting} icon={<Play className="size-4" />} onClick={() => start()} disabled={!camId}>
                Start
              </Button>
            )}
            <Button icon={<Aperture className="size-4" />} onClick={snapshot} disabled={!session}>
              Photo
            </Button>
            <Button icon={rec ? <Square className="size-3.5 text-bad" /> : <Circle className="size-4 text-bad" />} onClick={toggleRecord} disabled={!session}>
              {rec ? "Stop recording" : "Record"}
            </Button>
            <Button icon={<PictureInPicture2 className="size-4" />} onClick={togglePip} disabled={!session}>
              {pip ? "Exit PiP" : "Picture-in-picture"}
            </Button>
            <Button icon={<ExternalLink className="size-4" />} onClick={popOut} disabled={!session} title="Open a clean window to share or capture">
              Clean feed window
            </Button>
            <div className="ml-auto flex items-center gap-2">
              {session?.audio && <AudioMeter audio={session.audio} className="h-7 w-28" bars={18} />}
              <Button size="icon" variant={grid ? "outline" : "ghost"} onClick={() => setGrid((g) => !g)} aria-label="Grid overlay" title="Rule-of-thirds grid (preview only)">
                <Grid3x3 className="size-4" />
              </Button>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader icon={<ExternalLink />} title="Use it in Zoom, Meet, Teams or OBS" subtitle="Browsers can't install a system camera driver, so pick one of these" />
          <div className="grid gap-3 px-5 pb-5 text-sm md:grid-cols-3">
            <Tip n="1" title="Share the clean feed">
              Click <b>Clean feed window</b>, then in your meeting choose <i>Share screen → Window → Orbit Camera</i>. Works in every meeting app with no installs.
            </Tip>
            <Tip n="2" title="A real webcam via OBS">
              In OBS add a <i>Window Capture</i> of the clean feed, then <i>Start Virtual Camera</i>. "OBS Virtual Camera" then shows up as a webcam in every app.
            </Tip>
            <Tip n="3" title="Record locally">
              <b>Record</b> saves the processed feed (effects, lower-third and mic audio included) as MP4 or WebM. <b>Photo</b> saves a full-resolution PNG.
            </Tip>
          </div>
        </Card>
      </div>

      <div className="flex w-full shrink-0 flex-col gap-4 xl:w-[330px]">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-sm font-semibold">Camera</div>
            <Button size="icon-sm" variant="ghost" onClick={loadCams} aria-label="Rescan cameras" title="Rescan cameras">
              <RefreshCw className="size-3.5" />
            </Button>
          </div>
          {cams === null ? (
            <div className="flex items-center gap-2 py-3 text-sm text-muted">
              <Loader2 className="size-4 spinner" /> Asking the phone for its cameras…
            </div>
          ) : camErr ? (
            <div className="rounded-xl border border-[color-mix(in_oklab,var(--warn)_30%,transparent)] bg-[color-mix(in_oklab,var(--warn)_8%,transparent)] p-3 text-xs text-muted">{camErr}</div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {cams.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setCamId(c.id);
                    if (session) void start(c.id);
                  }}
                  className={cx(
                    "rounded-xl border p-2.5 text-left transition-colors",
                    c.id === camId ? "border-[color-mix(in_oklab,var(--a)_55%,transparent)] bg-[color-mix(in_oklab,var(--a)_10%,transparent)]" : "border-line bg-panel-2 hover:border-line-2",
                  )}
                >
                  <div className="flex items-center gap-1.5 text-[13px] font-medium">
                    {c.facing === "front" ? <SwitchCamera className="size-3.5 text-accent" /> : <CameraIcon className="size-3.5 text-accent" />}
                    {FACING_LABEL[c.facing]} <span className="text-faint">#{c.id}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-faint">
                    {(() => {
                      const [w, h] = c.size.split("x").map(Number);
                      return `${((w * h) / 1e6).toFixed(0)} MP · up to ${Math.max(...(c.fps.length ? c.fps : [30]))} fps`;
                    })()}
                  </div>
                </button>
              ))}
            </div>
          )}
          <div className="mt-4 space-y-3">
            <Field label="Resolution">
              <Segmented size="sm" value={res} onChange={setRes} options={(Object.keys(RES) as Res[]).map((k) => ({ value: k, label: RES[k].label }))} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Frame rate">
                <Segmented size="sm" value={String(fps)} onChange={(v) => setFps(Number(v))} options={["24", "30", "60"].map((v) => ({ value: v, label: v }))} />
              </Field>
              <Field label="Aspect">
                <Segmented size="sm" value={aspect} onChange={setAspect} options={[{ value: "16:9", label: "16:9" }, { value: "4:3", label: "4:3" }]} />
              </Field>
            </div>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 text-muted">{mic ? <Mic className="size-4" /> : <MicOff className="size-4" />} Phone microphone</span>
              <Switch checked={mic} onChange={setMic} label="Phone microphone" />
            </label>
            {session && (
              <Button className="w-full" onClick={() => start()} icon={<RefreshCw className="size-3.5" />}>
                Apply &amp; restart stream
              </Button>
            )}
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-sm font-semibold">Studio</div>
            <Button size="sm" variant="ghost" onClick={() => setFx((f) => ({ ...DEFAULT_FX, mirror: f.mirror }))}>
              Reset
            </Button>
          </div>
          <div className="mb-3 grid grid-cols-2 gap-2">
            <Button size="sm" variant={fx.mirror ? "outline" : "secondary"} icon={<FlipHorizontal2 className="size-3.5" />} onClick={() => patch({ mirror: !fx.mirror })}>
              Mirror
            </Button>
            <Button size="sm" icon={<RotateCw className="size-3.5" />} onClick={() => patch({ rotate: ((fx.rotate + 90) % 360) as Fx["rotate"] })}>
              Rotate {fx.rotate}°
            </Button>
          </div>
          <Slider icon={<ZoomIn />} label="Zoom" value={fx.zoom} min={1} max={4} step={0.05} fmt={(v) => `${v.toFixed(1)}×`} onChange={(zoom) => patch({ zoom })} />
          <AnimatePresence initial={false}>
            {fx.zoom > 1 && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <Slider label="Pan ←→" value={fx.panX} min={-1} max={1} step={0.02} fmt={(v) => v.toFixed(2)} onChange={(panX) => patch({ panX })} />
                <Slider label="Pan ↑↓" value={fx.panY} min={-1} max={1} step={0.02} fmt={(v) => v.toFixed(2)} onChange={(panY) => patch({ panY })} />
              </motion.div>
            )}
          </AnimatePresence>
          <Slider icon={<SunMedium />} label="Exposure" value={fx.brightness} min={50} max={160} step={1} fmt={(v) => `${v}%`} onChange={(brightness) => patch({ brightness })} />
          <Slider label="Contrast" value={fx.contrast} min={50} max={160} step={1} fmt={(v) => `${v}%`} onChange={(contrast) => patch({ contrast })} />
          <Slider label="Saturation" value={fx.saturate} min={0} max={200} step={1} fmt={(v) => `${v}%`} onChange={(saturate) => patch({ saturate })} />
          <Slider label="Warmth" value={fx.warmth} min={-50} max={50} step={1} fmt={(v) => (v > 0 ? `+${v}` : `${v}`)} onChange={(warmth) => patch({ warmth })} />
          <label className="mt-2 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted">Soft vignette</span>
            <Switch checked={fx.vignette} onChange={(vignette) => patch({ vignette })} label="Soft vignette" />
          </label>
          <div className="mt-3">
            <div className="mb-1.5 text-xs text-muted">Lower-third name tag</div>
            <input
              value={fx.label}
              onChange={(e) => patch({ label: e.target.value.slice(0, 48) })}
              placeholder="e.g. Alex Rivera · Product"
              className="h-9 w-full rounded-xl border border-line bg-panel-2 px-3 text-sm outline-none placeholder:text-faint focus:border-[color-mix(in_oklab,var(--a)_60%,transparent)]"
            />
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-2 text-sm font-semibold">Telemetry</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <Hud label="Frame rate" value={stats ? `${stats.fps.toFixed(0)} fps` : "–"} />
            <Hud label="Sensor out" value={stats ? `${stats.width}×${stats.height}` : "–"} />
            <Hud label="Frames" value={stats ? stats.frames.toLocaleString() : "–"} />
            <Hud label="Audio" value={session?.audio ? `${(session.audio.latency() * 1000).toFixed(0)} ms` : mic ? "n/a" : "off"} />
          </div>
          <div className="mt-2 truncate text-[11px] text-faint">{stats?.codec ?? "Decoder idle"}</div>
        </Card>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-xs text-muted">{label}</div>
      {children}
    </div>
  );
}

function Slider({ label, value, min, max, step, fmt, onChange, icon }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void; icon?: React.ReactNode }) {
  return (
    <label className="mt-2 block">
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 text-muted [&_svg]:size-3.5">
          {icon}
          {label}
        </span>
        <span className="tabular text-faint">{fmt(value)}</span>
      </div>
      <input type="range" className="range w-full" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
    </label>
  );
}

function Tip({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-panel-2 p-4">
      <div className="mb-1.5 flex items-center gap-2 font-medium">
        <span className="grid size-5 place-items-center rounded-full bg-accent-grad text-[11px] text-accent-fg">{n}</span>
        {title}
      </div>
      <p className="text-[13px] leading-relaxed text-muted">{children}</p>
    </div>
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

function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, []);
  const s = Math.floor((Date.now() - since) / 1000);
  return <span className="tabular">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}</span>;
}
