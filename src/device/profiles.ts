/**
 * Debloat profiles: a named list of packages to disable or remove, captured from
 * one device and replayable on another. Applying goes through the regular
 * DeviceClient package actions and the per-device change journal, so every
 * change a profile makes can be undone from Apps → History.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { knowledgeOf } from "@/device/knowledge";
import type {
  AppPackage,
  DeviceClient,
  DeviceInfo,
  PackageAction,
} from "@/device/types";

export type ProfileAction = "disable" | "remove";

export interface ProfileEntry {
  pkg: string;
  action: ProfileAction;
}

export interface Profile {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  source: { model: string; androidVersion: string };
  packages: ProfileEntry[];
  /** Built-in starter profiles are read-only; duplicate them to edit. */
  builtin?: boolean;
}

/* ------------------------------------------------------------ store */

interface ProfilesState {
  profiles: Profile[];
  add: (p: Profile) => void;
  update: (
    id: string,
    patch: Partial<Pick<Profile, "name" | "description" | "packages">>,
  ) => void;
  remove: (id: string) => void;
}

export const useProfiles = create<ProfilesState>()(
  persist(
    (set) => ({
      profiles: [],
      add: (p) =>
        set((s) => ({
          profiles: [p, ...s.profiles.filter((x) => x.id !== p.id)],
        })),
      update: (id, patch) =>
        set((s) => ({
          profiles: s.profiles.map((p) =>
            p.id === id ? { ...p, ...patch } : p,
          ),
        })),
      remove: (id) =>
        set((s) => ({ profiles: s.profiles.filter((p) => p.id !== id) })),
    }),
    {
      name: "orbit.profiles",
      version: 1,
      partialize: (s) => ({ profiles: s.profiles }),
    },
  ),
);

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/* ------------------------------------------------------------ starters */

const starter = (
  id: string,
  name: string,
  description: string,
  pkgs: string[],
): Profile => ({
  id,
  name,
  description,
  createdAt: Date.UTC(2026, 0, 1),
  source: { model: "Any device", androidVersion: "Any" },
  builtin: true,
  // Starters only ever contain Safe-tier packages; anything else is dropped here.
  packages: pkgs
    .filter((p) => knowledgeOf(p, true).tier === "recommended")
    .map((pkg) => ({ pkg, action: "disable" as const })),
});

export const STARTER_PROFILES: Profile[] = [
  starter(
    "starter-light",
    "Light debloat: common vendor bloat",
    "Silent app installers, carrier ad pushers, preload stubs and telemetry that ship on many phones. Safe tier only, disabled rather than removed.",
    [
      "com.facebook.appmanager",
      "com.facebook.services",
      "com.facebook.system",
      "com.netflix.partner.activation",
      "com.amazon.appmanager",
      "com.ironsource.appcloud.oobe",
      "com.aura.oobe.samsung",
      "com.dti.folderlauncher",
      "com.digitalturbine.ignite",
      "com.miui.analytics",
      "com.miui.msa.global",
      "com.google.android.feedback",
      "com.google.android.printservice.recommendation",
      "com.samsung.android.app.watchmanagerstub",
      "com.samsung.android.kidsinstaller",
    ],
  ),
  starter(
    "starter-galaxy",
    "Galaxy extras",
    "Bixby, AR effects, Samsung Free, tips and promo wallpapers on Samsung phones. Safe tier only, disabled rather than removed.",
    [
      "com.samsung.android.bixby.agent",
      "com.samsung.android.bixby.wakeup",
      "com.samsung.android.app.spage",
      "com.samsung.android.visionintelligence",
      "com.samsung.android.game.gamehome",
      "com.samsung.android.app.tips",
      "com.samsung.android.arzone",
      "com.samsung.android.aremoji",
      "com.samsung.android.ardrawing",
      "com.samsung.android.voc",
      "com.samsung.android.dynamiclock",
      "com.samsung.android.stickercenter",
      "com.samsung.sree",
      "com.samsung.android.service.peoplestripe",
      "com.samsung.android.tvplus",
    ],
  ),
];

