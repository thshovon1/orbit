import type { CameraInfo } from "./types";

export const DEMO_CAMERAS: CameraInfo[] = [
  { id: "0", facing: "back", size: "4000x3000", fps: [15, 24, 30, 60] },
  { id: "1", facing: "front", size: "3648x2736", fps: [15, 24, 30] },
  { id: "2", facing: "back", size: "4000x3000", fps: [15, 24, 30] },
  { id: "3", facing: "back", size: "4000x3000", fps: [15, 30] },
];

/**
 * A procedurally drawn "camera" for the demo device. The front camera shows a softly lit
 * desk with an animated presenter; the back camera a dusk skyline. Rendered on a real canvas
 * so the whole webcam pipeline (effects, PiP, recording, snapshots) is exercised.
 */
export class DemoCamera {
  readonly canvas = document.createElement("canvas");
  frames = 0;
  #raf = 0;
  #ctx: CanvasRenderingContext2D;
  #t0 = performance.now();
  #lastDraw = 0;

  constructor(
    readonly facing: CameraInfo["facing"],
    width: number,
    height: number,
    readonly fps: number,
  ) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.#ctx = this.canvas.getContext("2d")!;
  }

  start() {
    const loop = (now: number) => {
      this.#raf = requestAnimationFrame(loop);
      if (now - this.#lastDraw < 1000 / this.fps - 2) return;
      this.#lastDraw = now;
      this.draw((now - this.#t0) / 1000);
      this.frames++;
    };
    this.#raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.#raf);
  }

  draw(t: number) {
    if (this.facing === "front") this.#front(t);
    else this.#back(t);
    // sensor noise
    const ctx = this.#ctx;
    const { width: w, height: h } = this.canvas;
    ctx.globalAlpha = 0.035;
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? "#fff" : "#000";
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  #front(t: number) {
    const ctx = this.#ctx;
    const { width: w, height: h } = this.canvas;
    const u = h / 720;
    // wall
    const wall = ctx.createLinearGradient(0, 0, w, h);
    wall.addColorStop(0, "#3b3f52");
    wall.addColorStop(1, "#1c1e29");
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, h);
    // window light
    const lx = w * 0.78;
    const glow = ctx.createRadialGradient(lx, h * 0.25, 0, lx, h * 0.25, w * 0.55);
    glow.addColorStop(0, "rgba(255,214,170,.55)");
    glow.addColorStop(1, "rgba(255,214,170,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    // shelf + plants
    ctx.fillStyle = "#2a2d3b";
    ctx.fillRect(w * 0.06, h * 0.32, w * 0.26, 10 * u);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = ["#5b8c6a", "#7aa36f", "#c08457", "#8d7bb8"][i];
      ctx.beginPath();
      ctx.roundRect(w * 0.08 + i * w * 0.06, h * 0.32 - (30 + (i % 2) * 22) * u, 34 * u, (30 + (i % 2) * 22) * u, 6 * u);
      ctx.fill();
    }
    // bokeh lights
    for (let i = 0; i < 9; i++) {
      const bx = (w * (0.1 + i * 0.1) + Math.sin(t * 0.3 + i) * 6 * u) % w;
      const by = h * 0.12 + Math.sin(i * 2.1) * 40 * u;
      const r = (18 + (i % 3) * 10) * u;
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, r);
      g.addColorStop(0, `hsla(${30 + i * 12} 90% 75% / .35)`);
      g.addColorStop(1, "transparent");
      ctx.fillStyle = g;
      ctx.fillRect(bx - r, by - r, r * 2, r * 2);
    }
    // presenter
    const cx = w / 2 + Math.sin(t * 0.7) * 14 * u;
    const cy = h * 0.52 + Math.sin(t * 1.3) * 4 * u;
    // shoulders
    ctx.fillStyle = "#3d6bd6";
    ctx.beginPath();
    ctx.ellipse(cx, h + 40 * u, 250 * u, 230 * u, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = "#e9e3d8";
    ctx.beginPath();
    ctx.moveTo(cx - 46 * u, h - 186 * u);
    ctx.lineTo(cx, h - 120 * u);
    ctx.lineTo(cx + 46 * u, h - 186 * u);
    ctx.fill();
    // neck
    ctx.fillStyle = "#c98f6b";
    ctx.fillRect(cx - 34 * u, cy + 70 * u, 68 * u, 80 * u);
    // head
    const tilt = Math.sin(t * 0.9) * 0.05;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.fillStyle = "#dba07c";
    ctx.beginPath();
    ctx.ellipse(0, 0, 92 * u, 112 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    // hair
    ctx.fillStyle = "#2b1d18";
    ctx.beginPath();
    ctx.ellipse(0, -52 * u, 100 * u, 72 * u, 0, Math.PI, 0);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-70 * u, -10 * u, 26 * u, 64 * u, 0.2, 0, Math.PI * 2);
    ctx.ellipse(70 * u, -10 * u, 26 * u, 64 * u, -0.2, 0, Math.PI * 2);
    ctx.fill();
    // eyes (blink every ~4s)
    const blink = (t % 4.2) < 0.12 ? 0.15 : 1;
    ctx.fillStyle = "#1d1b22";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * 32 * u, 2 * u, 9 * u, 9 * u * blink, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // smile / talking
    const talk = 6 + Math.abs(Math.sin(t * 6)) * 10 * (Math.sin(t * 0.8) > 0 ? 1 : 0.2);
    ctx.fillStyle = "#7a2f2f";
    ctx.beginPath();
    ctx.ellipse(0, 52 * u, 26 * u, talk * u * 0.6, 0, 0, Math.PI);
    ctx.fill();
    ctx.restore();
    // vignette
    const v = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, w * 0.7);
    v.addColorStop(0, "transparent");
    v.addColorStop(1, "rgba(0,0,0,.45)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  }

  #back(t: number) {
    const ctx = this.#ctx;
    const { width: w, height: h } = this.canvas;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#1a2a6c");
    sky.addColorStop(0.55, "#b21f1f");
    sky.addColorStop(1, "#fdbb2d");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // sun
    const sy = h * 0.62 + Math.sin(t * 0.05) * 10;
    const sun = ctx.createRadialGradient(w * 0.62, sy, 0, w * 0.62, sy, h * 0.4);
    sun.addColorStop(0, "rgba(255,240,200,1)");
    sun.addColorStop(0.12, "rgba(255,210,120,.9)");
    sun.addColorStop(1, "transparent");
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
    // clouds drifting
    ctx.fillStyle = "rgba(255,200,180,.18)";
    for (let i = 0; i < 5; i++) {
      const x = ((i * w * 0.31 + t * (12 + i * 4)) % (w + 400)) - 200;
      ctx.beginPath();
      ctx.ellipse(x, h * (0.18 + i * 0.07), 180, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // skyline layers
    const layers: [string, number, number][] = [
      ["#3a1c3f", 0.58, 0.4],
      ["#21122a", 0.68, 0.7],
      ["#0d0812", 0.8, 1],
    ];
    for (const [color, base, par] of layers) {
      ctx.fillStyle = color;
      let x = -((t * 6 * par) % 80);
      let k = Math.floor(base * 100);
      while (x < w) {
        const bw = 40 + ((k * 37) % 70);
        const bh = h * (0.1 + ((k * 53) % 100) / 380);
        ctx.fillRect(x, h * base - bh + h * 0.2, bw, bh + h);
        // lit windows on the nearest layer
        if (par === 1) {
          for (let wy = h * base - bh + h * 0.2 + 10; wy < h; wy += 16)
            for (let wx = x + 6; wx < x + bw - 8; wx += 12)
              if (((wx * 7 + wy * 13 + k) | 0) % 5 === 0) {
                ctx.fillStyle = "rgba(255,210,130,.75)";
                ctx.fillRect(wx, wy, 5, 7);
                ctx.fillStyle = color;
              }
        }
        x += bw + 4;
        k++;
      }
    }
    // a blinking aircraft light
    if (Math.floor(t * 1.5) % 2 === 0) {
      ctx.fillStyle = "#ff5a5a";
      ctx.beginPath();
      ctx.arc(((t * 30) % (w + 100)) - 50, h * 0.22, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export const DEMO_FEATURES = [
  "android.hardware.audio.output",
  "android.hardware.biometrics.face",
  "android.hardware.bluetooth",
  "android.hardware.bluetooth_le",
  "android.hardware.camera",
  "android.hardware.camera.any",
  "android.hardware.camera.autofocus",
  "android.hardware.camera.capability.manual_sensor",
  "android.hardware.camera.capability.raw",
  "android.hardware.camera.concurrent",
  "android.hardware.camera.flash",
  "android.hardware.camera.front",
  "android.hardware.camera.level.full",
  "android.hardware.fingerprint",
  "android.hardware.location.gps",
  "android.hardware.nfc",
  "android.hardware.nfc.hce",
  "android.hardware.nfc.uicc",
  "android.hardware.opengles.aep",
  "android.hardware.ram.normal",
  "android.hardware.screen.landscape",
  "android.hardware.screen.portrait",
  "android.hardware.se.omapi.ese",
  "android.hardware.sensor.accelerometer",
  "android.hardware.sensor.barometer",
  "android.hardware.sensor.compass",
  "android.hardware.sensor.gyroscope",
  "android.hardware.sensor.light",
  "android.hardware.sensor.proximity",
  "android.hardware.sensor.stepcounter",
  "android.hardware.strongbox_keystore",
  "android.hardware.telephony",
  "android.hardware.telephony.ims",
  "android.hardware.touchscreen.multitouch.jazzhand",
  "android.hardware.uwb",
  "android.hardware.vulkan.compute",
  "android.hardware.vulkan.level=1",
  "android.hardware.vulkan.version=4206592",
  "android.hardware.wifi",
  "android.hardware.wifi.aware",
  "android.hardware.wifi.direct",
  "android.hardware.wifi.passpoint",
  "android.hardware.wifi.rtt",
  "android.software.adoptable_storage",
  "android.software.autofill",
  "android.software.device_admin",
  "android.software.freeform_window_management",
  "android.software.home_screen",
  "android.software.ipsec_tunnels",
  "android.software.live_wallpaper",
  "android.software.managed_users",
  "android.software.midi",
  "android.software.picture_in_picture",
  "android.software.print",
  "android.software.secure_lock_screen",
  "android.software.verified_boot",
  "android.software.webview",
  "com.samsung.feature.samsung_experience_mobile",
  "com.samsung.feature.device_category_phone",
];

export const DEMO_SETTINGS: [ns: "global" | "secure" | "system", key: string, value: string][] = [
  ["global", "adb_enabled", "1"],
  ["global", "adb_wifi_enabled", "0"],
  ["global", "airplane_mode_on", "0"],
  ["global", "animator_duration_scale", "1.0"],
  ["global", "auto_time", "1"],
  ["global", "auto_time_zone", "1"],
  ["global", "bluetooth_on", "1"],
  ["global", "boot_count", "212"],
  ["global", "data_roaming", "0"],
  ["global", "development_settings_enabled", "1"],
  ["global", "device_name", "Galaxy S25 Ultra"],
  ["global", "device_provisioned", "1"],
  ["global", "mobile_data", "1"],
  ["global", "private_dns_mode", "hostname"],
  ["global", "private_dns_specifier", "dns.adguard-dns.com"],
  ["global", "stay_on_while_plugged_in", "0"],
  ["global", "transition_animation_scale", "1.0"],
  ["global", "usb_mass_storage_enabled", "1"],
  ["global", "wifi_on", "1"],
  ["global", "window_animation_scale", "1.0"],
  ["secure", "accessibility_enabled", "0"],
  ["secure", "android_id", "4f1c9e0b2a7d61c3"],
  ["secure", "default_input_method", "com.samsung.android.honeyboard/.service.HoneyBoardService"],
  ["secure", "doze_always_on", "1"],
  ["secure", "enabled_notification_listeners", "com.android.systemui/.media.MediaNotificationListener"],
  ["secure", "immersive_mode_confirmations", "confirmed"],
  ["secure", "location_mode", "3"],
  ["secure", "lock_screen_show_notifications", "1"],
  ["secure", "navigation_mode", "2"],
  ["secure", "screensaver_enabled", "0"],
  ["secure", "show_ime_with_hard_keyboard", "0"],
  ["secure", "skip_first_use_hints", "1"],
  ["secure", "ui_night_mode", "2"],
  ["system", "accelerometer_rotation", "1"],
  ["system", "dtmf_tone", "1"],
  ["system", "font_scale", "1.0"],
  ["system", "haptic_feedback_enabled", "1"],
  ["system", "peak_refresh_rate", "120.0"],
  ["system", "min_refresh_rate", "60.0"],
  ["system", "screen_brightness", "128"],
  ["system", "screen_brightness_mode", "1"],
  ["system", "screen_off_timeout", "60000"],
  ["system", "show_touches", "0"],
  ["system", "pointer_location", "0"],
  ["system", "sound_effects_enabled", "1"],
  ["system", "time_12_24", "24"],
  ["system", "vibrate_when_ringing", "1"],
  ["system", "volume_music", "9"],
  ["system", "volume_ring", "11"],
];
