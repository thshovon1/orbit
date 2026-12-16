import { unzip, zip, type Unzipped } from "fflate";

/**
 * Split-APK bundles: .apks (SAI / bundletool), .xapk (APKPure, may carry OBB data),
 * .apkm (APKMirror, when not encrypted) and plain multi-APK selections.
 */
export interface ExpandedBundle {
  packageName?: string;
  apks: File[];
  /** OBB expansion files to copy to /sdcard/Android/obb/<pkg>/ */
  obbs: { file: File; devicePath: string }[];
  skipped: string[];
}

export const isBundle = (name: string) => /\.(apks|xapk|apkm)$/i.test(name);
export const looksLikeSplitSet = (files: File[]) => files.length > 1 && files.every((f) => /\.apk$/i.test(f.name)) && files.some((f) => /^(base|split_)/i.test(f.name) || /split/i.test(f.name));

const unzipAsync = (data: Uint8Array) => new Promise<Unzipped>((res, rej) => unzip(data, (err, out) => (err ? rej(err) : res(out))));

/** Keep the base, feature splits, every density/language split, and only the ABI splits this device can run. */
export function chooseSplits(names: string[], deviceAbis: string[]) {
  const abiTag = (n: string) => /config\.(arm64_v8a|armeabi_v7a|armeabi|x86_64|x86|mips64|mips)\b/i.exec(n)?.[1]?.toLowerCase();
  const want = deviceAbis.map((a) => a.replace(/-/g, "_").toLowerCase());
  const abiSplits = names.filter((n) => abiTag(n));
  const matching = abiSplits.filter((n) => want.includes(abiTag(n)!));
  // prefer the first (primary) ABI if several match
  const keepAbi = matching.length ? [matching.sort((a, b) => want.indexOf(abiTag(a)!) - want.indexOf(abiTag(b)!))[0]] : abiSplits;
  return names.filter((n) => !abiTag(n) || keepAbi.includes(n));
}

export async function expandBundle(file: File, deviceAbis: string[]): Promise<ExpandedBundle> {
  let entries: Unzipped;
  try {
    entries = await unzipAsync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error(`${file.name} isn't a readable zip. Newer .apkm files are encrypted by APKMirror and can only be opened by their installer.`);
  }
  const names = Object.keys(entries);
  let packageName: string | undefined;
  const obbs: ExpandedBundle["obbs"] = [];
  const manifest = entries["manifest.json"];
  if (manifest) {
    try {
      const m = JSON.parse(new TextDecoder().decode(manifest)) as { package_name?: string; expansions?: { file: string; install_path: string }[] };
      packageName = m.package_name;
      for (const x of m.expansions ?? []) {
        const data = entries[x.file];
        if (data) obbs.push({ file: new File([data as BlobPart], x.file.split("/").pop()!), devicePath: "/sdcard/" + x.install_path.replace(/^\/?(sdcard\/)?/, "") });
      }
    } catch {
      /* optional metadata */
    }
  }
  const apkNames = names.filter((n) => /\.apk$/i.test(n) && !n.startsWith("__MACOSX"));
  if (!apkNames.length) throw new Error(`No APKs found inside ${file.name}.`);
  const keep = chooseSplits(apkNames, deviceAbis);
  const apks = keep.map((n) => new File([entries[n] as BlobPart], n.split("/").pop()!, { type: "application/vnd.android.package-archive" }));
  // base first: some installers expect it
  apks.sort((a, b) => Number(/^base/i.test(b.name)) - Number(/^base/i.test(a.name)));
  return { packageName, apks, obbs, skipped: apkNames.filter((n) => !keep.includes(n)) };
}

/** Pack several APKs (base + splits) into a .apks archive that SAI and Orbit can reinstall. */
export function packApks(files: { name: string; data: Uint8Array }[]): Promise<Blob> {
  const input: Record<string, [Uint8Array, { level: 0 }]> = {};
  for (const f of files) input[f.name] = [f.data, { level: 0 }];
  return new Promise((res, rej) => zip(input, (err, out) => (err ? rej(err) : res(new Blob([out as BlobPart], { type: "application/zip" })))));
}
