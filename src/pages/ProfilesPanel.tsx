import {
  BookmarkPlus,
  ChevronDown,
  CircleCheck,
  Copy,
  FileDown,
  FileUp,
  Layers,
  Pencil,
  Play,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast, useActive } from "@/app/store";
import {
  applyDiff,
  captureEntries,
  countActions,
  DIFF_META,
  diffProfile,
  duplicateProfile,
  makeProfile,
  parseProfiles,
  profileFileName,
  serializeProfile,
  STARTER_PROFILES,
  useProfiles,
  type ApplyResult,
  type DiffGroup,
  type Profile,
  type ProfileDiff,
  type ProfileEntry,
} from "@/device/profiles";
import { knowledgeOf } from "@/device/knowledge";
import {
  Badge,
  Button,
  Card,
  confirmDialog,
  cx,
  Dialog,
  download,
  Empty,
  Input,
  ProgressBar,
  Skeleton,
} from "@/ui/kit";

/** Dialogs are portalled to <body> so they also work inside a Drawer (which is transformed). */
function Modal(props: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const { open, onClose } = props;
  // Escape closes only this dialog, not a Drawer it was opened from.
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    addEventListener("keydown", h, true);
    return () => removeEventListener("keydown", h, true);
  }, [open, onClose]);
  return createPortal(<Dialog {...props} />, document.body);
}

