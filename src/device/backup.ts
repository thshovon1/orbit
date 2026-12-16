import { strToU8, strFromU8, unzip, Zip, ZipDeflate, ZipPassThrough, type Unzipped } from "fflate";
import { version as orbitVersion } from "../../package.json";
import { knowledgeOf } from "./knowledge";
import type { AppPackage, DeviceClient, DeviceInfo, SystemSetting } from "./types";

/**
 * `.orbitbackup` files: a zip with
 *   manifest.json            what is inside and where it came from
 *   apps.json                every package with its label, version and enabled / removed state
 *   apps/<pkg>/*.apk         base + split APKs, stored uncompressed
 *   settings/<ns>.json       global, secure and system tables as { key: value }
 *   files/<device path>      copied files, stored uncompressed
 */

export type Namespace = SystemSetting["namespace"];
export const NAMESPACES: Namespace[] = ["global", "secure", "system"];
export const BACKUP_EXT = ".orbitbackup";

export interface BackupApp {
  pkg: string;
  label: string;
  version?: string;
  versionCode?: string;
  enabled: boolean;
  /** false = removed for user 0 (system apps only) */
  installed: boolean;
  system: boolean;
}

export interface BackupFile {
  path: string;
  size: number;
  mtime: number;
}

export type ManifestItem =
  | {
      kind: "app";
      pkg: string;
      label: string;
      version?: string;
      versionCode?: string;
      apks: string[];
      bytes: number;
    }
  | { kind: "app-states"; disabled: number; removed: number }
  | { kind: "settings"; namespace: Namespace; count: number }
  | { kind: "folder"; path: string; files: BackupFile[]; bytes: number };

export interface BackupManifest {
  format: "orbit-backup";
  version: 1;
  createdAt: string;
  device: {
    model: string;
    marketName: string;
    serial: string;
    androidVersion: string;
    sdk: number;
  };
  orbitVersion: string;
  items: ManifestItem[];
}

export interface BackupOptions {
  /** User apps whose APKs are copied. */
  apps: string[];
  /** Record which apps are disabled or removed, to re-apply later. */
  appStates: boolean;
  settings: boolean;
  /** Absolute device folders copied recursively, e.g. /sdcard/Download. */
  folders: string[];
}

export type StepStatus = "pending" | "running" | "done" | "failed" | "skipped";
export interface BackupStep {
  id: string;
  label: string;
  status: StepStatus;
  detail?: string;
}

export interface LoadedBackup {
  manifest: BackupManifest;
  entries: Unzipped;
  apps: BackupApp[];
  settings: SystemSetting[];
  fileName: string;
  size: number;
}

export interface RestoreSelection {
  apps: string[];
  /** Install apps even when the phone already has the same or a newer version. */
  reinstall: boolean;
  appStates: boolean;
  settings: Namespace[];
  folders: string[];
}

export interface RestoreResult {
  id: string;
  label: string;
  status: "ok" | "skipped" | "failed";
  detail: string;
}

const ORBIT_VERSION: string = orbitVersion;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 240);
const abortError = () => new DOMException("Backup cancelled", "AbortError");
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/** Settings that describe this particular phone (or keep Orbit connected) and are never copied to another. */
const DEVICE_SPECIFIC = new Set([
  "global:adb_enabled",
  "global:adb_wifi_enabled",
  "global:development_settings_enabled",
  "global:boot_count",
  "global:device_provisioned",
  "global:usb_mass_storage_enabled",
  "global:device_name",
  "secure:android_id",
  "secure:bluetooth_address",
  "secure:bluetooth_name",
  "secure:user_setup_complete",
  "secure:default_input_method",
  "secure:enabled_input_methods",
  "secure:selected_input_method_subtype",
]);
export const isDeviceSpecific = (s: Pick<SystemSetting, "namespace" | "key">) => DEVICE_SPECIFIC.has(`${s.namespace}:${s.key}`) || /(_count|_timestamp|_time_ms)$|^last_/.test(s.key);

