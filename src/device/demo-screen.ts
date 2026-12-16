/**
 * Renders an interactive, animated phone UI into a canvas so screen mirroring can be
 * explored without hardware. Responds to taps, scrolls, keys, text, rotation and power.
 */
export interface DemoScreenState {
  app: DemoApp | null;
  shade: boolean;
  screenOn: boolean;
  landscape: boolean;
  typed: string;
  scrollY: number;
}

export interface DemoApp {
  name: string;
  hue: number;
  glyph: string;
}

export const DEMO_APPS: DemoApp[] = [
  { name: "Phone", hue: 145, glyph: "☏" },
  { name: "Messages", hue: 210, glyph: "✉" },
  { name: "Camera", hue: 0, glyph: "◉" },
  { name: "Gallery", hue: 320, glyph: "▦" },
  { name: "Clock", hue: 260, glyph: "◷" },
  { name: "Calendar", hue: 25, glyph: "▤" },
  { name: "Notes", hue: 45, glyph: "✎" },
  { name: "Music", hue: 285, glyph: "♫" },
  { name: "Maps", hue: 165, glyph: "⌖" },
  { name: "Weather", hue: 195, glyph: "☀" },
  { name: "Files", hue: 220, glyph: "▣" },
  { name: "Settings", hue: 230, glyph: "⚙" },
  { name: "Browser", hue: 190, glyph: "◍" },
  { name: "Mail", hue: 5, glyph: "@" },
  { name: "Wallet", hue: 150, glyph: "▭" },
  { name: "Health", hue: 350, glyph: "♥" },
  { name: "Store", hue: 200, glyph: "▶" },
  { name: "Podcasts", hue: 275, glyph: "◎" },
  { name: "Translate", hue: 215, glyph: "文" },
  { name: "Recorder", hue: 10, glyph: "●" },
];

const DOCK = [0, 1, 12, 2];
const GRID_APPS = DEMO_APPS.map((_, i) => i).filter((i) => !DOCK.includes(i));

interface Ripple {
  x: number;
  y: number;
  t: number;
}

export class DemoScreen {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  state: DemoScreenState = { app: null, shade: false, screenOn: true, landscape: false, typed: "", scrollY: 0 };
  frames = 0;
  #raf = 0;
  #ripples: Ripple[] = [];
  #appOpenAt = 0;
  #shadeAt = 0;
  #down: { x: number; y: number; t: number; sy: number } | null = null;
  #resize = new Set<(w: number, h: number) => void>();
  #battery = () => 78;
  #tint = "rgba(124,92,255,.55)";

  constructor(battery?: () => number, hue?: number) {
    if (hue !== undefined) this.#tint = `hsla(${hue} 100% 68% / .55)`;
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d")!;
    if (battery) this.#battery = battery;
    this.#applySize();
  }

  get width() {
    return this.canvas.width;
  }
  get height() {
    return this.canvas.height;
  }

  onResize(cb: (w: number, h: number) => void) {
    this.#resize.add(cb);
    return () => this.#resize.delete(cb);
  }

