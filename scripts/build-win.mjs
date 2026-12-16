#!/usr/bin/env node
// Builds the Windows installer: release/Orbit-Setup-<version>-x64.exe
//
//   1. vite build                          -> dist/
//   2. electron-builder --win --x64 --dir  -> release/win-unpacked/ (Orbit.exe with icon + version info)
//   3. makensis build/installer.nsi        -> release/Orbit-Setup-<version>-x64.exe
//
// Works on Windows, Linux and macOS: needs NSIS 3 (makensis) on PATH, or MAKENSIS=<path>.
// No Wine needed: the NSIS script writes its uninstaller at install time.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32", ...opts });

const skipBuild = process.argv.includes("--skip-build");
if (!skipBuild) {
  console.log("\n▸ Building the UI");
  run(npx, ["vite", "build"]);
  console.log("\n▸ Packaging Orbit.exe");
  run(npx, ["electron-builder", "--win", "--x64", "--dir"]);
}

const src = join(root, "release", "win-unpacked");
const out = join(root, "release", `Orbit-Setup-${version}-x64.exe`);
console.log("\n▸ Building the installer");
run(process.env.MAKENSIS || "makensis", ["-V2", "-INPUTCHARSET", "UTF8", `-DVERSION=${version}`, `-DSRC=${src}`, `-DOUTFILE=${out}`, join(root, "build", "installer.nsi")]);

const sha = createHash("sha256").update(readFileSync(out)).digest("hex");
writeFileSync(`${out}.sha256`, `${sha}  Orbit-Setup-${version}-x64.exe\n`);
console.log(`\n✓ ${out}\n  ${(statSync(out).size / 1048576).toFixed(1)} MB · sha256 ${sha}\n`);