/* ------------------------------------------------------------ capture */

/** Packages currently disabled, or removed for user 0, on the device. */
export function captureEntries(pkgs: AppPackage[]): ProfileEntry[] {
  const out: ProfileEntry[] = [];
  for (const p of pkgs) {
    if (!p.installed) out.push({ pkg: p.name, action: "remove" });
    else if (!p.enabled) out.push({ pkg: p.name, action: "disable" });
  }
  return out.sort((a, b) => a.pkg.localeCompare(b.pkg));
}

export function makeProfile(
  name: string,
  description: string,
  info: Pick<DeviceInfo, "model" | "androidVersion"> | null | undefined,
  packages: ProfileEntry[],
): Profile {
  return {
    id: newId(),
    name: name.trim() || "Untitled profile",
    description: description.trim(),
    createdAt: Date.now(),
    source: {
      model: info?.model ?? "Unknown",
      androidVersion: info?.androidVersion ?? "?",
    },
    packages,
  };
}

export function duplicateProfile(p: Profile): Profile {
  return {
    ...p,
    id: newId(),
    name: `${p.name} (copy)`,
    createdAt: Date.now(),
    builtin: undefined,
    packages: p.packages.map((e) => ({ ...e })),
  };
}

export const countActions = (p: Profile) => ({
  disable: p.packages.filter((e) => e.action === "disable").length,
  remove: p.packages.filter((e) => e.action === "remove").length,
});

/* ------------------------------------------------------------ diff */

export type DiffGroup = "disable" | "remove" | "done" | "missing" | "blocked";

export interface DiffItem extends ProfileEntry {
  label: string;
  system: boolean;
}

export type ProfileDiff = Record<DiffGroup, DiffItem[]>;

export const DIFF_META: Record<
  DiffGroup,
  { label: string; tone: "amber" | "rose" | "emerald" | "slate" | "neutral" }
> = {
  disable: { label: "Will disable", tone: "amber" },
  remove: { label: "Will remove", tone: "rose" },
  done: { label: "Already done", tone: "emerald" },
  missing: { label: "Not installed here", tone: "slate" },
  blocked: { label: "Blocked: Core tier", tone: "neutral" },
};

export function diffProfile(p: Profile, pkgs: AppPackage[]): ProfileDiff {
  const byName = new Map(pkgs.map((x) => [x.name, x]));
  const d: ProfileDiff = {
    disable: [],
    remove: [],
    done: [],
    missing: [],
    blocked: [],
  };
  for (const e of p.packages) {
    const dev = byName.get(e.pkg);
    const k = knowledgeOf(e.pkg, dev?.system ?? true);
    const item: DiffItem = {
      ...e,
      label: k.label,
      system: dev?.system ?? true,
    };
    if (k.tier === "unsafe") d.blocked.push(item);
    else if (!dev) d.missing.push(item);
    else if (!dev.installed || (e.action === "disable" && !dev.enabled))
      d.done.push(item);
    else d[e.action].push(item);
  }
  return d;
}

/* ------------------------------------------------------------ apply */

interface JournalEntry {
  pkg: string;
  action: PackageAction;
  at: number;
}
// Same storage as the Apps page change journal (Apps → History).
const journalKey = (serial: string) => `orbit.journal.${serial}`;
function appendJournal(serial: string, e: JournalEntry) {
  let j: JournalEntry[] = [];
  try {
    j = JSON.parse(localStorage.getItem(journalKey(serial)) ?? "[]");
  } catch {
    /* corrupt journal: start over */
  }
  localStorage.setItem(
    journalKey(serial),
    JSON.stringify([...j, e].slice(-500)),
  );
}

/** Fired after a profile changes packages, so open views can reload. */
export const PACKAGES_CHANGED = "orbit:packages-changed";

export interface ApplyResult {
  ok: DiffItem[];
  failed: { item: DiffItem; error: string }[];
}