export const normalizePath = (p: string) => "/" + p.trim().split("/").filter(Boolean).join("/");
const entryForPath = (p: string) => "files" + p;
const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** List every regular file under a folder (links are not followed). */
export async function walkFolder(client: DeviceClient, root: string, signal?: AbortSignal): Promise<BackupFile[]> {
  const out: BackupFile[] = [];
  const visit = async (dir: string) => {
    signal?.throwIfAborted();
    for (const e of await client.ls(dir)) {
      if (e.name === "." || e.name === "..") continue;
      const path = `${dir === "/" ? "" : dir}/${e.name}`;
      if (e.type === "dir") await visit(path);
      else if (e.type === "file") out.push({ path, size: e.size, mtime: e.mtime });
    }
  };
  await visit(normalizePath(root));
  return out;
}

function race<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  signal.throwIfAborted();
  return new Promise<T>((res, rej) => {
    const onAbort = () => rej(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => (signal.removeEventListener("abort", onAbort), res(v)),
      (e) => (signal.removeEventListener("abort", onAbort), rej(e)),
    );
  });
}

/* ------------------------------------------------------------------ create */

export async function createBackup(client: DeviceClient, info: DeviceInfo, opts: BackupOptions, onProgress: (steps: BackupStep[], overall: number) => void, signal?: AbortSignal): Promise<Blob> {
  const steps: BackupStep[] = [
    ...opts.apps.map((pkg) => ({
      id: `app:${pkg}`,
      label: knowledgeOf(pkg, false).label,
      status: "pending" as StepStatus,
    })),
    ...(opts.appStates || opts.apps.length
      ? [
          {
            id: "states",
            label: "App list and states",
            status: "pending" as StepStatus,
          },
        ]
      : []),
    ...(opts.settings ? [{ id: "settings", label: "Settings", status: "pending" as StepStatus }] : []),
    ...opts.folders.map((f) => ({
      id: `folder:${normalizePath(f)}`,
      label: normalizePath(f),
      status: "pending" as StepStatus,
    })),
  ];
  if (!steps.length) throw new Error("Nothing selected to back up.");
  let doneSteps = 0;
  const emit = (fraction = 0) =>
    onProgress(
      steps.map((s) => ({ ...s })),
      Math.min(1, (doneSteps + fraction) / steps.length),
    );
  const set = (id: string, patch: Partial<BackupStep>, fraction?: number) => {
    const s = steps.find((x) => x.id === id)!;
    Object.assign(s, patch);
    if (patch.status === "done" || patch.status === "failed" || patch.status === "skipped") doneSteps++;
    emit(fraction);
  };

  const chunks: Uint8Array[] = [];
  let zipErr: unknown;
  let resolveZip!: () => void;
  const zipDone = new Promise<void>((r) => (resolveZip = r));
  const zip = new Zip((err, chunk, final) => {
    if (err) zipErr = err;
    else chunks.push(chunk);
    if (final || err) resolveZip();
  });
  const addStored = (name: string, data: Uint8Array, mtime?: number) => {
    const f = new ZipPassThrough(name);
    if (mtime) f.mtime = mtime;
    zip.add(f);
    f.push(data, true);
  };
  const addJson = (name: string, obj: unknown) => {
    const f = new ZipDeflate(name, { level: 6 });
    zip.add(f);
    f.push(strToU8(JSON.stringify(obj, null, 2)), true);
  };

  const items: ManifestItem[] = [];
  emit();
  try {
    /* apps */
    let pkgs: AppPackage[] | null = null;
    const versions = new Map<string, { version: string; versionCode: string }>();
    for (const pkg of opts.apps) {
      signal?.throwIfAborted();
      const id = `app:${pkg}`;
      set(id, { status: "running", detail: "Reading APK list" });
      try {
        const d = await race(client.packageDetails(pkg), signal).catch((e) => {
          if (isAbort(e)) throw e;
          return null;
        });
        if (d)
          versions.set(pkg, {
            version: d.versionName,
            versionCode: d.versionCode,
          });
        const apks = await race(client.apkFiles(pkg), signal);
        if (!apks.length) throw new Error("No APK found");
        const names: string[] = [];
        let bytes = 0;
        for (const [i, a] of apks.entries()) {
          set(id, { detail: `${a.name} · ${i + 1} of ${apks.length}` }, i / apks.length);
          const blob = await race(
            client.pull(a.path, (p) => p.total && emit((i + p.sent / p.total) / apks.length)),
            signal,
          );
          const name = `apps/${pkg}/${a.name}`;
          addStored(name, new Uint8Array(await blob.arrayBuffer()));
          names.push(name);
          bytes += blob.size;
        }
        items.push({
          kind: "app",
          pkg,
          label: knowledgeOf(pkg, false).label,
          ...versions.get(pkg),
          apks: names,
          bytes,
        });
        set(id, {
          status: "done",
          detail: `${apks.length > 1 ? `${apks.length} APKs (split app)` : "1 APK"} · ${fmt(bytes)}`,
        });
      } catch (e) {
        if (isAbort(e)) throw e;
        set(id, { status: "failed", detail: errMsg(e) });
      }
    }

    /* app list + states */
    if (steps.some((s) => s.id === "states")) {
      signal?.throwIfAborted();
      set("states", { status: "running", detail: "Listing packages" });
      try {
        pkgs = await race(client.packages(), signal);
        const list: BackupApp[] = pkgs.map((p) => ({
          pkg: p.name,
          label: knowledgeOf(p.name, p.system).label,
          ...versions.get(p.name),
          enabled: p.enabled,
          installed: p.installed,
          system: p.system,
        }));
        addJson("apps.json", list);
        const disabled = list.filter((a) => a.installed && !a.enabled).length;
        const removed = list.filter((a) => a.system && !a.installed).length;
        if (opts.appStates) items.push({ kind: "app-states", disabled, removed });
        set("states", {
          status: "done",
          detail: `${list.length} packages · ${disabled} disabled · ${removed} removed`,
        });
      } catch (e) {
        if (isAbort(e)) throw e;
        set("states", { status: "failed", detail: errMsg(e) });
      }
    }

    /* settings */
    if (opts.settings) {
      signal?.throwIfAborted();
      set("settings", {
        status: "running",
        detail: "Reading global, secure and system",
      });
      try {
        const all = await race(client.settingsList(), signal);
        const counts: string[] = [];
        for (const ns of NAMESPACES) {
          const rows = all.filter((r) => r.namespace === ns);
          addJson(`settings/${ns}.json`, Object.fromEntries(rows.map((r) => [r.key, r.value])));
          items.push({ kind: "settings", namespace: ns, count: rows.length });
          counts.push(`${rows.length} ${ns}`);
        }
        set("settings", { status: "done", detail: counts.join(" · ") });
      } catch (e) {
        if (isAbort(e)) throw e;
        set("settings", { status: "failed", detail: errMsg(e) });
      }
    }

    /* folders */
    for (const raw of opts.folders) {
      signal?.throwIfAborted();
      const root = normalizePath(raw);
      const id = `folder:${root}`;
      set(id, { status: "running", detail: "Listing files" });
      try {
        const files = await walkFolder(client, root, signal);
        const kept: BackupFile[] = [];
        const failed: string[] = [];
        let bytes = 0;
        for (const [i, f] of files.entries()) {
          signal?.throwIfAborted();
          set(id, { detail: `${basename(f.path)} · ${i + 1} of ${files.length}` }, i / files.length);
          try {
            const blob = await race(
              client.pull(f.path, (p) => p.total && emit((i + p.sent / p.total) / files.length)),
              signal,
            );
            addStored(entryForPath(f.path), new Uint8Array(await blob.arrayBuffer()), f.mtime || undefined);
            kept.push({ ...f, size: blob.size });
            bytes += blob.size;
          } catch (e) {
            if (isAbort(e)) throw e;
            failed.push(basename(f.path));
          }
        }
        items.push({ kind: "folder", path: root, files: kept, bytes });
        if (files.length && !kept.length)
          set(id, {
            status: "failed",
            detail: `Couldn't read any of ${files.length} files`,
          });
        else
          set(id, {
            status: "done",
            detail: `${kept.length} file${kept.length === 1 ? "" : "s"} · ${fmt(bytes)}${failed.length ? ` · ${failed.length} unreadable (${failed.slice(0, 2).join(", ")}${failed.length > 2 ? "…" : ""})` : ""}`,
          });
      } catch (e) {
        if (isAbort(e)) throw e;
        set(id, { status: "failed", detail: errMsg(e) });
      }
    }

    signal?.throwIfAborted();
    if (!items.length) throw new Error("Nothing could be backed up. See the failed items above.");
    const manifest: BackupManifest = {
      format: "orbit-backup",
      version: 1,
      createdAt: new Date().toISOString(),
      device: {
        model: info.model,
        marketName: info.marketName,
        serial: info.serial || client.serial,
        androidVersion: info.androidVersion,
        sdk: info.sdk,
      },
      orbitVersion: ORBIT_VERSION,
      items,
    };
    addJson("manifest.json", manifest);
    zip.end();
    await zipDone;
    if (zipErr) throw zipErr;
    return new Blob(chunks as BlobPart[], { type: "application/zip" });
  } catch (e) {
    zip.terminate();
    if (isAbort(e))
      for (const s of steps) {
        if (s.status === "running") Object.assign(s, { status: "skipped", detail: "Cancelled" });
        else if (s.status === "pending") s.status = "skipped";
      }
    emit();
    throw e;
  }
}

