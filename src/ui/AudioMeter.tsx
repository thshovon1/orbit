import { useEffect, useRef } from "react";
import type { AudioOut } from "@/device/types";

/** Live spectrum bars from an AnalyserNode; draws only while mounted and visible. */
export function AudioMeter({ audio, bars = 24, className }: { audio: AudioOut | null; bars?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !audio) return;
    const ctx = c.getContext("2d")!;
    const data = new Uint8Array(audio.analyser.frequencyBinCount);
    let raf = 0;
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--a").trim() || "#8b5cf6";
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) return;
      const dpr = devicePixelRatio || 1;
      const w = c.clientWidth * dpr;
      const h = c.clientHeight * dpr;
      if (c.width !== w || c.height !== h) (c.width = w), (c.height = h);
      audio.analyser.getByteFrequencyData(data);
      ctx.clearRect(0, 0, w, h);
      const bw = w / bars;
      ctx.fillStyle = accent;
      for (let i = 0; i < bars; i++) {
        // log-ish bin spread so low and high frequencies both show
        const bin = Math.min(data.length - 1, Math.floor(Math.pow(i / bars, 1.7) * data.length * 0.8));
        const v = audio.muted ? 0 : data[bin] / 255;
        const bh = Math.max(2 * dpr, v * h);
        ctx.globalAlpha = 0.35 + v * 0.65;
        ctx.beginPath();
        ctx.roundRect(i * bw + bw * 0.18, h - bh, bw * 0.64, bh, 2 * dpr);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [audio, bars]);
  return <canvas ref={ref} className={className} aria-label="Audio level" role="img" />;
}
