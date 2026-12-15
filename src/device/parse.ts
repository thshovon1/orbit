import type { BatteryInfo, LogLevel, LogLine, ProcessInfo } from "./types";

/** Split output of `echo @@name; cmd; echo @@next; ...` into named sections. */
export function sections(out: string): Record<string, string> {
  const res: Record<string, string> = {};
  let key = "";
  let buf: string[] = [];
  for (const line of out.split("\n")) {
    const m = /^@@(\w+)\s*$/.exec(line.trim());
    if (m) {
      if (key) res[key] = buf.join("\n");
      key = m[1];
      buf = [];
    } else buf.push(line);
  }
  if (key) res[key] = buf.join("\n");
  return res;
}

export function parseGetprop(out: string): Record<string, string> {
  const props: Record<string, string> = {};
  const re = /^\[([^\]]+)\]: \[([\s\S]*?)\]$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(out))) props[m[1]] = m[2];
  return props;
}

export function parseKeyValue(out: string, sep = ":"): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of out.split("\n")) {
    const i = line.indexOf(sep);
    if (i <= 0) continue;
    map[line.slice(0, i).trim()] = line.slice(i + sep.length).trim();
  }
  return map;
}

export function parseBattery(out: string, currentNowRaw?: string): BatteryInfo {
  const kv = parseKeyValue(out);
  const statusCode = Number(kv["status"]);
  const status: BatteryInfo["status"] =
    statusCode === 2 ? "charging" : statusCode === 3 ? "discharging" : statusCode === 4 ? "not-charging" : statusCode === 5 ? "full" : "unknown";
  const plugged =
    kv["AC powered"] === "true" ? "ac" : kv["USB powered"] === "true" ? "usb" : kv["Wireless powered"] === "true" ? "wireless" : kv["Dock powered"] === "true" ? "dock" : null;
  const healthMap: Record<string, string> = { "1": "Unknown", "2": "Good", "3": "Overheat", "4": "Dead", "5": "Over voltage", "6": "Failure", "7": "Cold" };
  let currentMa: number | null = null;
  const raw = Number((currentNowRaw ?? "").trim());
  if (currentNowRaw && Number.isFinite(raw) && raw !== 0) {
    // Kernels report µA (most) or mA (some). Values above 20 000 are certainly µA.
    currentMa = Math.abs(raw) > 20000 ? raw / 1000 : raw;
  }
  return {
    level: Number(kv["level"] ?? 0) * (100 / Number(kv["scale"] || 100)),
    status,
    plugged,
    health: healthMap[kv["health"]] ?? "Unknown",
    temperatureC: Number(kv["temperature"] ?? 0) / 10,
    voltageMv: Number(kv["voltage"] ?? 0),
    currentMa,
    technology: kv["technology"] ?? "",
  };
}

export function parseMeminfo(out: string) {
  const kv = parseKeyValue(out);
  const n = (k: string) => Number((kv[k] ?? "0").replace(/\s*kB$/, "")) || 0;
  return {
    totalKb: n("MemTotal"),
    availableKb: n("MemAvailable") || n("MemFree") + n("Cached"),
    swapTotalKb: n("SwapTotal"),
    swapFreeKb: n("SwapFree"),
  };
}

export function parseCpuStat(line: string) {
  const parts = line.trim().split(/\s+/).slice(1).map(Number);
  const [user = 0, nice = 0, system = 0, idle = 0, iowait = 0, irq = 0, softirq = 0, steal = 0] = parts;
  return { total: user + nice + system + idle + iowait + irq + softirq + steal, idle: idle + iowait };
}

/** `df -k /data` → { totalKb, usedKb } */
export function parseDf(out: string) {
  const lines = out.trim().split("\n").filter(Boolean);
  const last = lines[lines.length - 1]?.trim().split(/\s+/) ?? [];
  // Filesystem 1K-blocks Used Available Use% Mounted
  const total = Number(last[1]);
  const used = Number(last[2]);
  return { totalKb: Number.isFinite(total) ? total : 0, usedKb: Number.isFinite(used) ? used : 0 };
}

/** Parses toybox `top -b -n 1 -o PID,USER,%CPU,%MEM,RES,ARGS` style output. */
export function parseTop(out: string): ProcessInfo[] {
  const lines = out.split("\n");
  const header = lines.findIndex((l) => /\bPID\b/.test(l) && /\bUSER\b/.test(l));
  if (header < 0) return [];
  const res: ProcessInfo[] = [];
  for (const raw of lines.slice(header + 1)) {
    // Strip ANSI escapes that some toybox builds emit.
    const line = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").trim();
    if (!line) continue;
    const p = line.split(/\s+/);
    if (p.length < 6) continue;
    const pid = Number(p[0]);
    if (!Number.isFinite(pid)) continue;
    res.push({ pid, user: p[1], cpu: Number(p[2]) || 0, mem: Number(p[3]) || 0, rssKb: parseSize(p[4]), name: p.slice(5).join(" ") });
  }
  return res;
}

function parseSize(s: string): number {
  const m = /^([\d.]+)([KMG]?)$/i.exec(s);
  if (!m) return 0;
  const v = Number(m[1]);
  const u = m[2].toUpperCase();
  return u === "G" ? v * 1024 * 1024 : u === "M" ? v * 1024 : v;
}

const LOG_RE = /^(\d\d-\d\d\s+\d\d:\d\d:\d\d\.\d+)\s+(\d+)\s+(\d+)\s+([VDIWEF])\s+(.*?)\s*:\s?(.*)$/;
let logSeq = 0;
export function parseLogLine(line: string): LogLine | null {
  const m = LOG_RE.exec(line);
  if (!m) return null;
  return { id: ++logSeq, time: m[1], pid: +m[2], tid: +m[3], level: m[4] as LogLevel, tag: m[5], message: m[6] };
}
export function makeLogLine(l: Omit<LogLine, "id">): LogLine {
  return { ...l, id: ++logSeq };
}

/** Parse `dumpsys package <name>` into the fields the UI shows. */
export function parsePackageDump(name: string, out: string) {
  const pick = (re: RegExp) => re.exec(out)?.[1]?.trim() ?? "—";
  const perms = new Set<string>();
  const re = /^\s+(android\.permission\.[A-Z_]+|[a-z][\w.]+\.permission\.[A-Z_]+)(?::\s*granted=(true|false))?/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(out))) perms.add(m[1]);
  return {
    name,
    versionName: pick(/versionName=([^\s]+)/),
    versionCode: pick(/versionCode=(\d+)/),
    targetSdk: pick(/targetSdk=(\d+)/),
    minSdk: pick(/minSdk=(\d+)/),
    firstInstall: pick(/firstInstallTime=([^\n]+)/),
    lastUpdate: pick(/lastUpdateTime=([^\n]+)/),
    installer: pick(/installerPackageName=([^\s]+)/),
    dataDir: pick(/dataDir=([^\s]+)/),
    permissions: [...perms].sort(),
  };
}

export function shellQuote(s: string) {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
