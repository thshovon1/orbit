/**
 * Tiny shared harness for Orbit's end-to-end suites (no test framework).
 *
 *   step(name, fn)    runs one check, prints "PASS name" or "FAIL name - reason"
 *   finish()          prints a summary and returns the exit code
 *
 * Playwright is not a project dependency: it is resolved from the normal module path,
 * then NODE_PATH, then the global npm root (`npm install -g playwright@<version>`).
 */
const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..", "..");
const OUT_ROOT = path.join(__dirname, ".out");

function loadPlaywright() {
  try {
    return require("playwright");
  } catch {}
  try {
    const globalRoot = execSync("npm root -g", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return require(path.join(globalRoot, "playwright"));
  } catch {}
  console.error("Playwright not found. Install it outside package.json, e.g.:\n  npm install -g playwright && npx playwright install chromium");
  process.exit(2);
}

/** Fresh screenshot folder: tests/e2e/.out/<suite> */
function outDir(suite) {
  const dir = path.join(OUT_ROOT, suite);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function createRunner(suite) {
  const results = [];
  const consoleErrors = [];
  const started = Date.now();
  const only = process.env.ORBIT_E2E_ONLY ? new RegExp(process.env.ORBIT_E2E_ONLY, "i") : null;

  async function step(name, fn) {
    if (only && !only.test(name)) {
      console.log(`SKIP ${name} (ORBIT_E2E_ONLY)`);
      return;
    }
    const t0 = Date.now();
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`PASS ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    } catch (e) {
      const msg = (e && e.message ? e.message : String(e)).split("\n")[0];
      results.push({ name, ok: false, msg });
      console.log(`FAIL ${name} - ${msg}`);
    }
  }

  function skip(name, why) {
    console.log(`SKIP ${name} (${why})`);
  }

  /** Attach console/pageerror listeners: any error-level message fails the suite. */
  function watch(page, label = "page") {
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(`[${label} console] ${m.text()}`);
    });
    page.on("pageerror", (e) => consoleErrors.push(`[${label} pageerror] ${e.message}`));
  }

  function finish() {
    const failed = results.filter((r) => !r.ok);
    if (consoleErrors.length) {
      console.log(`FAIL console errors (${consoleErrors.length}):`);
      for (const e of consoleErrors) console.log("  " + e);
    } else {
      console.log("PASS no console errors");
    }
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    const ok = failed.length === 0 && consoleErrors.length === 0 && results.length > 0;
    console.log(
      `\n${suite}: ${results.length - failed.length}/${results.length} steps passed, ${consoleErrors.length} console errors, ${secs}s` +
        `\nRESULT ${ok ? "PASS" : "FAIL"}`,
    );
    return ok ? 0 : 1;
  }

  return { step, skip, watch, finish, consoleErrors };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function requireBuild() {
  if (!fs.existsSync(path.join(ROOT, "dist", "index.html"))) {
    console.error("dist/ is missing: run `npx vite build` first.");
    process.exit(2);
  }
}

module.exports = { ROOT, loadPlaywright, outDir, createRunner, assert, requireBuild };
