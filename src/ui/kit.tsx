import { clsx } from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { Loader2, Search, X } from "lucide-react";
import { forwardRef, useEffect, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { create } from "zustand";

export const cx = clsx;

/* ------------------------------------------------------------ Button */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md" | "lg" | "icon" | "icon-sm";
const variants: Record<Variant, string> = {
  primary:
    "bg-accent-grad text-accent-fg shadow-[0_8px_24px_-10px_var(--a),inset_0_1px_0_rgb(255_255_255/.25)] hover:brightness-110 active:brightness-95",
  secondary: "bg-panel-3 text-fg hover:bg-[color-mix(in_oklab,var(--text)_10%,transparent)] border border-line",
  outline: "border border-line-2 text-fg hover:bg-panel-2",
  ghost: "text-muted hover:text-fg hover:bg-panel-3",
  danger: "bg-[color-mix(in_oklab,var(--danger)_14%,transparent)] text-bad hover:bg-[color-mix(in_oklab,var(--danger)_22%,transparent)] border border-[color-mix(in_oklab,var(--danger)_25%,transparent)]",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-[10px]",
  md: "h-9 px-3.5 text-sm gap-2 rounded-xl",
  lg: "h-11 px-5 text-[15px] gap-2 rounded-2xl",
  icon: "size-9 rounded-xl",
  "icon-sm": "size-7 rounded-lg",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "secondary", size = "md", loading, icon, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        "inline-flex shrink-0 select-none items-center justify-center font-medium whitespace-nowrap transition-[background,color,filter,transform,border-color] duration-200 active:scale-[.97] disabled:opacity-45 disabled:active:scale-100",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 spinner" /> : icon}
      {children}
    </button>
  );
});

