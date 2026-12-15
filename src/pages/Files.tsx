import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowUp,
  ChevronRight,
  Download,
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  HardDrive,
  Image,
  Link2,
  Music,
  Package,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
  Video,
  FileDown,
  Camera,
  Home,
} from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast, useActive, useSettings, withToast } from "@/app/store";
import type { FileEntry } from "@/device/types";
import { Button, Card, confirmDialog, cx, Dialog, download, Empty, formatBytes, Input, SearchInput, Skeleton, Spinner, timeAgo } from "@/ui/kit";

const PLACES = [
  { label: "Internal storage", path: "/sdcard", icon: HardDrive },
  { label: "Downloads", path: "/sdcard/Download", icon: FileDown },
  { label: "Camera", path: "/sdcard/DCIM/Camera", icon: Camera },
  { label: "Pictures", path: "/sdcard/Pictures", icon: Image },
  { label: "Documents", path: "/sdcard/Documents", icon: FileText },
  { label: "Music", path: "/sdcard/Music", icon: Music },
  { label: "Movies", path: "/sdcard/Movies", icon: Video },
  { label: "Device root", path: "/", icon: Home },
];

const IMG = /\.(png|jpe?g|gif|webp|bmp|heic|avif)$/i;
const VID = /\.(mp4|mkv|webm|mov|3gp)$/i;
const AUD = /\.(mp3|flac|m4a|aac|ogg|wav|opus)$/i;
const TXT = /\.(txt|md|log|json|xml|csv|prop|conf|ini|kts?|gradle|java|py|js|ts|sh|rc|html?|css|yaml|yml)$/i;

function iconFor(e: FileEntry) {
  if (e.type === "dir") return <Folder className="size-[18px] fill-[color-mix(in_oklab,var(--a)_30%,transparent)] text-accent" />;
  if (e.type === "link") return <Link2 className="size-[18px] text-info" />;
  if (IMG.test(e.name)) return <FileImage className="size-[18px] text-[#f472b6]" />;
  if (VID.test(e.name)) return <FileVideo className="size-[18px] text-[#a78bfa]" />;
  if (AUD.test(e.name)) return <FileAudio className="size-[18px] text-[#34d399]" />;
  if (/\.apk$/i.test(e.name)) return <Package className="size-[18px] text-[#84cc16]" />;
  if (/\.(zip|7z|rar|tar|gz|xz)$/i.test(e.name)) return <FileArchive className="size-[18px] text-warn" />;
  if (TXT.test(e.name)) return <FileCode className="size-[18px] text-info" />;
  return <File className="size-[18px] text-faint" />;
}

type SortKey = "name" | "size" | "mtime";

