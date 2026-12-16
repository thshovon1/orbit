import { useVirtualizer } from "@tanstack/react-virtual";
import { Copy, Database, ExternalLink, KeyRound, Loader2, Search, ShieldCheck, Smartphone, Sparkles, Wrench } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast, useActive } from "@/app/store";
import { identify, loadCatalog, searchCatalog, type Catalog, type CatalogDevice } from "@/device/catalog";
import { LINKS, UNLOCK_META, vendorByBrand } from "@/device/vendors";
import { Badge, Button, Card, cx, Drawer, Empty, hashHue, SearchInput, Skeleton } from "@/ui/kit";

export default function CatalogPage() {
  const [cat, setCat] = useState<Catalog | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [brand, setBrand] = useState<string | null>(null);
  const [sel, setSel] = useState<CatalogDevice | null>(null);
  const dq = useDeferredValue(q);
  const active = useActive();

  useEffect(() => {
    loadCatalog().then(setCat, (e) => setErr(String(e)));
  }, []);

  const results = useMemo(() => (cat ? searchCatalog(cat, dq, brand, 50_000) : []), [cat, dq, brand]);
  const mine = useMemo(() => (cat && active?.info ? identify(cat, active.info.model, active.info.codename, active.info.brand) : undefined), [cat, active?.info]);
  const topBrands = useMemo(() => cat?.brands.slice(0, 18) ?? [], [cat]);

  const parentRef = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({ count: results.length, getScrollElement: () => parentRef.current, estimateSize: () => 60, overscan: 14 });

  if (err) return <Empty icon={<Database />} title="Couldn't load the device catalog" body={err} />;

  return (
    <div className="mx-auto flex h-full max-w-[1250px] flex-col gap-4 px-4 pb-24 md:px-6 md:pb-6">
      <div className="grid gap-4 md:grid-cols-[1fr_auto]">
        <Card className="relative overflow-hidden p-5">
          <div className="pointer-events-none absolute -top-20 -right-10 size-64 rounded-full bg-accent opacity-10 blur-3xl" />
          <div className="relative flex flex-wrap items-end gap-6">
            <div>
              <div className="text-xs font-medium tracking-wide text-faint uppercase">Android device catalog</div>
              <div className="mt-1 text-3xl font-semibold tracking-tight tabular">{cat ? cat.devices.length.toLocaleString() : "…"} <span className="text-lg font-medium text-muted">devices</span></div>
            </div>
            <Mini label="Brands" value={cat ? cat.brands.length.toLocaleString() : "…"} />
            <Mini label="Model variants" value={cat ? cat.sourceRows.toLocaleString() : "…"} />
            <Mini label="Snapshot" value={cat?.builtAt ?? "…"} />
          </div>
          <p className="relative mt-3 max-w-2xl text-xs leading-relaxed text-faint">Built from Google Play's public list of certified devices: marketing names, codenames and every model number. Vendor notes cover unlock policy, boot-mode keys and drivers.</p>
        </Card>
        {active?.info && (
          <Card className="flex min-w-[280px] flex-col justify-center p-5">
            <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-faint uppercase">
              <Sparkles className="size-3.5 text-accent" /> Your device
            </div>
            {mine ? (
              <button className="mt-2 text-left" onClick={() => setSel(mine)}>
                <div className="text-lg font-semibold">
                  {mine.brand} {mine.name}
                </div>
                <div className="text-xs text-muted">
                  {active.info.model} · <span className="font-mono">{active.info.codename}</span> · matched in catalog →
                </div>
              </button>
            ) : (
              <div className="mt-2 text-sm text-muted">{cat ? `${active.info.marketName} (${active.info.model}) isn't in Google's certified list.` : "Matching…"}</div>
            )}
          </Card>
        )}
      </div>

      <Card className="flex min-h-[520px] flex-1 flex-col overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4">
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput value={q} onChange={setQ} placeholder="Search name, model number or codename — e.g. “SM-S938”, “tokay”, “Redmi Note 13”" className="min-w-[260px] flex-1" autoFocus />
            <span className="tabular text-sm text-muted">{cat ? `${results.length.toLocaleString()} match${results.length === 1 ? "" : "es"}` : ""}</span>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            <Chip active={!brand} onClick={() => setBrand(null)}>
              All
            </Chip>
            {topBrands.map((b) => (
              <Chip key={b.name} active={brand === b.name} onClick={() => setBrand(brand === b.name ? null : b.name)}>
                {b.name} <span className="opacity-50">{b.count.toLocaleString()}</span>
              </Chip>
            ))}
            {brand && !topBrands.some((b) => b.name === brand) && <Chip active>{brand}</Chip>}
          </div>
        </div>
        {!cat ? (
          <div className="space-y-2 p-4">
            <div className="flex items-center gap-2 text-sm text-muted">
              <Loader2 className="size-4 spinner" /> Loading 42k devices…
            </div>
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : results.length === 0 ? (
          <Empty icon={<Search />} title="No devices match" body="Try a model number (SM-A556B), a codename (husky) or fewer words." />
        ) : (
          <div ref={parentRef} className="min-h-0 flex-1 overflow-y-auto" style={{ height: 560 }}>
            <div style={{ height: virt.getTotalSize(), position: "relative" }}>
              {virt.getVirtualItems().map((vi) => {
                const d = results[vi.index];
                return (
                  <button
                    key={d.i}
                    onClick={() => setSel(d)}
                    className={cx("absolute inset-x-0 flex items-center gap-3 border-b border-line px-4 text-left transition-colors hover:bg-panel-2", mine?.i === d.i && "bg-[color-mix(in_oklab,var(--a)_8%,transparent)]")}
                    style={{ top: vi.start, height: vi.size }}
                  >
                    <BrandMark brand={d.brand} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">
                        {d.name} {mine?.i === d.i && <Badge tone="accent" className="ml-1">Connected</Badge>}
                      </div>
                      <div className="truncate text-xs text-faint">{d.brand}</div>
                    </div>
                    <div className="hidden w-[30%] truncate font-mono text-[12px] text-muted md:block">{d.codes.join(", ")}</div>
                    <div className="hidden w-[24%] truncate text-right text-xs text-faint sm:block">
                      {d.models.length} model{d.models.length === 1 ? "" : "s"} · {d.models.slice(0, 2).join(", ")}
                      {d.models.length > 2 ? "…" : ""}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      <Drawer open={!!sel} onClose={() => setSel(null)} title={sel ? `${sel.brand} ${sel.name}` : ""}>
        {sel && <DeviceDetail d={sel} onBrand={(b) => (setBrand(b), setSel(null))} />}
      </Drawer>
    </div>
  );
}

function DeviceDetail({ d, onBrand }: { d: CatalogDevice; onBrand: (b: string) => void }) {
  const v = vendorByBrand(d.brand);
  const copy = (t: string) =>
    navigator.clipboard.writeText(t).then(
      () => toast({ tone: "success", title: `Copied ${t}` }),
      () => toast({ tone: "warn", title: "Clipboard blocked" }),
    );
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <BrandMark brand={d.brand} big />
        <div>
          <div className="text-lg font-semibold">{d.name}</div>
          <button className="text-sm text-accent hover:underline" onClick={() => onBrand(d.brand)}>
            All {d.brand} devices →
          </button>
        </div>
      </div>
      <Section title="Codenames" hint="The internal name: what TWRP, LineageOS and firmware files use">
        <div className="flex flex-wrap gap-1.5">
          {d.codes.map((c) => (
            <button key={c} onClick={() => copy(c)} className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel-2 px-2 py-1 font-mono text-xs hover:border-line-2">
              {c} <Copy className="size-3 text-faint" />
            </button>
          ))}
        </div>
      </Section>
      <Section title={`Model numbers · ${d.models.length}`} hint="Regional and carrier variants">
        <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
          {d.models.map((m) => (
            <span key={m} className="rounded-lg bg-panel-2 px-2 py-1 font-mono text-xs text-muted">
              {m}
            </span>
          ))}
        </div>
      </Section>
      {v ? (
        <>
          <Section title="Bootloader" icon={<ShieldCheck />}>
            <Badge tone={UNLOCK_META[v.unlock].tone}>{UNLOCK_META[v.unlock].label}</Badge>
            <p className="mt-2 text-sm leading-relaxed text-muted">{v.unlockNote}</p>
            {v.unlockUrl && (
              <a href={v.unlockUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm text-accent hover:underline">
                Official unlock instructions <ExternalLink className="size-3.5" />
              </a>
            )}
          </Section>
          {v.keys && (
            <Section title="Boot-mode key combos" icon={<KeyRound />} hint="From power-off">
              <div className="space-y-1.5 text-sm">
                {Object.entries(v.keys).map(([k, combo]) => (
                  <div key={k} className="flex gap-3 rounded-lg bg-panel-2 px-3 py-2">
                    <span className="w-24 shrink-0 text-faint capitalize">{k === "download" ? "Download" : k}</span>
                    <span>{combo}</span>
                  </div>
                ))}
              </div>
            </Section>
          )}
          <Section title="Drivers & flashing" icon={<Wrench />}>
            <p className="text-sm leading-relaxed text-muted">{v.windowsDriver}</p>
            {v.flashTool && <p className="mt-2 text-sm text-muted">Flashing: {v.flashTool}</p>}
            {v.id === "google" && (
              <div className="mt-2 flex gap-3 text-sm">
                <a className="inline-flex items-center gap-1 text-accent hover:underline" href={LINKS.factoryImages} target="_blank" rel="noreferrer">
                  Factory images <ExternalLink className="size-3.5" />
                </a>
              </div>
            )}
          </Section>
        </>
      ) : (
        <div className="rounded-xl bg-panel-2 p-4 text-sm text-muted">Orbit has no vendor notes for {d.brand} yet. Generic Android rules apply: enable OEM unlocking, then try `fastboot flashing unlock` from the Fastboot page.</div>
      )}
      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        <a href={`https://www.google.com/search?q=${encodeURIComponent(`${d.brand} ${d.name} specifications`)}`} target="_blank" rel="noreferrer">
          <Button size="sm" icon={<ExternalLink className="size-3.5" />}>Specs on the web</Button>
        </a>
        <a href={`https://wiki.lineageos.org/devices/${encodeURIComponent(d.codes[0] ?? "")}`} target="_blank" rel="noreferrer">
          <Button size="sm" icon={<Smartphone className="size-3.5" />}>LineageOS wiki</Button>
        </a>
      </div>
    </div>
  );
}

function Section({ title, hint, icon, children }: { title: string; hint?: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold [&_svg]:size-4 [&_svg]:text-accent">
        {icon}
        {title}
      </div>
      {hint && <div className="-mt-1.5 mb-2 text-xs text-faint">{hint}</div>}
      {children}
    </div>
  );
}

function BrandMark({ brand, big }: { brand: string; big?: boolean }) {
  const h = hashHue(brand);
  return (
    <span className={cx("grid shrink-0 place-items-center rounded-xl font-semibold text-white", big ? "size-12 text-lg" : "size-9 text-sm")} style={{ background: `linear-gradient(135deg, hsl(${h} 70% 55%), hsl(${(h + 40) % 360} 70% 40%))` }}>
      {brand.replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}

function Chip({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cx("shrink-0 rounded-full border px-3 py-1 text-xs whitespace-nowrap transition-colors", active ? "border-[color-mix(in_oklab,var(--a)_50%,transparent)] bg-[color-mix(in_oklab,var(--a)_14%,transparent)] text-fg" : "border-line text-muted hover:border-line-2 hover:text-fg")}>
      {children}
    </button>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] text-faint">{label}</div>
      <div className="tabular text-sm font-semibold">{value}</div>
    </div>
  );
}