/* ------------------------------------------------------------ Card */
export function Card({ className, children, glow, ...rest }: React.HTMLAttributes<HTMLDivElement> & { glow?: boolean }) {
  return (
    <div className={cx("panel", glow && "panel-hover ring-glow", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ icon, title, subtitle, actions, className }: { icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-center gap-3 px-5 pt-4 pb-3", className)}>
      {icon && <div className="grid size-8 place-items-center rounded-[10px] bg-panel-3 text-accent [&_svg]:size-4">{icon}</div>}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-semibold tracking-tight">{title}</div>
        {subtitle && <div className="truncate text-xs text-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex items-center gap-1.5">{actions}</div>}
    </div>
  );
}

/* ------------------------------------------------------------ Badge */
const tones = {
  neutral: "bg-panel-3 text-muted border-line",
  accent: "bg-[color-mix(in_oklab,var(--a)_14%,transparent)] text-accent border-[color-mix(in_oklab,var(--a)_28%,transparent)]",
  emerald: "bg-[color-mix(in_oklab,var(--success)_13%,transparent)] text-ok border-[color-mix(in_oklab,var(--success)_25%,transparent)]",
  amber: "bg-[color-mix(in_oklab,var(--warn)_13%,transparent)] text-warn border-[color-mix(in_oklab,var(--warn)_25%,transparent)]",
  orange: "bg-[color-mix(in_oklab,#fb923c_14%,transparent)] text-[#ea7a2a] dark:text-[#fdba74] border-[color-mix(in_oklab,#fb923c_28%,transparent)]",
  rose: "bg-[color-mix(in_oklab,var(--danger)_13%,transparent)] text-bad border-[color-mix(in_oklab,var(--danger)_25%,transparent)]",
  slate: "bg-panel-3 text-faint border-line",
  info: "bg-[color-mix(in_oklab,var(--info)_13%,transparent)] text-info border-[color-mix(in_oklab,var(--info)_25%,transparent)]",
} as const;
export type Tone = keyof typeof tones;
export function Badge({ tone = "neutral", children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cx("inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-[11px] font-medium whitespace-nowrap", tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/* ------------------------------------------------------------ Inputs */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { icon?: ReactNode }>(function Input({ className, icon, ...rest }, ref) {
  return (
    <div className={cx("group relative flex items-center", className)}>
      {icon && <span className="pointer-events-none absolute left-3 text-faint [&_svg]:size-4">{icon}</span>}
      <input
        ref={ref}
        className={cx(
          "h-9 w-full rounded-xl border border-line bg-panel-2 px-3 text-sm text-fg outline-none transition-[border,box-shadow] placeholder:text-faint focus:border-[color-mix(in_oklab,var(--a)_60%,transparent)] focus:shadow-[0_0_0_4px_color-mix(in_oklab,var(--a)_15%,transparent)]",
          icon && "pl-9",
        )}
        {...rest}
      />
    </div>
  );
});

export function SearchInput({ value, onChange, placeholder = "Search…", className, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; autoFocus?: boolean }) {
  return (
    <div className={cx("relative", className)}>
      <Input icon={<Search />} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} />
      {value && (
        <button onClick={() => onChange("")} className="absolute top-1/2 right-2 grid size-5 -translate-y-1/2 place-items-center rounded-md text-faint hover:bg-panel-3 hover:text-fg" aria-label="Clear">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = "md", className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[]; size?: "sm" | "md"; className?: string }) {
  const id = useId();
  return (
    <div className={cx("relative inline-flex rounded-xl border border-line bg-panel-2 p-0.5", className)} role="tablist">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cx("relative z-0 flex items-center gap-1.5 rounded-[10px] font-medium transition-colors", size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-[13px]", active ? "text-fg" : "text-muted hover:text-fg")}
          >
            {active && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 -z-10 rounded-[10px] border border-line-2 bg-panel-solid shadow-sm" transition={{ type: "spring", bounce: 0.18, duration: 0.45 }} />}
            {o.label}
            {o.count !== undefined && <span className="tabular text-[11px] text-faint">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx("relative h-6 w-10 shrink-0 rounded-full border transition-colors duration-300 disabled:opacity-40", checked ? "border-transparent bg-accent-grad" : "border-line-2 bg-panel-3")}
    >
      <motion.span layout transition={{ type: "spring", stiffness: 700, damping: 35 }} className={cx("absolute top-[2px] size-[18px] rounded-full bg-white shadow-md", checked ? "right-[2px]" : "left-[2px]")} />
    </button>
  );
}

/* ------------------------------------------------------------ Feedback */
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("spinner size-4 text-muted", className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton", className)} />;
}

export function ProgressBar({ value, className, tone = "accent" }: { value: number; className?: string; tone?: "accent" | "ok" | "warn" | "bad" }) {
  const bg = tone === "accent" ? "bg-accent-grad" : tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : "bg-bad";
  return (
    <div className={cx("h-1.5 overflow-hidden rounded-full bg-panel-3", className)}>
      <motion.div className={cx("h-full rounded-full", bg)} initial={false} animate={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} transition={{ type: "spring", stiffness: 120, damping: 22 }} />
    </div>
  );
}

export function Empty({ icon, title, body, action, className }: { icon: ReactNode; title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex flex-col items-center justify-center gap-3 px-6 py-14 text-center", className)}>
      <div className="relative grid size-14 place-items-center rounded-2xl border border-line bg-panel-2 text-accent [&_svg]:size-6">
        <div className="absolute inset-0 -z-10 rounded-2xl bg-accent opacity-20 blur-xl" />
        {icon}
      </div>
      <div className="text-[15px] font-semibold">{title}</div>
      {body && <div className="max-w-sm text-sm text-muted">{body}</div>}
      {action}
    </div>
  );
}

/* ------------------------------------------------------------ Dialog */
export function Dialog({ open, onClose, children, className, wide }: { open: boolean; onClose: () => void; children: ReactNode; className?: string; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 grid place-items-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal
            className={cx("panel relative w-full !bg-panel-solid", wide ? "max-w-3xl" : "max-w-md", className)}
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: "spring", bounce: 0.2, duration: 0.4 }}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Drawer({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            className="panel fixed top-3 right-3 bottom-3 z-50 flex w-[min(460px,calc(100vw-24px))] flex-col !bg-panel-solid"
            initial={{ x: "105%" }}
            animate={{ x: 0 }}
            exit={{ x: "105%" }}
            transition={{ type: "spring", bounce: 0.12, duration: 0.5 }}
          >
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <div className="min-w-0 flex-1">{title}</div>
              <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label="Close">
                <X className="size-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------ imperative confirm */
interface ConfirmReq {
  title: string;
  body?: ReactNode;
  confirm?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}
const useConfirmStore = create<{ req: ConfirmReq | null }>(() => ({ req: null }));
export function confirmDialog(opts: Omit<ConfirmReq, "resolve">): Promise<boolean> {
  return new Promise((resolve) => useConfirmStore.setState({ req: { ...opts, resolve } }));
}
export function ConfirmHost() {
  const req = useConfirmStore((s) => s.req);
  const close = (ok: boolean) => {
    req?.resolve(ok);
    useConfirmStore.setState({ req: null });
  };
  return (
    <Dialog open={!!req} onClose={() => close(false)}>
      {req && (
        <div className="p-6">
          <div className="text-lg font-semibold tracking-tight">{req.title}</div>
          {req.body && <div className="mt-2 text-sm leading-relaxed text-muted">{req.body}</div>}
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button variant={req.danger ? "danger" : "primary"} onClick={() => close(true)} autoFocus>
              {req.confirm ?? "Continue"}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/* ------------------------------------------------------------ helpers */
export function formatBytes(n: number, digits = 1) {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : digits)} ${u[i]}`;
}
export function formatDuration(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
export function timeAgo(ms: number) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ms).toLocaleDateString();
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function hashHue(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}
