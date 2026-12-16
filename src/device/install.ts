import type { DeviceClient, DeviceInfo } from "@/device/types";

/**
 * One unit of an app install: a split set picked together, a bundle (.apks / .xapk / .apkm / .zip),
 * a single .apk, or a file Orbit can't install. Shared by the Apps page and the broadcast panel.
 */
export type InstallJob =
  | { kind: "split"; files: File[]; title: string }
  | { kind: "bundle"; file: File; title: string }
  | { kind: "apk"; file: File; title: string }
  | { kind: "invalid"; file: File; title: string };

/** ABIs to pick bundle splits for: the primary one plus 32-bit ARM on 64-bit phones. */
export function deviceAbis(info: DeviceInfo | null | undefined): string[] {
  return info?.abi ? [info.abi, ...(info.abi.includes("64") ? ["armeabi-v7a"] : [])] : ["arm64-v8a"];
}

/** Group picked files into install jobs. base.apk + split_*.apk picked together → one split install session. */
export async function planInstall(files: File[]): Promise<InstallJob[]> {
  const { isBundle, looksLikeSplitSet } = await import("@/device/bundles");
  if (looksLikeSplitSet(files)) return [{ kind: "split", files, title: `Installing ${files.length} split APKs…` }];
  return files.map((file): InstallJob => {
    if (isBundle(file.name) || /\.zip$/i.test(file.name)) return { kind: "bundle", file, title: `Installing ${file.name}…` };
    if (/\.apk$/i.test(file.name)) return { kind: "apk", file, title: `Installing ${file.name}…` };
    return { kind: "invalid", file, title: `${file.name} is not an APK or app bundle` };
  });
}

/** Run one job on one device. Resolves to a short result detail (installer output, splits and OBBs used). */
export async function runInstallJob(client: DeviceClient, job: InstallJob, abis: string[], progress: (p: number) => void): Promise<string> {
  switch (job.kind) {
    case "split":
      return client.installSplitApks(job.files, (x) => progress(x.sent / x.total));
    case "apk":
      return client.installApk(job.file, (x) => progress(x.sent / x.total));
    case "invalid":
      throw new Error(job.title);
    case "bundle": {
      const { expandBundle } = await import("@/device/bundles");
      const b = await expandBundle(job.file, abis);
      const r = await client.installSplitApks(b.apks, (x) => progress((x.sent / x.total) * (b.obbs.length ? 0.8 : 1)));
      for (const [i, o] of b.obbs.entries()) {
        const dir = o.devicePath.slice(0, o.devicePath.lastIndexOf("/"));
        await client.mkdir(dir).catch(() => {});
        await client.push(dir, o.file, (x) => progress(0.8 + ((i + x.sent / x.total) / b.obbs.length) * 0.2));
      }
      return `${b.apks.length} APK${b.apks.length > 1 ? "s" : ""}${b.obbs.length ? ` + ${b.obbs.length} OBB` : ""}${b.skipped.length ? ` (skipped ${b.skipped.length} other-ABI split${b.skipped.length > 1 ? "s" : ""})` : ""} · ${r}`;
    }
  }
}

/** Success line for a finished job, as shown in the Apps page toast. */
export function installedTitle(job: InstallJob, result: string): string {
  if (job.kind === "split") return `Installed split app · ${result}`;
  if (job.kind === "bundle") return `Installed ${job.file.name} · ${result}`;
  return `Installed ${job.file.name}`;
}
