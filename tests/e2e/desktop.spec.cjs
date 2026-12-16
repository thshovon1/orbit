#!/usr/bin/env node
/**
 * Orbit desktop (Electron) end-to-end suite, run from source with Playwright's _electron.
 *
 *   npx vite build && node tests/e2e/desktop.spec.cjs              (or: npm run test:desktop)
 *   Linux without a display:  xvfb-run -a node tests/e2e/desktop.spec.cjs
 *
 * Covers the welcome copy, the in-app USB picker, the built-in Wi-Fi relay's error path,
 * the clean-feed popup, the device catalog and the fastboot demo under the app's CSP.
 *
 * Env:
 *   ORBIT_E2E_ADB=1         also download Google platform-tools and start/stop a real adb
 *                           server (needs network; binds port 5037; off by default)
 *   ORBIT_E2E_NO_SANDBOX=1  pass --no-sandbox (automatic when running as root)
 *   ORBIT_E2E_ONLY=<regex>  run only matching steps
 * Screenshots: tests/e2e/.out/desktop. Fresh --user-data-dir per run.
 */
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { ROOT, loadPlaywright, outDir, createRunner, assert, requireBuild } = require("./lib.cjs");
const { makeFixtures } = require("./fixtures.cjs");

const WITH_ADB = process.env.ORBIT_E2E_ADB === "1";

