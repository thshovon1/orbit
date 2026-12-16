#!/usr/bin/env node
/**
 * Orbit web end-to-end suite: drives the production build (`vite preview`) in Chromium
 * against the simulated demo device and demo bootloader.
 *
 *   npx vite build && node tests/e2e/web.spec.cjs        (or: npm run test:e2e)
 *
 * Env: ORBIT_E2E_PORT (default 4306), ORBIT_E2E_HEADED=1, ORBIT_E2E_ONLY=<regex of step names>.
 * Screenshots: tests/e2e/.out/web. Exits non-zero on any failed step or console error.
 */
const { spawn } = require("node:child_process");
const http = require("node:http");
const path = require("node:path");
const { ROOT, loadPlaywright, outDir, createRunner, assert, requireBuild } = require("./lib.cjs");
const { makeFixtures } = require("./fixtures.cjs");

const PORT = Number(process.env.ORBIT_E2E_PORT || 4306);
const BASE = `http://127.0.0.1:${PORT}/`;

function startPreview() {
  const vite = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
  const proc = spawn(process.execPath, [vite, "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stdout.on("data", (d) => (log += d));
  proc.stderr.on("data", (d) => (log += d));
  const ready = new Promise((resolve, reject) => {
    const deadline = Date.now() + 30_000;
    proc.on("exit", (code) => reject(new Error(`vite preview exited (${code}):\n${log}`)));
    const poll = () => {
      http
        .get(BASE, (res) => {
          res.resume();
          res.statusCode === 200 ? resolve() : retry();
        })
        .on("error", retry);
    };
    const retry = () => (Date.now() > deadline ? reject(new Error(`vite preview not ready on ${BASE}:\n${log}`)) : setTimeout(poll, 150));
    poll();
  });
  return { proc, ready };
}

async function main() {
  requireBuild();
  const { chromium } = loadPlaywright();
  const out = outDir("web");
  const fixtures = makeFixtures();
  const fx = (name) => path.join(fixtures.dir, name);
  const { step, watch, finish } = createRunner("web");

  const server = startPreview();
  const stopServer = () => server.proc.exitCode === null && server.proc.kill("SIGTERM");
  process.on("exit", () => {
    stopServer();
    fixtures.cleanup();
  });
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130));
  await server.ready;
  console.log(`vite preview on ${BASE}`);

  const browser = await chromium.launch({
    headless: process.env.ORBIT_E2E_HEADED !== "1",
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  ctx.setDefaultTimeout(10_000);
  const page = await ctx.newPage();
  watch(page);
  const shot = (name, opts = {}) => page.screenshot({ path: path.join(out, `${name}.png`), ...opts });
  const go = async (route, wait = 1200) => {
    await page.evaluate((r) => (location.hash = "#/" + r), route);
    await page.waitForTimeout(wait);
  };
  const closeOverlays = async () => {
    for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");
  };

  await page.goto(BASE);
  await page.getByRole("button", { name: "Try the demo device" }).waitFor({ timeout: 15_000 });
  await shot("00-welcome", { fullPage: true });

  await step("wifi dialog", async () => {
    await page.getByRole("button", { name: "Connect over Wi-Fi" }).click();
    await page.getByLabel("Bridge URL").waitFor();
    await shot("01-wifi");
    await page.keyboard.press("Escape");
  });

  await step("catalog search + device drawer", async () => {
    await go("catalog", 1500);
    await page.getByText(/devices$/).first().waitFor({ timeout: 20_000 });
    const search = page.getByPlaceholder(/Search name, model number/);
    await search.fill("SM-S938B");
    await page.getByText("Galaxy S25 Ultra").first().click();
    await page.getByText("Codenames", { exact: true }).waitFor();
    await shot("02-catalog-drawer");
    await page.keyboard.press("Escape");
    await search.fill("");
    await page.waitForTimeout(400);
    await shot("03-catalog");
  });

  await step("drivers: udev rules + PowerShell script", async () => {
    await go("drivers", 1000);
    await page.getByText("USB inspector").waitFor();
    await shot("04-drivers", { fullPage: true });
    await page.getByRole("tab", { name: "Linux" }).click();
    await page.getByText("51-android.rules").first().waitFor();
    const rules = await page.locator("pre").last().innerText();
    assert(rules.includes('ATTR{idVendor}=="18d1"'), "udev rule for Google (18d1) missing");
    await page.getByRole("tab", { name: "Windows" }).click();
    const ps = await page.locator("pre").first().innerText();
    assert(ps.includes("pnputil") && ps.includes("360b01d3"), "PowerShell driver script incomplete");
    await page.getByRole("button", { name: /Wireless ADB won't connect/ }).click();
    await shot("05-drivers-win", { fullPage: true });
  });

  await step("fastboot demo: locked refusal, unlock, flash, console, factory zip", async () => {
    await go("fastboot", 800);
    await shot("06-fastboot-empty");
    await page.getByRole("button", { name: "Try the demo bootloader" }).click();
    await page.getByText("Bootloader variables").waitFor();
    await page.waitForTimeout(600);
    await page.locator("input[type=file]").first().setInputFiles(fx("boot.img"));
    await page.waitForTimeout(200);
    const part = await page.getByPlaceholder("e.g. boot").inputValue();
    assert(part === "boot", `partition not guessed from file name: "${part}"`);
    // flashing while locked must be refused
    await page.getByRole("button", { name: "Flash", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Flash" }).click();
    await page.waitForTimeout(800);
    // unlock with typed confirmation, then flash again
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    await page.getByRole("dialog").locator("input").fill("UNLOCK");
    await page.getByRole("button", { name: "Unlock bootloader" }).click();
    await page.getByText("Unlocked").first().waitFor();
    await page.getByRole("button", { name: "Flash", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Flash" }).click();
    await page.waitForTimeout(2500);
    // raw console
    await page.getByPlaceholder(/getvar product/).fill("getvar product");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(600);
    // OEM factory zip
    await page.locator('input[type=file][accept=".zip"]').setInputFiles(fx("factory.zip"));
    await page.getByRole("button", { name: "Flash all" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Flash and wipe" }).click();
    await page.getByText("Factory image flashed — rebooting").first().waitFor({ timeout: 25_000 }).catch(() => {});
    const log = await page.locator(".font-mono.text-\\[12px\\].leading-relaxed").innerText();
    assert(log.includes("Flashing is not allowed"), "flash while locked was not refused");
    assert(log.includes("tokay"), "console `getvar product` returned no product");
    assert(log.includes("Factory image flashed"), "factory zip flash did not complete: " + log.slice(-300));
    await shot("07-fastboot", { fullPage: true });
  });

  await step("demo device + mirror with audio", async () => {
    await go("overview", 600);
    await page.getByRole("button", { name: "Try the demo device" }).click();
    await page.waitForTimeout(2500);
    await go("mirror", 2000);
    await page.getByText(/ms buffer/).first().waitFor({ timeout: 8000 });
    await shot("08-mirror");
  });

  await step("webcam: camera switch, mic, overlays, photo download", async () => {
    await go("camera", 1500);
    await page.getByRole("button", { name: /Front #1/ }).click();
    await page.getByRole("switch", { name: "Phone microphone" }).click();
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForTimeout(2000);
    await page.getByPlaceholder(/Alex Rivera/).fill("Sam Taylor · Design");
    await page.getByRole("slider", { name: "Zoom" }).fill("1.6");
    await page.getByRole("switch", { name: "Soft vignette" }).click();
    await page.waitForTimeout(1000);
    await shot("09-camera");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Photo" }).click()]);
    assert(/\.png$/i.test(dl.suggestedFilename()), "photo is not a PNG: " + dl.suggestedFilename());
    await page.getByRole("button", { name: "Rear #0" }).click();
    await page.waitForTimeout(2000);
    await shot("10-camera-rear");
  });

  await step("system settings edit, properties, features", async () => {
    await go("system", 1200);
    await page.getByText("window_animation_scale").first().waitFor();
    await page.getByTitle("Click to edit").first().click();
    await page.locator("form input").first().fill("0.5");
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await page.waitForTimeout(800);
    await shot("11-system");
    await page.getByRole("tab", { name: "Properties" }).click();
    await page.waitForTimeout(600);
    await shot("12-props");
    await page.getByRole("tab", { name: "Hardware features" }).click();
    await page.waitForTimeout(600);
    await shot("13-features");
  });

  await step("apps: xapk install, permission toggle, apk backup", async () => {
    await go("apps", 2000);
    await page.locator("input[type=file]").setInputFiles(fx("demo.xapk"));
    await page.getByText(/Installed demo.xapk/).first().waitFor({ timeout: 8000 });
    await page.getByPlaceholder(/Search/).first().fill("whatsapp");
    await page.waitForTimeout(500);
    await page.getByText("com.whatsapp").first().click();
    await page.getByText("Runtime permissions").waitFor();
    await page.waitForTimeout(600);
    const sw = page.getByRole("switch", { name: /permission/ }).first();
    const before = await sw.getAttribute("aria-checked");
    await sw.click();
    await page.waitForTimeout(600);
    assert(before !== (await sw.getAttribute("aria-checked")), "permission toggle did not change");
    await shot("14-app-drawer");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save", exact: true }).click()]);
    assert(/\.apks?$/i.test(dl.suggestedFilename()), "backup is not an APK: " + dl.suggestedFilename());
  });

  await step("toolbox wireless section", async () => {
    await closeOverlays();
    await go("toolbox", 1200);
    await page.locator("#wireless").scrollIntoViewIfNeeded();
    await shot("15-toolbox-wireless");
  });

  await browser.close();
  return finish();
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.log("FAIL web suite crashed - " + (e && e.stack ? e.stack : e));
    console.log("RESULT FAIL");
    process.exit(1);
  },
);
