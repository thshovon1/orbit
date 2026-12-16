// Google platform-tools (adb) for the desktop build: find, download (verified), start, stop.
//
// Orbit talks ADB itself over WebUSB, but Google's adb server is still worth having:
// it works through vendor drivers (Samsung, Xiaomi …) that WebUSB can't use, and it
// handles Android 11+ "pair with code" wireless debugging. Orbit drives the server over
// its own local bridge (see src/device/adb-server.ts).
import { app, net } from "electron";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { connect } from "node:net";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { download as fetchVerified, run, unzip } from "./util.mjs";

const IS_WIN = process.platform === "win32";
const EXE = IS_WIN ? "adb.exe" : "adb";
const HOST_OS = IS_WIN ? "windows" : process.platform === "darwin" ? "macosx" : "linux";
const REPO = "https://dl.google.com/android/repository/";

// A just-stopped adb server can keep adb.exe / AdbWinApi.dll open for a moment on Windows (EBUSY/EPERM):
// rm retries those instead of failing the update.
const RM_OPTS = { recursive: true, force: true, maxRetries: 8, retryDelay: 250 };
const toolsRoot = () => join(app.getPath("userData"), "platform-tools");
const orbitAdb = () => join(toolsRoot(), "platform-tools", EXE);

function candidates() {
  const list = [{ path: orbitAdb(), source: "orbit" }];
  for (const v of ["ANDROID_HOME", "ANDROID_SDK_ROOT"]) if (process.env[v]) list.push({ path: join(process.env[v], "platform-tools", EXE), source: "sdk" });
  if (IS_WIN && process.env.LOCALAPPDATA) list.push({ path: join(process.env.LOCALAPPDATA, "Android", "Sdk", "platform-tools", EXE), source: "sdk" });
  if (process.platform === "darwin") list.push({ path: join(homedir(), "Library", "Android", "sdk", "platform-tools", EXE), source: "sdk" });
  if (process.platform === "linux") list.push({ path: join(homedir(), "Android", "Sdk", "platform-tools", EXE), source: "sdk" });
  // Windows PATH entries may be quoted ("C:\Program Files\x"); the shell strips those quotes, so do we
  for (const raw of (process.env.PATH ?? "").split(delimiter)) {
    const dir = IS_WIN ? raw.trim().replace(/^"(.*)"$/, "$1") : raw;
    if (dir) list.push({ path: join(dir, EXE), source: "path" });
  }
  return list;
}

function locate() {
  return candidates().find((c) => existsSync(c.path)) ?? null;
}

export function serverRunning(port = 5037) {
  return new Promise((resolve) => {
    const s = connect({ host: "127.0.0.1", port });
    const done = (v) => {
      s.destroy();
      resolve(v);
    };
    s.setTimeout(700, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

export async function status() {
  const found = locate();
  let version = null;
  if (found) {
    const r = await run(found.path, ["version"], { timeout: 8000 });
    version = /Version\s+(\S+)/.exec(r.stdout)?.[1] ?? /version\s+([\d.]+)/i.exec(r.stdout)?.[1] ?? null;
  }
  return { path: found?.path ?? null, source: found?.source ?? null, version, running: await serverRunning(), hostOs: HOST_OS };
}

export async function startServer() {
  const found = locate();
  if (!found) throw new Error("adb isn't installed yet. Download Google platform-tools first.");
  const r = await run(found.path, ["start-server"], { timeout: 30000 });
  if (!(await serverRunning())) throw new Error((r.stderr || r.stdout || "adb server didn't start").trim());
  return status();
}

/** Stop the adb server (frees USB so Orbit's built-in WebUSB engine can claim the phone). */
export async function killServer() {
  const found = locate();
  if (found) await run(found.path, ["kill-server"], { timeout: 15000 });
  if (await serverRunning()) {
    // no adb binary we know of (or a different one owns the port): ask over the wire
    await new Promise((resolve) => {
      const s = connect({ host: "127.0.0.1", port: 5037 }, () => s.end("0009host:kill"));
      s.on("close", resolve);
      s.on("error", resolve);
      s.setTimeout(2000, () => (s.destroy(), resolve()));
    });
  }
  return status();
}

/** Latest stable platform-tools for this OS, from Google's SDK repository index (with its SHA-1). */
async function latestArchive() {
  const res = await net.fetch(REPO + "repository2-3.xml", { cache: "no-store" });
  if (!res.ok) throw new Error(`Couldn't read Google's SDK index (${res.status}).`);
  const xml = await res.text();
  const pkgs = [...xml.matchAll(/<remotePackage path="platform-tools">([\s\S]*?)<\/remotePackage>/g)].map((m) => m[1]);
  const stable = pkgs.find((p) => /channelRef ref="channel-0"/.test(p)) ?? pkgs[0];
  if (!stable) throw new Error("platform-tools not found in Google's SDK index.");
  const rev = ["major", "minor", "micro"].map((k) => new RegExp(`<${k}>(\\d+)</${k}>`).exec(stable)?.[1] ?? "0").join(".");
  for (const a of stable.matchAll(/<archive>([\s\S]*?)<\/archive>/g)) {
    const body = a[1];
    const host = /<host-os>(\w+)<\/host-os>/.exec(body)?.[1];
    if (host && host !== HOST_OS) continue;
    const url = /<url>([^<]+)<\/url>/.exec(body)?.[1];
    const sha1 = /<checksum type="sha1">([0-9a-f]{40})<\/checksum>/.exec(body)?.[1];
    const size = Number(/<size>(\d+)<\/size>/.exec(body)?.[1] ?? 0);
    if (url && sha1) return { url: REPO + url, sha1, size, revision: rev };
  }
  throw new Error(`No platform-tools build for ${HOST_OS}.`);
}

export async function download(onProgress) {
  const a = await latestArchive();
  onProgress({ done: 0, total: a.size, label: `platform-tools ${a.revision}` });
  const zip = await fetchVerified(a.url, { algo: "sha1", digest: a.sha1, label: `platform-tools ${a.revision}`, onProgress });
  // an adb server started from our copy would keep the files locked on Windows
  const cur = locate();
  if (cur?.source === "orbit") await killServer();
  await rm(toolsRoot(), RM_OPTS);
  await unzip(zip, toolsRoot());
  if (!existsSync(orbitAdb())) throw new Error("The archive didn't contain adb.");
  onProgress({ done: a.size, total: a.size, label: "Installed", finished: true });
  return status();
}

export async function removeDownloaded() {
  if (locate()?.source === "orbit") await killServer();
  await rm(toolsRoot(), RM_OPTS);
  return status();
}