/** A localhost port with nothing listening on it. */
function closedPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function main() {
  requireBuild();
  const { _electron: electron } = loadPlaywright();
  const out = outDir("desktop");
  const fixtures = makeFixtures();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-e2e-userdata-"));
  const { step, skip, watch, finish } = createRunner("desktop");
  const mainErrors = [];

  const executablePath = require(path.join(ROOT, "node_modules", "electron"));
  const asRoot = typeof process.getuid === "function" && process.getuid() === 0;
  const args = [...(asRoot || process.env.ORBIT_E2E_NO_SANDBOX === "1" ? ["--no-sandbox"] : []), `--user-data-dir=${userData}`, ROOT];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;

  const app = await electron.launch({ executablePath, args, cwd: ROOT, env, timeout: 60_000 });
  process.on("exit", () => {
    try {
      app.process().kill();
    } catch {}
    fs.rmSync(userData, { recursive: true, force: true });
    fixtures.cleanup();
  });
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130));

  // Main-process stderr: Chromium's own "[pid:...:ERROR:...]" log lines are environment noise
  // (dbus, GPU, audio); anything else that mentions an error comes from Orbit's main process.
  app.process().stderr.on("data", (d) => {
    for (const line of String(d).split("\n")) {
      if (!line.trim() || /^\[\d+:\d+\/[\d.]+:(ERROR|WARNING|INFO|VERBOSE\d?):/.test(line)) continue;
      if (/error|exception|unhandled/i.test(line)) mainErrors.push(line.trim());
    }
  });

  const win = await app.firstWindow();
  win.setDefaultTimeout(10_000);
  watch(win, "window");
  const shot = (name, page = win) => page.screenshot({ path: path.join(out, `${name}.png`) });
  const route = async (r) => {
    await win.evaluate((x) => (location.hash = "#/" + x), r);
    await win.waitForTimeout(600);
  };
  const nav = (name) => win.getByRole("button", { name }).first().click();

  await step("welcome copy + native bridge", async () => {
    await win.waitForLoadState("domcontentloaded");
    await win.getByText("on your desktop.").waitFor({ timeout: 20_000 });
    assert(win.url().startsWith("app://orbit"), "not served from app://orbit: " + win.url());
    const info = await win.evaluate(() => window.orbitNative.info());
    assert(info && info.bridgeUrl, "orbitNative.info() has no bridgeUrl");
    await shot("01-welcome");
  });

  await step("in-app USB picker opens and cancels", async () => {
    await win.getByRole("button", { name: "Connect over USB" }).click();
    await win.getByText("Choose a USB device").waitFor();
    await shot("02-usb-picker");
    await win.getByRole("button", { name: "Cancel" }).click();
    await win.getByText("Choose a USB device").waitFor({ state: "hidden" });
  });

  await step("Wi-Fi through the built-in relay: closed port reports an error", async () => {
    const port = await closedPort();
    await win.getByRole("button", { name: "Connect over Wi-Fi" }).first().click();
    await win.getByRole("tab", { name: /IP address/ }).click();
    await win.getByLabel("Device address").fill(`127.0.0.1:${port}`);
    await win.getByRole("button", { name: "Connect", exact: true }).click();
    await win.getByText("Wireless connection failed").first().waitFor({ timeout: 20_000 });
    await shot("03-wifi-error");
    await win.keyboard.press("Escape");
  });

  if (WITH_ADB) {
    await step("[adb] download platform-tools and start the server", async () => {
      await nav(/Drivers & setup/);
      await win.getByText("ADB engine").waitFor();
      await win.getByRole("button", { name: "Download platform-tools" }).click();
      await win.getByRole("dialog").getByRole("button", { name: "Download", exact: true }).click();
      await win.getByText(/adb .* installed/).waitFor({ timeout: 180_000 });
      const start = win.getByRole("button", { name: "Start server" });
      await start.or(win.getByText("Server running")).first().waitFor({ timeout: 15_000 });
      if (await start.count()) await start.click();
      await win.getByText("Server running").waitFor({ timeout: 30_000 });
      await win.getByText("No phones yet").waitFor({ timeout: 15_000 });
      await shot("04-adb-engine");
    });
    await step("[adb] 'Use adb server' with no phone, pairing against a closed port", async () => {
      await route("overview");
      await win.getByText("on your desktop.").waitFor();
      await win.getByText("Use adb server").click();
      await win.getByText("Couldn't connect through adb").waitFor({ timeout: 15_000 });
      await win.getByText("Connect over Wi-Fi").first().click();
      await win.getByText("Pairing code · Android 11+").waitFor();
      await win.getByLabel("Pairing address").fill(`127.0.0.1:${await closedPort()}`);
      await win.getByLabel("Pairing code").fill("123456");
      await win.getByRole("button", { name: "Pair", exact: true }).click();
      await win.getByText("Pairing failed").first().waitFor({ timeout: 30_000 });
      await shot("05-wifi-pair");
      await win.keyboard.press("Escape");
    });
  } else {
    skip("[adb] platform-tools download, adb server, pairing", "set ORBIT_E2E_ADB=1");
  }

  await step("demo device + webcam clean-feed popup", async () => {
    await route("overview");
    await win.getByRole("button", { name: "Try the demo device" }).click();
    await win.getByText("Galaxy S25 Ultra").first().waitFor({ timeout: 15_000 });
    await nav(/Webcam/);
    await win.getByRole("button", { name: "Start", exact: true }).click();
    const clean = win.getByRole("button", { name: "Clean feed window" });
    await clean.waitFor({ timeout: 15_000 });
    const [popup] = await Promise.all([app.waitForEvent("window"), clean.click()]);
    watch(popup, "clean-feed");
    await popup.waitForFunction(() => {
      const v = document.querySelector("video");
      return !!v && v.readyState >= 2;
    }, null, { timeout: 10_000 });
    await shot("06-clean-feed", popup);
    await popup.close();
    await shot("07-camera");
  });

  await step("settings shows the desktop card", async () => {
    await nav(/^Settings/);
    await win.getByText("Desktop app").first().waitFor();
    await shot("08-settings");
  });

  await step("catalog + scrcpy-server under the app CSP", async () => {
    await route("catalog");
    await win.getByText("42,666").first().waitFor({ timeout: 20_000 });
    const bytes = await win.evaluate(async () => (await (await fetch("./scrcpy-server")).arrayBuffer()).byteLength);
    assert(bytes > 10_000, "scrcpy-server fetch returned " + bytes + " bytes");
    await shot("09-catalog");
  });

  await step("fastboot demo bootloader under the app CSP", async () => {
    await route("fastboot");
    await win.getByRole("button", { name: "Try the demo bootloader" }).click();
    await win.getByText("Bootloader variables").waitFor();
    await win.getByText("tokay").first().waitFor({ timeout: 15_000 });
    await win.locator("input[type=file]").first().setInputFiles(path.join(fixtures.dir, "boot.img"));
    const part = await win.getByPlaceholder("e.g. boot").inputValue();
    assert(part === "boot", `partition not guessed from file name: "${part}"`);
    await shot("10-fastboot");
  });

  if (WITH_ADB) {
    await step("[adb] stop the server", async () => {
      await nav(/Drivers & setup/);
      await win.getByRole("button", { name: "Stop server" }).click();
      await win.getByRole("button", { name: "Start server" }).waitFor({ timeout: 20_000 });
    });
  }

  await app.close();
  if (mainErrors.length) {
    await step("main process stderr has no errors", async () => {
      throw new Error(mainErrors.slice(0, 5).join(" | "));
    });
  }
  return finish();
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.log("FAIL desktop suite crashed - " + (e && e.stack ? e.stack : e));
    console.log("RESULT FAIL");
    process.exit(1);
  },
);