export default function Files() {
  const s = useActive();
  const client = s?.client;
  const confirmDestructive = useSettings((x) => x.confirmDestructive);
  const [path, setPath] = useState("/sdcard");
  const [entries, setEntries] = useState<FileEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [sel, setSel] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ entry: FileEntry; url?: string; text?: string; loading: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [nameDialog, setNameDialog] = useState<{ mode: "mkdir" | "rename"; entry?: FileEntry; value: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const parentRef = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (p = path) => {
      if (!client) return;
      setEntries(null);
      setError(null);
      try {
        setEntries(await client.ls(p));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setEntries([]);
      }
    },
    [client, path],
  );
  useEffect(() => {
    void load(path);
    setSel(null);
    setQ("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, client]);

  const list = useMemo(() => {
    const needle = dq.toLowerCase();
    return (entries ?? [])
      .filter((e) => !needle || e.name.toLowerCase().includes(needle))
      .sort((a, b) => {
        const da = a.type === "file" ? 1 : 0;
        const db = b.type === "file" ? 1 : 0;
        if (da !== db) return da - db;
        const k = sort.key;
        const v = k === "name" ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) : (a[k] as number) - (b[k] as number);
        return v * sort.dir;
      });
  }, [entries, dq, sort]);

  const virt = useVirtualizer({ count: list.length, getScrollElement: () => parentRef.current, estimateSize: () => 48, overscan: 16 });

  const open = async (e: FileEntry) => {
    if (e.type !== "file") return setPath(e.path);
    if (!client) return;
    const kind = IMG.test(e.name) || VID.test(e.name) || AUD.test(e.name) || TXT.test(e.name);
    if (!kind) return void dl(e);
    if (e.size > 200 * 1024 * 1024) return toast({ tone: "warn", title: "File is too large to preview", body: "Download it instead." });
    setPreview({ entry: e, loading: true });
    try {
      const blob = await client.pull(e.path);
      if (TXT.test(e.name)) setPreview({ entry: e, text: (await blob.slice(0, 512 * 1024).text()) || "(empty file)", loading: false });
      else setPreview({ entry: e, url: URL.createObjectURL(blob), loading: false });
    } catch (err) {
      setPreview(null);
      toast({ tone: "error", title: "Preview failed", body: String(err) });
    }
  };

  const dl = (e: FileEntry) => client && withToast(`Downloading ${e.name}…`, async (p) => download(await client.pull(e.path, (x) => p(x.total ? x.sent / x.total : 0)), e.name), `Saved ${e.name}`);

  const upload = async (files: FileList | File[]) => {
    if (!client) return;
    for (const f of Array.from(files)) await withToast(`Uploading ${f.name}…`, (p) => client.push(path, f, (x) => p(x.sent / x.total)), `Uploaded ${f.name}`);
    void load();
  };

  const remove = async (e: FileEntry) => {
    if (!client) return;
    if (confirmDestructive && !(await confirmDialog({ title: `Delete “${e.name}”?`, body: e.type === "dir" ? "The folder and everything inside it will be permanently deleted from the device." : "This permanently deletes the file from the device.", confirm: "Delete", danger: true }))) return;
    await withToast(`Deleting ${e.name}…`, () => client.rm(e.path), `Deleted ${e.name}`);
    void load();
  };

  const submitName = async () => {
    if (!client || !nameDialog?.value.trim()) return;
    const name = nameDialog.value.trim();
    const base = path.endsWith("/") ? path : path + "/";
    setNameDialog(null);
    if (nameDialog.mode === "mkdir") await withToast(`Creating ${name}…`, () => client.mkdir(base + name), `Created ${name}`);
    else if (nameDialog.entry) await withToast(`Renaming…`, () => client.rename(nameDialog.entry!.path, base + name), `Renamed to ${name}`);
    void load();
  };

  const crumbs = path.split("/").filter(Boolean);
  const up = () => setPath(path === "/" ? "/" : "/" + crumbs.slice(0, -1).join("/"));
  const toggleSort = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : 1 }));

  if (!s) return null;

  return (
    <div className="mx-auto flex h-full max-w-[1400px] gap-4 px-4 pb-24 md:px-6 md:pb-6">
      <Card className="hidden w-56 shrink-0 flex-col p-2 lg:flex">
        <div className="px-2.5 pt-2 pb-1.5 text-[11px] font-medium tracking-wide text-faint uppercase">Places</div>
        {PLACES.map((p) => (
          <button key={p.path} onClick={() => setPath(p.path)} className={cx("flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-colors", path === p.path ? "bg-panel-3 font-medium text-fg" : "text-muted hover:bg-panel-2 hover:text-fg")}>
            <p.icon className={cx("size-4", path === p.path ? "text-accent" : "text-faint")} />
            {p.label}
          </button>
        ))}
        {s.vitals && (
          <div className="mt-auto rounded-xl border border-line bg-panel-2 p-3 text-xs">
            <div className="flex justify-between text-muted">
              <span>Storage</span>
              <span className="tabular">{Math.round((s.vitals.storage.usedKb / Math.max(1, s.vitals.storage.totalKb)) * 100)}%</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-panel-3">
              <div className="h-full rounded-full bg-accent-grad" style={{ width: `${(s.vitals.storage.usedKb / Math.max(1, s.vitals.storage.totalKb)) * 100}%` }} />
            </div>
            <div className="mt-1.5 text-faint">{formatBytes((s.vitals.storage.totalKb - s.vitals.storage.usedKb) * 1024)} free</div>
          </div>
        )}
      </Card>

      <Card
        className="relative flex min-w-0 flex-1 flex-col overflow-hidden"
        onDragOver={(e) => (e.preventDefault(), setDragging(true))}
        onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void upload(e.dataTransfer.files);
        }}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <Button size="icon-sm" variant="ghost" onClick={up} disabled={path === "/"} aria-label="Up one level">
            <ArrowUp className="size-4" />
          </Button>
          {editing ? (
            <form
              className="min-w-0 flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                const v = (new FormData(e.currentTarget).get("p") as string).trim() || "/";
                setPath(v.startsWith("/") ? v : "/" + v);
                setEditing(false);
              }}
            >
              <Input name="p" defaultValue={path} autoFocus onBlur={() => setEditing(false)} className="font-mono" />
            </form>
          ) : (
            <div className="flex min-w-0 flex-1 items-center overflow-x-auto rounded-xl px-1 text-sm whitespace-nowrap" onDoubleClick={() => setEditing(true)} title="Double-click to type a path">
              <button onClick={() => setPath("/")} className="rounded-md px-1.5 py-1 text-muted hover:bg-panel-3 hover:text-fg">
                /
              </button>
              {crumbs.map((c, i) => (
                <span key={i} className="flex items-center">
                  <ChevronRight className="size-3.5 text-faint" />
                  <button onClick={() => setPath("/" + crumbs.slice(0, i + 1).join("/"))} className={cx("rounded-md px-1.5 py-1 hover:bg-panel-3", i === crumbs.length - 1 ? "font-medium text-fg" : "text-muted hover:text-fg")}>
                    {c}
                  </button>
                </span>
              ))}
            </div>
          )}
          <SearchInput value={q} onChange={setQ} placeholder="Filter" className="w-40" />
          <Button size="icon-sm" variant="ghost" onClick={() => load()} aria-label="Refresh">
            <RefreshCw className="size-4" />
          </Button>
          <Button size="sm" variant="ghost" icon={<FolderPlus className="size-3.5" />} onClick={() => setNameDialog({ mode: "mkdir", value: "" })}>
            New folder
          </Button>
          <Button size="sm" variant="primary" icon={<Upload className="size-3.5" />} onClick={() => fileRef.current?.click()}>
            Upload
          </Button>
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => e.target.files && void upload(e.target.files)} />
        </div>

        <div className="grid grid-cols-[1fr_96px] sm:grid-cols-[1fr_100px_120px_112px] gap-3 border-b border-line px-5 py-2 text-[11px] font-medium tracking-wide text-faint uppercase">
          {(["name", "size", "mtime"] as SortKey[]).map((k) => (
            <button key={k} onClick={() => toggleSort(k)} className={cx("text-left hover:text-fg", k !== "name" && "hidden text-right sm:block", sort.key === k && "text-muted")}>
              {k === "mtime" ? "Modified" : k === "name" ? "Name" : "Size"}
              {sort.key === k ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
            </button>
          ))}
          <span />
        </div>

        <div ref={parentRef} className="min-h-0 flex-1 overflow-y-auto">
          {entries === null ? (
            <div className="space-y-1.5 p-3">
              {Array.from({ length: 10 }, (_, i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : error ? (
            <Empty icon={<Folder />} title="Can't open this folder" body={error} action={<Button onClick={up}>Go up</Button>} />
          ) : !list.length ? (
            <Empty icon={<Folder />} title={q ? "Nothing matches" : "This folder is empty"} body="Drop files here to upload them." />
          ) : (
            <div style={{ height: virt.getTotalSize(), position: "relative" }}>
              {virt.getVirtualItems().map((vi) => {
                const e = list[vi.index];
                return (
                  <div key={e.path} className="absolute inset-x-0 px-2" style={{ height: vi.size, transform: `translateY(${vi.start}px)` }}>
                    <div
                      onClick={() => setSel(e.path)}
                      onDoubleClick={() => open(e)}
                      onKeyDown={(k) => k.key === "Enter" && open(e)}
                      tabIndex={0}
                      className={cx("group grid h-11 cursor-default grid-cols-[1fr_96px] sm:grid-cols-[1fr_100px_120px_112px] items-center gap-3 rounded-xl px-3 text-sm outline-none", sel === e.path ? "bg-[color-mix(in_oklab,var(--a)_12%,transparent)]" : "hover:bg-panel-2")}
                    >
                      <button className="flex min-w-0 items-center gap-3 text-left" onClick={() => open(e)}>
                        {iconFor(e)}
                        <span className="truncate">{e.name}</span>
                      </button>
                      <span className="tabular hidden text-right text-xs text-muted sm:block">{e.type === "file" ? formatBytes(e.size) : "—"}</span>
                      <span className="hidden text-right text-xs text-muted sm:block" title={new Date(e.mtime).toLocaleString()}>
                        {timeAgo(e.mtime)}
                      </span>
                      <span className="flex justify-end gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                        {e.type === "file" && (
                          <Button size="icon-sm" variant="ghost" title="Download" onClick={(x) => (x.stopPropagation(), void dl(e))}>
                            <Download className="size-3.5" />
                          </Button>
                        )}
                        <Button size="icon-sm" variant="ghost" title="Rename" onClick={(x) => (x.stopPropagation(), setNameDialog({ mode: "rename", entry: e, value: e.name }))}>
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button size="icon-sm" variant="ghost" title="Delete" className="hover:!text-bad" onClick={(x) => (x.stopPropagation(), void remove(e))}>
                          <Trash2 className="size-3.5" />
                        </Button>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="border-t border-line px-5 py-2 text-xs text-faint">
          {entries ? `${list.filter((e) => e.type !== "file").length} folders · ${list.filter((e) => e.type === "file").length} files · ${formatBytes(list.reduce((a, e) => a + (e.type === "file" ? e.size : 0), 0))}` : "Loading…"}
        </div>
        {dragging && (
          <div className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-[18px] border-2 border-dashed border-[var(--a)] bg-[color-mix(in_oklab,var(--a)_10%,transparent)] backdrop-blur-sm">
            <div className="text-center">
              <Upload className="mx-auto mb-2 size-8 text-accent" />
              <div className="font-semibold">Drop to upload to {path}</div>
            </div>
          </div>
        )}
      </Card>

      <Dialog
        open={!!preview}
        wide
        onClose={() => {
          if (preview?.url) URL.revokeObjectURL(preview.url);
          setPreview(null);
        }}
      >
        {preview && (
          <div>
            <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
              {iconFor(preview.entry)}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{preview.entry.name}</div>
                <div className="text-xs text-muted">{formatBytes(preview.entry.size)}</div>
              </div>
              <Button size="sm" icon={<Download className="size-3.5" />} onClick={() => dl(preview.entry)}>
                Download
              </Button>
            </div>
            <div className="grid max-h-[70vh] min-h-[240px] place-items-center overflow-auto bg-panel-2 p-4">
              {preview.loading ? (
                <Spinner className="size-6" />
              ) : preview.text !== undefined ? (
                <pre className="w-full self-start font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-fg">{preview.text}</pre>
              ) : IMG.test(preview.entry.name) ? (
                <img src={preview.url} alt={preview.entry.name} className="max-h-[66vh] rounded-xl object-contain shadow-2xl" />
              ) : VID.test(preview.entry.name) ? (
                <video src={preview.url} controls autoPlay className="max-h-[66vh] rounded-xl" />
              ) : (
                <audio src={preview.url} controls autoPlay className="w-full" />
              )}
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!nameDialog} onClose={() => setNameDialog(null)}>
        {nameDialog && (
          <form
            className="p-6"
            onSubmit={(e) => {
              e.preventDefault();
              void submitName();
            }}
          >
            <div className="text-lg font-semibold">{nameDialog.mode === "mkdir" ? "New folder" : "Rename"}</div>
            <Input className="mt-4" autoFocus value={nameDialog.value} onChange={(e) => setNameDialog({ ...nameDialog, value: e.target.value })} placeholder="Name" />
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setNameDialog(null)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={!nameDialog.value.trim() || /\//.test(nameDialog.value)}>
                {nameDialog.mode === "mkdir" ? "Create" : "Rename"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