const fmt = (n: number) => {
  if (n < 1024) return `${n} B`;
  const u = ["KB", "MB", "GB"];
  let i = -1;
  do {
    n /= 1024;
    i++;
  } while (n >= 1024 && i < u.length - 1);
  return `${n.toFixed(1)} ${u[i]}`;
};

export function backupFileName(info: Pick<DeviceInfo, "marketName" | "model">, at = new Date()) {
  const name = (info.marketName || info.model || "android").replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "");
  const stamp = at.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  return `${name}-${stamp}${BACKUP_EXT}`;
}

/* ------------------------------------------------------------------ read */

const unzipAsync = (data: Uint8Array) => new Promise<Unzipped>((res, rej) => unzip(data, (err, out) => (err ? rej(err) : res(out))));

export async function readBackup(file: File): Promise<LoadedBackup> {
  let entries: Unzipped;
  try {
    entries = await unzipAsync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error(`${file.name} isn't a readable zip.`);
  }
  const json = <T>(name: string): T | undefined => {
    const d = entries[name];
    if (!d) return undefined;
    try {
      return JSON.parse(strFromU8(d)) as T;
    } catch {
      throw new Error(`${name} inside ${file.name} is damaged.`);
    }
  };
  const manifest = json<BackupManifest>("manifest.json");
  if (!manifest || manifest.format !== "orbit-backup") throw new Error(`${file.name} isn't an Orbit backup (manifest.json is missing).`);
  if (manifest.version !== 1) throw new Error(`${file.name} uses backup format version ${manifest.version}; this Orbit reads version 1. Update Orbit to restore it.`);
  const settings: SystemSetting[] = [];
  for (const ns of NAMESPACES) {
    const rows = json<Record<string, string>>(`settings/${ns}.json`);
    if (rows) for (const [key, value] of Object.entries(rows)) settings.push({ namespace: ns, key, value: String(value) });
  }
  return {
    manifest,
    entries,
    apps: json<BackupApp[]>("apps.json") ?? [],
    settings,
    fileName: file.name,
    size: file.size,
  };
}

