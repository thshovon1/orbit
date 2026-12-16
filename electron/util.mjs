// Shared helpers for the main process: verified downloads, a tiny unzip, process runners.
import { net } from "electron";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import { inflateRawSync } from "node:zlib";

/**
 * Download a file (system proxy aware) and verify its digest before anything touches it.
 * onProgress receives { done, total, label }.
 */
export async function download(url, { algo, digest, label = "Downloading", onProgress, maxBytes = 200 * 1024 * 1024 } = {}) {
  const res = await net.fetch(url, { cache: "no-store" });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${new URL(url).host}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const hash = algo ? createHash(algo) : null;
  const chunks = [];
  let done = 0;
  let last = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    chunks.push(value);
    hash?.update(value);
    done += value.byteLength;
    if (done > maxBytes) throw new Error("Download is larger than expected; stopped.");
    const now = Date.now();
    if (now - last > 120) {
      last = now;
      onProgress?.({ done, total, label });
    }
  }
  onProgress?.({ done, total: total || done, label });
  const buf = Buffer.concat(chunks);
  if (hash) {
    const got = hash.digest("hex");
    if (got.toLowerCase() !== String(digest).toLowerCase()) throw new Error(`Checksum mismatch: the download from ${new URL(url).host} is not the expected file. Nothing was installed.`);
  }
  return buf;
}

/** Extract a (non-zip64) zip archive. Refuses entries that would escape `dest`. */
export async function unzip(buf, dest) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const root = normalize(dest);
  const files = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Corrupt zip directory");
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const attr = buf.readUInt32LE(p + 38);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    const target = normalize(join(root, name));
    // ':' would name an NTFS alternate data stream ("C:x") on Windows; no legitimate archive here uses it
    if (isAbsolute(name) || name.includes(":") || !target.startsWith(root + sep)) throw new Error(`Unsafe path in archive: ${name}`);
    if (name.endsWith("/")) {
      await mkdir(target, { recursive: true });
      continue;
    }
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null;
    if (!data) throw new Error(`Unsupported compression in ${name}`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data);
    const mode = (attr >>> 16) & 0o777;
    if (process.platform !== "win32" && mode) await chmod(target, mode);
    files.push(target);
  }
  return files;
}

export function run(file, args, { timeout = 30000, cwd } = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      // err.code is the exit code, or a string such as 'ENOENT' when the program couldn't start (-1 then)
      const code = err ? (typeof err.code === "number" ? err.code : -1) : 0;
      resolve({ code, stdout: stdout ?? "", stderr: stderr || (code === -1 ? (err?.message ?? "") : ""), error: err });
    });
  });
}

/** Run a PowerShell script without quoting pitfalls (UTF-16LE base64). */
export function powershell(script, opts) {
  const b64 = Buffer.from(script, "utf16le").toString("base64");
  return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", b64], opts);
}

/** PowerShell single-quoted literal. */
export const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;
