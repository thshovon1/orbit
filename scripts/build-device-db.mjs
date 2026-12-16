#!/usr/bin/env node
// Builds public/data/devices.tsv from Google Play's public "supported devices" list.
// Usage: node scripts/build-device-db.mjs [path/to/supported_devices.csv]
// Without a path it downloads the CSV from Google (UTF-16LE).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = "https://storage.googleapis.com/play_public/supported_devices.csv";
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../public/data/devices.tsv");

const BRAND_FIX = { lge: "LG", lg: "LG", samsung: "Samsung", google: "Google", xiaomi: "Xiaomi", redmi: "Redmi", poco: "POCO", oneplus: "OnePlus", oppo: "OPPO", vivo: "vivo", realme: "realme", motorola: "Motorola", sony: "Sony", huawei: "HUAWEI", honor: "HONOR", asus: "ASUS", lenovo: "Lenovo", nokia: "Nokia", zte: "ZTE", tecno: "TECNO", infinix: "Infinix", itel: "itel", nothing: "Nothing", htc: "HTC", meizu: "Meizu", iqoo: "iQOO", tcl: "TCL", alcatel: "Alcatel", sharp: "Sharp", kyocera: "Kyocera", fairphone: "Fairphone", hmd: "HMD", blackview: "Blackview", ulefone: "Ulefone", doogee: "DOOGEE", oukitel: "OUKITEL", cmf: "CMF" };

function parseCsv(text) {
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') (cur += '"'), i++;
        else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(cur), (cur = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur), rows.push(row), (row = []), (cur = "");
    } else cur += c;
  }
  if (cur || row.length) row.push(cur), rows.push(row);
  return rows;
}

const clean = (s) => (s ?? "").replace(/[\t\n\r]+/g, " ").replace(/\\'/g, "'").replace(/\s+/g, " ").trim();

const buf = process.argv[2] ? readFileSync(process.argv[2]) : Buffer.from(await (await fetch(SRC)).arrayBuffer());
const text = (buf[0] === 0xff && buf[1] === 0xfe ? buf.subarray(2).toString("utf16le") : buf.toString("utf8")).replace(/^﻿/, "");
const rows = parseCsv(text).slice(1).filter((r) => r.length >= 4);

// Group by brand + marketing name; keep every codename and model.
const groups = new Map();
for (const [b, m, d, model] of rows) {
  const brandRaw = clean(b);
  const brand = BRAND_FIX[brandRaw.toLowerCase()] ?? brandRaw;
  const name = clean(m) || clean(model) || clean(d);
  if (!name) continue;
  const key = `${brand}\u0000${name}`;
  let g = groups.get(key);
  if (!g) groups.set(key, (g = { brand, name, codes: new Set(), models: new Set() }));
  if (clean(d)) g.codes.add(clean(d));
  if (clean(model)) g.models.add(clean(model));
}
const list = [...groups.values()].sort((a, b) => a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name));
const brands = [...new Set(list.map((g) => g.brand))];
const bi = new Map(brands.map((b, i) => [b, i]));
const lines = [
  `#orbit-devices\t1\t${new Date().toISOString().slice(0, 10)}\t${rows.length}`,
  brands.join("\t"),
  ...list.map((g) => [bi.get(g.brand), g.name, [...g.codes].join(","), [...g.models].join(",")].join("\t")),
];
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, lines.join("\n") + "\n");
console.log(`${rows.length} source rows → ${list.length} devices, ${brands.length} brands → ${OUT}`);