export function ProfilesPanel() {
  const s = useActive();
  const client = s?.client;
  const profiles = useProfiles((x) => x.profiles);
  const { add, update, remove } = useProfiles.getState();
  const [saving, setSaving] = useState(false);
  const [applying, setApplying] = useState<Profile | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const importFiles = async (files: FileList) => {
    let n = 0;
    for (const f of Array.from(files)) {
      try {
        if (f.size > 2_000_000) throw new Error("File is larger than 2 MB.");
        const list = parseProfiles(await f.text());
        for (const p of list.reverse()) add(p);
        n += list.length;
      } catch (e) {
        toast({
          tone: "error",
          title: `Couldn't import ${f.name}`,
          body: e instanceof Error ? e.message : String(e),
        });
      }
    }
    if (n)
      toast({
        tone: "success",
        title: `Imported ${n} profile${n > 1 ? "s" : ""}`,
      });
  };

  const del = async (p: Profile) => {
    if (
      await confirmDialog({
        title: `Delete “${p.name}”?`,
        body: "The profile is removed from this browser. Apps on your devices are not changed.",
        confirm: "Delete",
        danger: true,
      })
    ) {
      remove(p.id);
      toast({ tone: "success", title: "Profile deleted" });
    }
  };

  const dup = (p: Profile) => {
    add(duplicateProfile(p));
    toast({ tone: "success", title: `Duplicated ${p.name}` });
  };

  return (
    <div className="flex flex-col gap-4" data-testid="profiles-panel">
      <Card>
        <div className="flex flex-wrap items-center gap-3 p-4 px-5">
          <div className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-panel-3 text-accent [&_svg]:size-4">
            <Layers />
          </div>
          <div className="min-w-[180px] flex-1">
            <div className="text-[14px] font-semibold tracking-tight">
              Debloat profiles
            </div>
            <div className="text-xs text-muted">
              Save which apps are disabled or removed, then replay that list on
              any device.
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              icon={<FileUp className="size-3.5" />}
              onClick={() => fileRef.current?.click()}
            >
              Import
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={<BookmarkPlus className="size-3.5" />}
              onClick={() => setSaving(true)}
              disabled={!client}
            >
              Save current state
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              multiple
              hidden
              data-testid="profile-import"
              onChange={(e) => {
                if (e.target.files) void importFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        </div>
        {!client && (
          <div className="-mt-1 px-5 pb-4 text-sm text-muted">
            Connect a device to save or apply profiles. You can still import,
            export and manage them here.
          </div>
        )}
      </Card>

      <Section title="Your profiles" count={profiles.length}>
        {!profiles.length ? (
          <Empty
            icon={<Layers />}
            title="No profiles yet"
            body="Disable or remove apps, then save the current state as a profile. Or duplicate a starter profile below."
            className="!py-10"
          />
        ) : (
          profiles.map((p) => (
            <ProfileCard
              key={p.id}
              p={p}
              canApply={!!client}
              onApply={() => setApplying(p)}
              onDuplicate={() => dup(p)}
              onDelete={() => del(p)}
              onRename={(name, description) =>
                update(p.id, { name, description })
              }
            />
          ))
        )}
      </Section>

      <Section title="Starter profiles" count={STARTER_PROFILES.length}>
        {STARTER_PROFILES.map((p) => (
          <ProfileCard
            key={p.id}
            p={p}
            canApply={!!client}
            onApply={() => setApplying(p)}
            onDuplicate={() => dup(p)}
          />
        ))}
      </Section>

      <SaveDialog open={saving} onClose={() => setSaving(false)} />
      <ApplyDialog profile={applying} onClose={() => setApplying(null)} />
    </div>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 px-1 text-xs font-medium tracking-wide text-faint uppercase">
        {title}
        <span className="tabular">{count}</span>
      </div>
      {children}
    </div>
  );
}

function ProfileCard({
  p,
  canApply,
  onApply,
  onDuplicate,
  onDelete,
  onRename,
}: {
  p: Profile;
  canApply: boolean;
  onApply: () => void;
  onDuplicate: () => void;
  onDelete?: () => void;
  onRename?: (name: string, description: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(p.name);
  const [desc, setDesc] = useState(p.description);
  const [open, setOpen] = useState(false);
  const c = countActions(p);
  const save = () => {
    if (!name.trim()) return;
    onRename?.(name.trim().slice(0, 120), desc.trim().slice(0, 1000));
    setEditing(false);
  };
  return (
    <Card className="p-4" data-testid="profile-card" data-profile={p.name}>
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setEditing(false);
            }
          }}
        >
          <Input
            aria-label="Profile name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            maxLength={120}
          />
          <Input
            aria-label="Profile description"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Description (optional)"
            maxLength={1000}
          />
          <div className="flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => (
                setEditing(false),
                setName(p.name),
                setDesc(p.description)
              )}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              type="submit"
              disabled={!name.trim()}
            >
              Save
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-semibold tracking-tight">
                  {p.name}
                </span>
                {p.builtin && <Badge tone="accent">Starter</Badge>}
              </div>
              <div className="mt-0.5 text-xs text-faint">
                {p.builtin
                  ? "Built in · read-only"
                  : `From ${p.source.model} · Android ${p.source.androidVersion} · ${new Date(p.createdAt).toLocaleDateString()}`}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {c.disable > 0 && <Badge tone="amber">{c.disable} disable</Badge>}
              {c.remove > 0 && <Badge tone="rose">{c.remove} remove</Badge>}
              {!p.packages.length && <Badge tone="slate">Empty</Badge>}
            </div>
          </div>
          {p.description && (
            <p className="mt-2 text-sm text-muted">{p.description}</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="primary"
              icon={<Play className="size-3.5" />}
              onClick={onApply}
              disabled={!canApply || !p.packages.length}
              title={canApply ? undefined : "Connect a device first"}
            >
              Apply to this device
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={
                <ChevronDown
                  className={cx(
                    "size-3.5 transition-transform",
                    open && "rotate-180",
                  )}
                />
              }
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
            >
              Packages
            </Button>
            <div className="ml-auto flex items-center gap-0.5">
              {onRename && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title="Rename"
                  aria-label={`Rename ${p.name}`}
                  onClick={() => setEditing(true)}
                >
                  <Pencil className="size-3.5" />
                </Button>
              )}
              <Button
                size="icon-sm"
                variant="ghost"
                title="Duplicate"
                aria-label={`Duplicate ${p.name}`}
                onClick={onDuplicate}
              >
                <Copy className="size-3.5" />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                title="Export JSON"
                aria-label={`Export ${p.name}`}
                onClick={() =>
                  download(
                    new Blob([serializeProfile(p)], {
                      type: "application/json",
                    }),
                    profileFileName(p),
                  )
                }
              >
                <FileDown className="size-3.5" />
              </Button>
              {onDelete && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title="Delete"
                  aria-label={`Delete ${p.name}`}
                  onClick={onDelete}
                  className="hover:!text-bad"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          </div>
          {open && <EntryList entries={p.packages} className="mt-3 max-h-60" />}
        </>
      )}
    </Card>
  );
}