/** Settings in the backup that differ from the phone, by namespace. Device-specific keys are left out. */
export async function diffSettings(client: DeviceClient, backup: LoadedBackup): Promise<Record<Namespace, SystemSetting[]>> {
  const current = new Map((await client.settingsList()).map((s) => [`${s.namespace}:${s.key}`, s.value]));
  const out: Record<Namespace, SystemSetting[]> = {
    global: [],
    secure: [],
    system: [],
  };
  for (const s of backup.settings) {
    if (isDeviceSpecific(s) || s.value === "null") continue;
    if (current.get(`${s.namespace}:${s.key}`) !== s.value) out[s.namespace].push(s);
  }
  return out;
}

/* ------------------------------------------------------------------ restore */

async function ensureDir(client: DeviceClient, dir: string, known: Set<string>) {
  if (dir === "/" || known.has(dir)) return;
  try {
    await client.ls(dir);
  } catch {
    await ensureDir(client, dir.slice(0, dir.lastIndexOf("/")) || "/", known);
    await client.mkdir(dir);
  }
  known.add(dir);
}

const versionNum = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : NaN);

export async function restoreBackup(
  client: DeviceClient,
  backup: LoadedBackup,
  sel: RestoreSelection,
  onProgress: (done: number, total: number, label: string, results: RestoreResult[]) => void,
): Promise<RestoreResult[]> {
  const results: RestoreResult[] = [];
  const { manifest, entries } = backup;
  const appItems = manifest.items.filter((i): i is Extract<ManifestItem, { kind: "app" }> => i.kind === "app" && sel.apps.includes(i.pkg));
  const folderItems = manifest.items.filter((i): i is Extract<ManifestItem, { kind: "folder" }> => i.kind === "folder" && sel.folders.includes(i.path));
  const total = appItems.length + (sel.appStates ? 1 : 0) + sel.settings.length + folderItems.length;
  let done = 0;
  const push = (r: RestoreResult) => {
    results.push(r);
    done++;
    onProgress(done, total, r.label, [...results]);
  };
  const tick = (label: string) => onProgress(done, total, label, [...results]);

  let target: AppPackage[] = [];
  if (appItems.length || sel.appStates) target = await client.packages();
  const onPhone = new Map(target.map((p) => [p.name, p]));

  /* apps */
  for (const a of appItems) {
    const id = `app:${a.pkg}`;
    tick(`Installing ${a.label}`);
    try {
      const have = onPhone.get(a.pkg);
      if (have?.installed && !sel.reinstall) {
        const d = await client.packageDetails(a.pkg).catch(() => null);
        const cur = versionNum(d?.versionCode);
        const want = versionNum(a.versionCode);
        if (Number.isFinite(cur) && Number.isFinite(want) && cur >= want) {
          push({
            id,
            label: a.label,
            status: "skipped",
            detail: cur === want ? `Already installed (${d?.versionName ?? "same version"})` : `Phone has a newer version (${d?.versionName})`,
          });
          continue;
        }
      }
      const files = a.apks.map((n) => {
        const data = entries[n];
        if (!data) throw new Error(`${basename(n)} is missing from the backup`);
        return new File([data as BlobPart], basename(n), {
          type: "application/vnd.android.package-archive",
        });
      });
      if (!files.length) throw new Error("The backup has no APK for this app");
      const r = files.length > 1 ? await client.installSplitApks(files) : await client.installApk(files[0]);
      push({
        id,
        label: a.label,
        status: "ok",
        detail: `Installed${a.version ? ` ${a.version}` : ""}${files.length > 1 ? ` · ${files.length} APKs` : ""}${r && !/^success/i.test(r) ? ` · ${r}` : ""}`,
      });
    } catch (e) {
      push({ id, label: a.label, status: "failed", detail: errMsg(e) });
    }
  }

  /* app states */
  if (sel.appStates) {
    tick("Re-applying app states");
    if (appItems.length) {
      target = await client.packages().catch(() => target);
      onPhone.clear();
      for (const p of target) onPhone.set(p.name, p);
    }
    let applied = 0;
    let matched = 0;
    const missing: string[] = [];
    const core: string[] = [];
    const failed: string[] = [];
    for (const a of backup.apps) {
      const wantRemoved = a.system && !a.installed;
      const wantDisabled = a.installed && !a.enabled;
      if (!wantRemoved && !wantDisabled) continue;
      const p = onPhone.get(a.pkg);
      if (!p) {
        missing.push(a.label);
        continue;
      }
      if (wantRemoved ? !p.installed : !p.enabled) {
        matched++;
        continue;
      }
      if (knowledgeOf(a.pkg, p.system).tier === "unsafe") {
        core.push(a.label);
        continue;
      }
      try {
        await client.packageAction(a.pkg, wantRemoved ? "uninstall" : "disable", p.system);
        applied++;
      } catch (e) {
        failed.push(`${a.label}: ${errMsg(e)}`);
      }
    }
    const parts = [
      applied && `${applied} changed`,
      matched && `${matched} already matched`,
      missing.length && `${missing.length} not on this phone`,
      core.length && `${core.length} core package${core.length > 1 ? "s" : ""} left alone`,
      failed.length && `${failed.length} failed (${failed.slice(0, 2).join("; ")})`,
    ].filter(Boolean);
    push({
      id: "states",
      label: "App states",
      status: failed.length && !applied ? "failed" : applied ? "ok" : "skipped",
      detail: parts.join(" · ") || "No disabled or removed apps in the backup",
    });
  }

  /* settings */
  if (sel.settings.length) {
    tick("Comparing settings");
    let diff: Record<Namespace, SystemSetting[]> | null = null;
    let diffErr = "";
    try {
      diff = await diffSettings(client, backup);
    } catch (e) {
      diffErr = errMsg(e);
    }
    for (const ns of sel.settings) {
      const id = `settings:${ns}`;
      const label = `${ns[0].toUpperCase()}${ns.slice(1)} settings`;
      if (!diff) {
        push({
          id,
          label,
          status: "failed",
          detail: `Couldn't read the phone's settings: ${diffErr}`,
        });
        continue;
      }
      const rows = diff[ns];
      if (!rows.length) {
        push({
          id,
          label,
          status: "skipped",
          detail: "Already the same as the backup",
        });
        continue;
      }
      tick(`Applying ${rows.length} ${ns} settings`);
      const failed: string[] = [];
      for (const r of rows) {
        try {
          await client.putSetting(r);
        } catch (e) {
          failed.push(`${r.key}: ${errMsg(e)}`);
        }
      }
      const ok = rows.length - failed.length;
      push({
        id,
        label,
        status: ok ? "ok" : "failed",
        detail: `${ok} of ${rows.length} changed value${rows.length === 1 ? "" : "s"} applied${
          ok && rows.length <= 4
            ? ` (${rows
                .filter((r) => !failed.some((f) => f.startsWith(r.key + ":")))
                .map((r) => r.key)
                .join(", ")})`
            : ""
        }${failed.length ? ` · failed: ${failed.slice(0, 2).join("; ")}` : ""}`,
      });
    }
  }

  /* files */
  const knownDirs = new Set<string>();
  for (const f of folderItems) {
    const id = `folder:${f.path}`;
    if (!f.files.length) {
      push({
        id,
        label: f.path,
        status: "skipped",
        detail: "The folder was empty",
      });
      continue;
    }
    const failed: string[] = [];
    let bytes = 0;
    for (const [i, x] of f.files.entries()) {
      tick(`Copying ${f.path} · ${i + 1} of ${f.files.length}`);
      try {
        const data = entries[entryForPath(x.path)];
        if (!data) throw new Error("missing from the backup");
        const dir = x.path.slice(0, x.path.lastIndexOf("/")) || "/";
        await ensureDir(client, dir, knownDirs);
        await client.push(
          dir,
          new File([data as BlobPart], basename(x.path), {
            lastModified: x.mtime || Date.now(),
          }),
        );
        bytes += data.length;
      } catch (e) {
        failed.push(`${basename(x.path)}: ${errMsg(e)}`);
      }
    }
    const ok = f.files.length - failed.length;
    push({
      id,
      label: f.path,
      status: ok ? "ok" : "failed",
      detail: `${ok} of ${f.files.length} files copied · ${fmt(bytes)}${failed.length ? ` · failed: ${failed.slice(0, 2).join("; ")}` : ""}`,
    });
  }
  return results;
}
