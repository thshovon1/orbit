import { motion } from "motion/react";
import { lazy, Suspense, useEffect } from "react";
import { applyTheme, useApp, useSettings, type Route } from "@/app/store";
import { BottomNav, Sidebar, Toaster, Topbar } from "@/shell/Chrome";
import { CommandPalette } from "@/shell/Palette";
import { NativeUsbPicker } from "@/shell/NativeUsbPicker";
import { isDesktop } from "@/native";
import { NAV } from "@/shell/nav";
import { UpdateBanner } from "@/shell/UpdateBanner";
import { Welcome } from "@/shell/Welcome";
import { ConfirmHost, Skeleton } from "@/ui/kit";

const pages: Record<Route, React.LazyExoticComponent<React.ComponentType>> = {
  overview: lazy(() => import("@/pages/Overview")),
  fleet: lazy(() => import("@/pages/Fleet")),
  mirror: lazy(() => import("@/pages/Mirror")),
  camera: lazy(() => import("@/pages/Camera")),
  system: lazy(() => import("@/pages/System")),
  fastboot: lazy(() => import("@/pages/Fastboot")),
  drivers: lazy(() => import("@/pages/Drivers")),
  catalog: lazy(() => import("@/pages/Catalog")),
  apps: lazy(() => import("@/pages/Apps")),
  files: lazy(() => import("@/pages/Files")),
  shell: lazy(() => import("@/pages/Shell")),
  logcat: lazy(() => import("@/pages/Logcat")),
  performance: lazy(() => import("@/pages/Performance")),
  toolbox: lazy(() => import("@/pages/Toolbox")),
  settings: lazy(() => import("@/pages/Settings")),
  backup: lazy(() => import("@/pages/Backup")),
};

// Warm the most-used chunks while the user is reading the first screen.
const prefetch = () => ["Overview", "Mirror", "Apps"].forEach((p) => void import(`./pages/${p}.tsx`));

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(el.tagName) || !!el.closest("[data-capture-keys]"));
}

export default function App() {
  const route = useApp((s) => s.route);
  const hasDevice = useApp((s) => !!s.activeId);
  const navigate = useApp((s) => s.navigate);
  const setPalette = useApp((s) => s.setPalette);
  const { theme, accent, reduceMotion } = useSettings();

  useEffect(() => {
    applyTheme(theme, accent);
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const h = () => applyTheme(theme, accent);
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, [theme, accent]);
  useEffect(() => void document.documentElement.classList.toggle("reduce-motion", reduceMotion), [reduceMotion]);
  useEffect(() => {
    const id = requestIdleCallback?.(prefetch) ?? setTimeout(prefetch, 1500);
    return () => cancelIdleCallback?.(id as number);
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(!useApp.getState().paletteOpen);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || useApp.getState().paletteOpen) return;
      const n = NAV.find((x) => x.key === e.key.toLowerCase());
      if (n && (!n.needsDevice || useApp.getState().activeId)) navigate(n.route);
    };
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, [navigate, setPalette]);

  const nav = NAV.find((n) => n.route === route)!;
  const Page = pages[route];
  const showWelcome = nav.needsDevice && !hasDevice;

  return (
    <div className="relative flex h-full">
      <div className="aurora" />
      <div className="grid-fade" />
      <div className="grain" />
      <Sidebar />
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="min-h-0 flex-1 overflow-y-auto" id="main">
          {showWelcome ? (
            <Welcome />
          ) : (
            <motion.div key={route} initial={{ opacity: 0, y: 8, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className="h-full">
              <Suspense fallback={<PageSkeleton />}>
                <Page />
              </Suspense>
            </motion.div>
          )}
        </main>
      </div>
      <BottomNav />
      <CommandPalette />
      <ConfirmHost />
      {isDesktop && <NativeUsbPicker />}
      {isDesktop && <UpdateBanner />}
      <Toaster />
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="grid gap-4 p-6 md:grid-cols-3">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-40 !rounded-[20px]" />
      ))}
    </div>
  );
}