export async function applyDiff(
  client: DeviceClient,
  d: ProfileDiff,
  onProgress?: (done: number, total: number) => void,
): Promise<ApplyResult> {
  const work = [...d.disable, ...d.remove];
  const res: ApplyResult = { ok: [], failed: [] };
  for (const [i, item] of work.entries()) {
    const action: PackageAction =
      item.action === "remove" ? "uninstall" : "disable";
    try {
      // Belt and braces: never touch Core tier even if a diff was built elsewhere.
      if (knowledgeOf(item.pkg, item.system).tier === "unsafe")
        throw new Error("Core tier");
      await client.packageAction(item.pkg, action, item.system);
      appendJournal(client.serial, { pkg: item.pkg, action, at: Date.now() });
      res.ok.push(item);
    } catch (e) {
      res.failed.push({
        item,
        error: e instanceof Error ? e.message : String(e),
      });
    }
    onProgress?.(i + 1, work.length);
  }
  if (work.length)
    dispatchEvent(
      new CustomEvent(PACKAGES_CHANGED, { detail: { serial: client.serial } }),
    );
  return res;
}

/* ------------------------------------------------------------ import / export */

export const PROFILE_FORMAT = "orbit.profile";

export function serializeProfile(p: Profile): string {
  const { id, name, description, createdAt, source, packages } = p;
  return JSON.stringify(
    {
      format: PROFILE_FORMAT,
      version: 1,
      profile: { id, name, description, createdAt, source, packages },
    },
    null,
    2,
  );
}

export const profileFileName = (p: Profile) =>
  `orbit-profile-${
    p.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "untitled"
  }.json`;

const PKG_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/;
const MAX_PACKAGES = 5000;

/** Parse an exported profile file. Accepts a single profile, a wrapped profile, or a list. Throws with a readable message. */
export function parseProfiles(text: string): Profile[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Not a JSON file.");
  }
  const obj = raw as Record<string, unknown>;
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : Array.isArray(obj?.profiles)
      ? (obj.profiles as unknown[])
      : obj && typeof obj === "object" && "profile" in obj
        ? [obj.profile]
        : [raw];
  if (!list.length) throw new Error("The file has no profiles.");
  return list.map((x, i) =>
    validate(x, list.length > 1 ? `Profile ${i + 1}: ` : ""),
  );
}

function validate(x: unknown, where: string): Profile {
  if (!x || typeof x !== "object")
    throw new Error(`${where}not a profile object.`);
  const o = x as Record<string, unknown>;
  if (typeof o.name !== "string" || !o.name.trim())
    throw new Error(`${where}missing a name.`);
  if (!Array.isArray(o.packages))
    throw new Error(`${where}missing a packages list.`);
  if (o.packages.length > MAX_PACKAGES)
    throw new Error(`${where}too many packages (max ${MAX_PACKAGES}).`);
  const seen = new Set<string>();
  const packages: ProfileEntry[] = [];
  for (const [i, e] of (o.packages as unknown[]).entries()) {
    const r = e as Record<string, unknown>;
    if (
      !r ||
      typeof r.pkg !== "string" ||
      !PKG_RE.test(r.pkg) ||
      r.pkg.length > 255
    )
      throw new Error(`${where}package ${i + 1} has an invalid name.`);
    if (r.action !== "disable" && r.action !== "remove")
      throw new Error(
        `${where}${r.pkg} has an unknown action (use "disable" or "remove").`,
      );
    if (seen.has(r.pkg)) continue;
    seen.add(r.pkg);
    packages.push({ pkg: r.pkg, action: r.action });
  }
  const src = (o.source ?? {}) as Record<string, unknown>;
  return {
    id: newId(),
    name: o.name.trim().slice(0, 120),
    description:
      typeof o.description === "string" ? o.description.slice(0, 1000) : "",
    createdAt:
      typeof o.createdAt === "number" && Number.isFinite(o.createdAt)
        ? o.createdAt
        : Date.now(),
    source: {
      model: typeof src.model === "string" ? src.model.slice(0, 80) : "Unknown",
      androidVersion:
        typeof src.androidVersion === "string"
          ? src.androidVersion.slice(0, 20)
          : "?",
    },
    packages,
  };
}
