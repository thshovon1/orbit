/**
 * Device catalog built from Google Play's public "supported devices" list
 * (scripts/build-device-db.mjs). Loaded lazily, searched in memory.
 */
export interface CatalogDevice {
  i: number;
  brand: string;
  name: string;
  codes: string[];
  models: string[];
  /** lower-cased haystack for search */
  hay: string;
}

export interface Catalog {
  devices: CatalogDevice[];
  brands: { name: string; count: number }[];
  builtAt: string;
  sourceRows: number;
}

let cached: Promise<Catalog> | null = null;

export function loadCatalog(): Promise<Catalog> {
  cached ??= (async () => {
    const res = await fetch(`${import.meta.env.BASE_URL}data/devices.tsv`);
    if (!res.ok) throw new Error(`Device catalog unavailable (${res.status})`);
    const text = await res.text();
    const lines = text.split("\n");
    const [, , builtAt = "", rows = "0"] = lines[0].split("\t");
    const brandNames = lines[1].split("\t");
    const counts = new Map<number, number>();
    const devices: CatalogDevice[] = [];
    for (let li = 2; li < lines.length; li++) {
      const l = lines[li];
      if (!l) continue;
      const [b, name, codes, models] = l.split("\t");
      const bi = Number(b);
      counts.set(bi, (counts.get(bi) ?? 0) + 1);
      const brand = brandNames[bi] ?? "";
      const c = codes ? codes.split(",") : [];
      const m = models ? models.split(",") : [];
      devices.push({ i: devices.length, brand, name, codes: c, models: m, hay: `${brand} ${name} ${codes} ${models}`.toLowerCase() });
    }
    const brands = [...counts].map(([i, count]) => ({ name: brandNames[i], count })).sort((a, b) => b.count - a.count);
    return { devices, brands, builtAt, sourceRows: Number(rows) };
  })();
  cached.catch(() => (cached = null));
  return cached;
}

/** Every term must appear somewhere; exact model/codename hits rank first. */
export function searchCatalog(cat: Catalog, query: string, brand: string | null, limit = 5000): CatalogDevice[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const out: { d: CatalogDevice; score: number }[] = [];
  for (const d of cat.devices) {
    if (brand && d.brand !== brand) continue;
    if (terms.length && !terms.every((t) => d.hay.includes(t))) continue;
    let score = 0;
    if (terms.length) {
      const q = query.trim().toLowerCase();
      if (d.models.some((m) => m.toLowerCase() === q) || d.codes.some((c) => c.toLowerCase() === q)) score += 100;
      if (d.name.toLowerCase() === q) score += 80;
      if (d.name.toLowerCase().startsWith(terms[0]) || `${d.brand} ${d.name}`.toLowerCase().startsWith(q)) score += 20;
    }
    out.push({ d, score });
    if (!terms.length && out.length >= limit) break;
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit).map((x) => x.d);
}

/** Find the catalog entry for a connected device by model number and/or codename. */
export function identify(cat: Catalog, model: string, codename: string, brand?: string): CatalogDevice | undefined {
  const m = model.toLowerCase();
  const c = codename.toLowerCase();
  const b = brand?.toLowerCase();
  const byModel = cat.devices.filter((d) => d.models.some((x) => x.toLowerCase() === m));
  const pick = (list: CatalogDevice[]) => list.find((d) => !b || d.brand.toLowerCase() === b || d.hay.startsWith(b)) ?? list[0];
  if (byModel.length) return pick(byModel.filter((d) => !c || d.codes.some((x) => x.toLowerCase() === c)).concat(byModel));
  return pick(cat.devices.filter((d) => c && d.codes.some((x) => x.toLowerCase() === c)));
}