function EntryList({
  entries,
  className,
}: {
  entries: (ProfileEntry & { label?: string })[];
  className?: string;
}) {
  if (!entries.length)
    return <div className="py-2 text-xs text-faint">No packages</div>;
  return (
    <div
      className={cx(
        "overflow-y-auto rounded-xl border border-line bg-panel-2 p-1",
        className,
      )}
    >
      {entries.map((e) => (
        <div
          key={e.pkg}
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate">
              {e.label ?? knowledgeOf(e.pkg, true).label}
            </span>
            <span className="block truncate font-mono text-[11px] text-faint">
              {e.pkg}
            </span>
          </span>
          <Badge tone={e.action === "remove" ? "rose" : "amber"}>
            {e.action}
          </Badge>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ save */

function SaveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useActive();
  const [entries, setEntries] = useState<ProfileEntry[] | null>(null);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  useEffect(() => {
    if (!open || !s) return;
    setEntries(null);
    setName(
      `${s.info?.marketName || s.info?.model || "Device"} · ${new Date().toLocaleDateString()}`,
    );
    setDesc("");
    let live = true;
    s.client
      .packages()
      .then((p) => live && setEntries(captureEntries(p)))
      .catch((e) => {
        toast({
          tone: "error",
          title: "Couldn't list packages",
          body: String(e),
        });
        onClose();
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, s?.client]);
  const c = useMemo(
    () => ({
      disable: entries?.filter((e) => e.action === "disable").length ?? 0,
      remove: entries?.filter((e) => e.action === "remove").length ?? 0,
    }),
    [entries],
  );
  const save = () => {
    if (!entries?.length || !name.trim()) return;
    useProfiles.getState().add(makeProfile(name, desc, s?.info, entries));
    toast({
      tone: "success",
      title: `Saved profile ${name.trim()}`,
      body: `${entries.length} package${entries.length > 1 ? "s" : ""}`,
    });
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose}>
      <form
        className="p-6"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="text-lg font-semibold tracking-tight">
          Save current state as profile
        </div>
        <p className="mt-1 text-sm text-muted">
          Captures every app that is disabled, or removed for user 0, on this
          device.
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <Input
            aria-label="Profile name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Profile name"
            maxLength={120}
            autoFocus
          />
          <Input
            aria-label="Profile description"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Description (optional)"
            maxLength={1000}
          />
        </div>
        <div className="mt-4">
          {!entries ? (
            <Skeleton className="h-24" />
          ) : !entries.length ? (
            <div className="rounded-xl border border-line bg-panel-2 px-4 py-6 text-center text-sm text-muted">
              Nothing is disabled or removed on this device yet.
            </div>
          ) : (
            <>
              <div className="mb-2 flex items-center gap-1.5">
                {c.disable > 0 && (
                  <Badge tone="amber">{c.disable} disabled</Badge>
                )}
                {c.remove > 0 && <Badge tone="rose">{c.remove} removed</Badge>}
              </div>
              <EntryList entries={entries} className="max-h-56" />
            </>
          )}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={!entries?.length || !name.trim()}
          >
            Save profile
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------ apply */

const GROUPS: DiffGroup[] = ["disable", "remove", "done", "missing", "blocked"];

function ApplyDialog({
  profile,
  onClose,
}: {
  profile: Profile | null;
  onClose: () => void;
}) {
  const s = useActive();
  const [diff, setDiff] = useState<ProfileDiff | null>(null);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [result, setResult] = useState<ApplyResult | null>(null);
  const running = !!progress && !result;
  useEffect(() => {
    setDiff(null);
    setProgress(null);
    setResult(null);
    if (!profile || !s) return;
    let live = true;
    s.client
      .packages()
      .then((p) => live && setDiff(diffProfile(profile, p)))
      .catch((e) => {
        toast({
          tone: "error",
          title: "Couldn't list packages",
          body: String(e),
        });
        onClose();
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, s?.client]);

  const todo = diff ? diff.disable.length + diff.remove.length : 0;
  const run = async () => {
    if (!s || !diff || !todo) return;
    setProgress({ done: 0, total: todo });
    const r = await applyDiff(s.client, diff, (done, total) =>
      setProgress({ done, total }),
    );
    setResult(r);
    toast({
      tone:
        r.failed.length && !r.ok.length
          ? "error"
          : r.failed.length
            ? "warn"
            : "success",
      title: `Applied ${profile?.name}`,
      body: `${r.ok.length} changed${r.failed.length ? ` · ${r.failed.length} failed` : ""}`,
    });
  };
  const close = () => !running && onClose();

  return (
    <Modal open={!!profile} onClose={close} wide>
      {profile && (
        <div className="flex max-h-[85vh] flex-col" data-testid="apply-dialog">
          <div className="border-b border-line px-6 pt-5 pb-4">
            <div className="text-lg font-semibold tracking-tight">
              Apply “{profile.name}”
            </div>
            <div className="mt-0.5 text-sm text-muted">
              to {s?.info?.marketName ?? s?.client.serial ?? "this device"}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
            {!diff ? (
              <div className="space-y-2">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
            ) : result ? (
              <ResultSummary r={result} />
            ) : progress ? (
              <div className="py-6">
                <div className="mb-2 flex justify-between text-sm">
                  <span>Applying…</span>
                  <span className="tabular text-muted">
                    {progress.done} of {progress.total}
                  </span>
                </div>
                <ProgressBar
                  value={progress.done / Math.max(1, progress.total)}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {GROUPS.map((g) => (
                  <DiffSection
                    key={g}
                    group={g}
                    items={diff[g]}
                    defaultOpen={g === "disable" || g === "remove"}
                  />
                ))}
                {!todo && (
                  <div className="mt-2 text-sm text-muted">
                    Nothing to change. This device already matches the profile.
                  </div>
                )}
                {diff.remove.length > 0 && (
                  <div className="mt-2 flex items-start gap-2 text-xs text-warn">
                    <TriangleAlert className="mt-px size-3.5 shrink-0" />
                    System apps are removed for user 0 only. User-installed apps
                    are fully uninstalled.
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 border-t border-line px-6 py-4">
            <span className="mr-auto text-xs text-faint">
              Every change is journaled. Undo it from Apps → History.
            </span>
            {result ? (
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            ) : (
              <>
                <Button variant="ghost" onClick={close} disabled={running}>
                  Cancel
                </Button>
                <Button
                  variant={diff?.remove.length ? "danger" : "primary"}
                  onClick={run}
                  disabled={!diff || !todo}
                  loading={running}
                >
                  {todo
                    ? `Apply ${todo} change${todo > 1 ? "s" : ""}`
                    : "Apply"}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function DiffSection({
  group,
  items,
  defaultOpen,
}: {
  group: DiffGroup;
  items: ProfileDiff[DiffGroup];
  defaultOpen: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const m = DIFF_META[group];
  return (
    <div
      className="rounded-xl border border-line"
      data-testid={`diff-${group}`}
    >
      <button
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm disabled:cursor-default"
        onClick={() => setOpen((o) => !o)}
        disabled={!items.length}
        aria-expanded={open && items.length > 0}
      >
        <Badge tone={m.tone} dot>
          {m.label}
        </Badge>
        <span className="tabular text-muted">{items.length}</span>
        {items.length > 0 && (
          <ChevronDown
            className={cx(
              "ml-auto size-4 text-faint transition-transform",
              open && "rotate-180",
            )}
          />
        )}
      </button>
      {open && items.length > 0 && (
        <div className="border-t border-line px-1 py-1">
          {items.map((i) => (
            <div
              key={i.pkg}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm"
              data-pkg={i.pkg}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{i.label}</span>
                <span className="block truncate font-mono text-[11px] text-faint">
                  {i.pkg}
                </span>
              </span>
              {(group === "done" ||
                group === "missing" ||
                group === "blocked") && (
                <span className="text-xs text-faint">{i.action}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ResultSummary({ r }: { r: ApplyResult }) {
  const dis = r.ok.filter((i) => i.action === "disable").length;
  const rem = r.ok.length - dis;
  return (
    <div className="py-2" data-testid="apply-result">
      <div className="flex items-center gap-2 text-sm font-medium">
        {r.failed.length ? (
          <TriangleAlert className="size-4 text-warn" />
        ) : (
          <CircleCheck className="size-4 text-ok" />
        )}
        {[dis && `Disabled ${dis}`, rem && `Removed ${rem}`]
          .filter(Boolean)
          .join(" · ") || "No changes made"}
        {r.failed.length > 0 && (
          <span className="text-bad"> · {r.failed.length} failed</span>
        )}
      </div>
      {r.failed.length > 0 && (
        <div className="mt-3 space-y-1">
          {r.failed.map((f) => (
            <div
              key={f.item.pkg}
              className="rounded-lg bg-panel-2 px-3 py-2 text-xs"
            >
              <span className="font-mono">{f.item.pkg}</span>
              <span className="text-bad"> · {f.error}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
