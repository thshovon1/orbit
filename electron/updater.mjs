/**
 * Update notice: asks GitHub for the latest Orbit release and tells the page when it's
 * newer than this build. Nothing is downloaded or installed here; the page offers a link.
 * Automatic checks run ~10 s after the window loads, then once a day, and fail silently.
 */
import { app, net } from "electron";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isNewer } from "./semver.mjs";

const ENDPOINT = process.env.ORBIT_UPDATE_URL || "https://api.github.com/repos/thshovon1/orbit/releases/latest";
const FIRST_DELAY = 10_000;
const INTERVAL = 24 * 60 * 60 * 1000;
const CACHE_FOR = 60 * 60 * 1000; // reloads within an hour reuse the last answer
const INSTALLER = /^Orbit-Setup-.*-x64\.exe$/;

const FILE = () => join(app.getPath("userData"), "update.json");
let enabled = true;
let getWin = () => null;
let firstTimer = null;
let dailyTimer = null;
let last = null; // { at, result }
let loaded = false;

function load() {
  loaded = true;
  try {
    const s = JSON.parse(readFileSync(FILE(), "utf8"));
    if (typeof s.enabled === "boolean") enabled = s.enabled;
  } catch {
    /* first run */
  }
}

async function fetchLatest() {
  const current = app.getVersion();
  let res;
  try {
    res = await net.fetch(ENDPOINT, {
      headers: { "User-Agent": "Orbit-Desktop", Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    return { status: "unavailable", current, message: "Couldn't check: you're offline" };
  }
  if (res.status === 404) return { status: "unavailable", current, message: "Couldn't check: the repository is private or has no releases yet" };
  if (res.status === 403 || res.status === 429) return { status: "unavailable", current, message: "Couldn't check: GitHub rate limit, try later" };
  if (!res.ok) return { status: "unavailable", current, message: `Couldn't check: GitHub answered ${res.status}` };
  let r;
  try {
    r = await res.json();
  } catch {
    return { status: "unavailable", current, message: "Couldn't check: unexpected answer from GitHub" };
  }
  const version = String(r?.tag_name ?? "").replace(/^v/i, "");
  if (!version) return { status: "unavailable", current, message: "Couldn't check: unexpected answer from GitHub" };
  if (!isNewer(version, current)) return { status: "current", current, version, message: `You're up to date (${current})` };
  // plain text: drop markdown heading marks and blank-line runs
  const notes = String(r.body ?? "")
    .replace(/\r/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const asset = Array.isArray(r.assets) ? r.assets.find((a) => INSTALLER.test(String(a?.name ?? ""))) : null;
  const https = (u) => (typeof u === "string" && /^https:\/\//i.test(u) ? u : null);
  return {
    status: "available",
    current,
    version,
    url: https(r.html_url) ?? "https://github.com/thshovon1/orbit/releases/latest",
    notes: notes.length > 400 ? notes.slice(0, 400).trimEnd() + "…" : notes,
    publishedAt: r.published_at ?? null,
    installerUrl: https(asset?.browser_download_url),
    message: `Orbit ${version} is available`,
  };
}

function announce(result) {
  if (result.status !== "available") return;
  const { version, url, notes, publishedAt, installerUrl } = result;
  const w = getWin();
  if (w && !w.isDestroyed()) w.webContents.send("orbit:update-available", { version, url, notes, publishedAt, installerUrl });
}

async function autoCheck() {
  if (!enabled) return;
  try {
    const fresh = last && Date.now() - last.at < CACHE_FOR;
    const result = fresh ? last.result : await fetchLatest();
    if (!fresh && result.status !== "unavailable") last = { at: Date.now(), result };
    if (enabled) announce(result);
  } catch {
    /* automatic checks never bother the user */
  }
}

function schedule() {
  clearTimeout(firstTimer);
  clearInterval(dailyTimer);
  firstTimer = dailyTimer = null;
  if (!enabled) return;
  firstTimer = setTimeout(() => void autoCheck(), FIRST_DELAY);
  dailyTimer = setInterval(() => void autoCheck(), INTERVAL);
}

/** Call once the main window exists; checks are (re)scheduled every time its page loads. */
export function attach(win) {
  if (!loaded) load();
  getWin = () => win;
  win.webContents.on("did-finish-load", schedule);
  win.on("closed", () => {
    clearTimeout(firstTimer);
    clearInterval(dailyTimer);
  });
}

export const handlers = {
  "orbit:update-check": async () => {
    const result = await fetchLatest();
    if (result.status !== "unavailable") last = { at: Date.now(), result };
    return result;
  },
  "orbit:update-auto": async (_e, on) => {
    if (!loaded) load();
    on = !!on;
    if (on === enabled) return;
    enabled = on;
    await writeFile(FILE(), JSON.stringify({ enabled })).catch(() => {});
    schedule();
  },
};