  #applySize() {
    const [w, h] = this.state.landscape ? [1200, 540] : [540, 1200];
    this.canvas.width = w;
    this.canvas.height = h;
    this.#resize.forEach((cb) => cb(w, h));
  }

  start() {
    const loop = (t: number) => {
      this.draw(t);
      this.frames++;
      this.#raf = requestAnimationFrame(loop);
    };
    this.#raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.#raf);
  }

  // ---------- input ----------
  touch(action: "down" | "move" | "up", nx: number, ny: number) {
    const x = nx * this.width;
    const y = ny * this.height;
    if (!this.state.screenOn) {
      if (action === "up") this.state.screenOn = true;
      return;
    }
    if (action === "down") {
      this.#down = { x, y, t: performance.now(), sy: this.state.scrollY };
      this.#ripples.push({ x, y, t: performance.now() });
      return;
    }
    if (!this.#down) return;
    const dy = y - this.#down.y;
    if (action === "move") {
      if (this.state.app) this.state.scrollY = Math.max(0, this.#down.sy - dy);
      return;
    }
    // up
    const start = this.#down;
    this.#down = null;
    const dist = Math.hypot(x - start.x, y - start.y);
    if (this.state.shade) {
      if (dy < -60 || y > this.height * 0.62) this.setShade(false);
      return;
    }
    if (start.y < 60 && dy > 80) return this.setShade(true);
    if (start.y > this.height - 60 && dy < -80) return this.key("home");
    if (dist > 18) return;
    if (!this.state.app) {
      const hit = this.#hitIcon(x, y);
      if (hit !== null) this.open(DEMO_APPS[hit]);
    }
  }

  scroll(dy: number) {
    if (this.state.app) this.state.scrollY = Math.max(0, this.state.scrollY + dy * 40);
  }

  key(k: string) {
    if (k === "power") {
      this.state.screenOn = !this.state.screenOn;
      return;
    }
    this.state.screenOn = true;
    if (k === "back") {
      if (this.state.shade) this.setShade(false);
      else if (this.state.app) this.state.app = null;
      else this.state.typed = "";
    } else if (k === "home") {
      this.state.app = null;
      this.setShade(false);
    } else if (k === "recents") {
      this.state.app = null;
    }
  }

  text(t: string) {
    this.state.typed = (this.state.typed + t).slice(-40);
  }

  backspace() {
    this.state.typed = this.state.typed.slice(0, -1);
  }

  rotate() {
    this.state.landscape = !this.state.landscape;
    this.#applySize();
  }

  setShade(open: boolean) {
    if (this.state.shade !== open) this.#shadeAt = performance.now();
    this.state.shade = open;
  }

  open(app: DemoApp) {
    this.state.app = app;
    this.state.scrollY = 0;
    this.#appOpenAt = performance.now();
  }

  // ---------- layout ----------
  #grid() {
    const { width: w, height: h } = this;
    const cols = this.state.landscape ? 8 : 4;
    const rows = this.state.landscape ? 2 : 3;
    const top = this.state.landscape ? 150 : 455;
    const size = this.state.landscape ? 78 : 84;
    const gapX = (w - cols * size) / (cols + 1);
    const gapY = this.state.landscape ? 54 : 58;
    const cells: { i: number; x: number; y: number; s: number }[] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const i = GRID_APPS[r * cols + c];
        if (i === undefined) continue;
        cells.push({ i, x: gapX + c * (size + gapX), y: top + r * (size + gapY), s: size });
      }
    // dock
    const dockY = h - (this.state.landscape ? 100 : 150);
    DOCK.forEach((i, k) => {
      const dGap = (w - 4 * size) / 5;
      cells.push({ i, x: dGap + k * (size + dGap), y: dockY, s: size });
    });
    return cells;
  }

  #hitIcon(x: number, y: number): number | null {
    for (const c of this.#grid()) if (x >= c.x && x <= c.x + c.s && y >= c.y && y <= c.y + c.s + 24) return c.i;
    return null;
  }

  // ---------- drawing ----------
  draw(t: number) {
    const { ctx, width: w, height: h } = this;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    if (!this.state.screenOn) {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      return;
    }
    this.#wallpaper(t);
    if (this.state.app) this.#app(t);
    else this.#home(t);
    this.#statusBar();
    this.#shade(t);
    this.#ripplesDraw(t);
    // gesture pill
    ctx.fillStyle = "rgba(255,255,255,.75)";
    roundRect(ctx, w / 2 - 60, h - 18, 120, 6, 3);
    ctx.fill();
  }

  #wallpaper(t: number) {
    const { ctx, width: w, height: h } = this;
    ctx.fillStyle = "#0b0b1a";
    ctx.fillRect(0, 0, w, h);
    const s = t / 6000;
    const blobs: [number, number, number, string][] = [
      [0.2 + 0.1 * Math.sin(s), 0.25 + 0.05 * Math.cos(s * 1.3), 0.75, this.#tint],
      [0.85 + 0.08 * Math.cos(s * 0.8), 0.55 + 0.08 * Math.sin(s), 0.7, "rgba(34,211,197,.35)"],
      [0.35 + 0.1 * Math.sin(s * 1.7), 0.95, 0.8, "rgba(255,92,160,.35)"],
    ];
    for (const [bx, by, r, col] of blobs) {
      const g = ctx.createRadialGradient(bx * w, by * h, 0, bx * w, by * h, r * Math.max(w, h));
      g.addColorStop(0, col);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }

  #statusBar() {
    const { ctx, width: w } = this;
    const now = new Date();
    ctx.fillStyle = "rgba(255,255,255,.95)";
    ctx.font = "600 22px Geist Variable, system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }), 28, 30);
    // battery
    const lvl = this.#battery();
    ctx.strokeStyle = "rgba(255,255,255,.9)";
    ctx.lineWidth = 2;
    roundRect(ctx, w - 70, 20, 40, 20, 5);
    ctx.stroke();
    ctx.fillRect(w - 28, 26, 3, 8);
    ctx.fillStyle = lvl < 20 ? "#ff5c7a" : "rgba(255,255,255,.95)";
    roundRect(ctx, w - 67, 23, 34 * (lvl / 100), 14, 3);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.95)";
    ctx.font = "500 18px Geist Variable, system-ui";
    ctx.textAlign = "right";
    ctx.fillText(`${Math.round(lvl)}%`, w - 78, 31);
    // wifi bars
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = `rgba(255,255,255,${i < 3 ? 0.95 : 0.35})`;
      ctx.fillRect(w - 150 + i * 9, 38 - (i + 1) * 5, 6, (i + 1) * 5);
    }
  }

  #home(t: number) {
    const { ctx, width: w } = this;
    const now = new Date();
    const land = this.state.landscape;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#fff";
    ctx.font = `200 ${land ? 72 : 116}px Geist Variable, system-ui`;
    ctx.fillText(now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }), 36, land ? 120 : 210);
    ctx.font = "500 24px Geist Variable, system-ui";
    ctx.fillStyle = "rgba(255,255,255,.8)";
    ctx.fillText(now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }), 40, land ? 150 : 255);

    if (!land) {
      // weather widget
      glass(ctx, 36, 290, w - 72, 130, 32);
      ctx.fillStyle = "#fff";
      ctx.font = "300 54px Geist Variable, system-ui";
      ctx.fillText("21°", 66, 375);
      ctx.font = "500 20px Geist Variable, system-ui";
      ctx.fillStyle = "rgba(255,255,255,.75)";
      ctx.fillText("Partly cloudy", 168, 352);
      ctx.fillText("H 24°  L 15°", 168, 384);
      const sx = w - 110,
        sy = 355;
      ctx.fillStyle = "#ffd36b";
      ctx.beginPath();
      ctx.arc(sx, sy, 26 + Math.sin(t / 700) * 2, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const c of this.#grid()) this.#icon(DEMO_APPS[c.i], c.x, c.y, c.s, !DOCK.includes(c.i) || !land);

    // search pill
    if (!land) {
      const y = this.height - 236;
      glass(ctx, 36, y, w - 72, 64, 32);
      ctx.fillStyle = this.state.typed ? "#fff" : "rgba(255,255,255,.6)";
      ctx.font = "500 22px Geist Variable, system-ui";
      ctx.textBaseline = "middle";
      const caret = Math.floor(t / 530) % 2 ? "|" : "";
      ctx.fillText(this.state.typed ? this.state.typed + caret : "Search  ·  type on your keyboard", 70, y + 33);
    }
  }

  #icon(app: DemoApp, x: number, y: number, s: number, label: boolean) {
    const { ctx } = this;
    const g = ctx.createLinearGradient(x, y, x + s, y + s);
    g.addColorStop(0, `hsl(${app.hue} 85% 64%)`);
    g.addColorStop(1, `hsl(${(app.hue + 40) % 360} 80% 46%)`);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.35)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = g;
    roundRect(ctx, x, y, s, s, s * 0.3);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,.18)";
    roundRect(ctx, x, y, s, s / 2, s * 0.3);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `600 ${s * 0.42}px Geist Variable, system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(app.glyph, x + s / 2, y + s / 2 + 2);
    if (label) {
      ctx.font = "500 18px Geist Variable, system-ui";
      ctx.fillStyle = "rgba(255,255,255,.92)";
      ctx.fillText(app.name, x + s / 2, y + s + 22);
    }
    ctx.textAlign = "left";
  }

  #app(t: number) {
    const { ctx, width: w, height: h } = this;
    const app = this.state.app!;
    const p = Math.min(1, (t - this.#appOpenAt) / 260);
    const e = 1 - Math.pow(1 - p, 3);
    ctx.save();
    ctx.globalAlpha = e;
    const scale = 0.9 + 0.1 * e;
    ctx.translate(w / 2, h / 2);
    ctx.scale(scale, scale);
    ctx.translate(-w / 2, -h / 2);
    ctx.fillStyle = "#0f1016";
    ctx.fillRect(0, 0, w, h);
    const head = ctx.createLinearGradient(0, 0, w, 260);
    head.addColorStop(0, `hsl(${app.hue} 80% 55%)`);
    head.addColorStop(1, `hsl(${(app.hue + 50) % 360} 75% 40%)`);
    ctx.fillStyle = head;
    ctx.fillRect(0, 0, w, 240);
    ctx.fillStyle = "#fff";
    ctx.font = "700 44px Geist Variable, system-ui";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(app.name, 36, 190);
    ctx.font = "500 20px Geist Variable, system-ui";
    ctx.fillStyle = "rgba(255,255,255,.8)";
    ctx.fillText("Swipe or scroll · Back returns home", 38, 222);
    ctx.beginPath();
    ctx.rect(0, 240, w, h - 240);
    ctx.clip();
    const sy = this.state.scrollY;
    for (let i = 0; i < 24; i++) {
      const y = 270 + i * 128 - sy;
      if (y < 160 || y > h) continue;
      ctx.fillStyle = "rgba(255,255,255,.06)";
      roundRect(ctx, 28, y, w - 56, 108, 24);
      ctx.fill();
      ctx.fillStyle = `hsl(${(app.hue + i * 17) % 360} 70% 60%)`;
      ctx.beginPath();
      ctx.arc(84, y + 54, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.92)";
      ctx.font = "600 22px Geist Variable, system-ui";
      ctx.fillText(`${app.name} item ${i + 1}`, 134, y + 46);
      ctx.fillStyle = "rgba(255,255,255,.5)";
      ctx.font = "400 18px Geist Variable, system-ui";
      ctx.fillText("Simulated content rendered by Orbit", 134, y + 76);
    }
    ctx.restore();
  }

  #shade(t: number) {
    const { ctx, width: w, height: h } = this;
    const since = t - this.#shadeAt;
    const p = Math.min(1, since / 240);
    const amt = this.state.shade ? 1 - Math.pow(1 - p, 3) : 1 - p;
    if (amt <= 0.001) return;
    const ph = h * 0.6;
    ctx.save();
    ctx.fillStyle = `rgba(6,8,14,${0.55 * amt})`;
    ctx.fillRect(0, 0, w, h);
    ctx.translate(0, -ph * (1 - amt));
    ctx.fillStyle = "rgba(24,26,38,.96)";
    roundRect(ctx, 0, 0, w, ph, 40);
    ctx.fill();
    const tiles = ["Wi-Fi", "Bluetooth", "Flashlight", "Rotate", "Do not disturb", "Battery saver", "Hotspot", "Location"];
    const cols = this.state.landscape ? 4 : 2;
    const tw = (w - 36 * (cols + 1)) / cols;
    tiles.forEach((name, i) => {
      const x = 36 + (i % cols) * (tw + 36);
      const y = 80 + Math.floor(i / cols) * 96;
      if (y + 80 > ph) return;
      const on = i % 3 !== 2;
      ctx.fillStyle = on ? "hsl(252 90% 72%)" : "rgba(255,255,255,.1)";
      roundRect(ctx, x, y, tw, 76, 38);
      ctx.fill();
      ctx.fillStyle = on ? "#14102a" : "#fff";
      ctx.font = "600 20px Geist Variable, system-ui";
      ctx.textBaseline = "middle";
      ctx.fillText(name, x + 28, y + 38);
    });
    ctx.restore();
  }

  #ripplesDraw(t: number) {
    const { ctx } = this;
    this.#ripples = this.#ripples.filter((r) => t - r.t < 500);
    for (const r of this.#ripples) {
      const p = (t - r.t) / 500;
      ctx.fillStyle = `rgba(255,255,255,${0.35 * (1 - p)})`;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 14 + 60 * p, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
}

function glass(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.fillStyle = "rgba(255,255,255,.12)";
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.18)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
