import { Download, Sparkles, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useSettings } from "@/app/store";
import { native, type UpdateInfo } from "@/native";
import { Button } from "@/ui/kit";

/**
 * Desktop app only: a small notice when GitHub has a newer Orbit release. "Download" opens the
 * installer (or the release page) in the browser; "Later" hides it until the next version.
 */
export function UpdateBanner() {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const auto = useSettings((s) => s.autoUpdateCheck);
  const snoozed = useSettings((s) => s.updateSnoozed);
  const set = useSettings((s) => s.set);

  useEffect(() => native?.update.onAvailable(setInfo), []);
  // the main process owns the timer; keep it in step with the setting
  useEffect(() => void native?.update.setAuto(auto).catch(() => {}), [auto]);

  const href = info ? (info.installerUrl ?? info.url) : "";

  return (
    <AnimatePresence>
      {info && auto && info.version !== snoozed && (
        <motion.div
          role="status"
          aria-label="Update available"
          initial={{ opacity: 0, y: 16, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, transition: { duration: 0.2 } }}
          transition={{ type: "spring", bounce: 0.2, duration: 0.45 }}
          className="panel fixed bottom-20 left-4 z-[55] w-[min(360px,calc(100vw-32px))] !bg-panel-solid p-4 md:bottom-4 md:left-[248px]"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-grad text-accent-fg">
              <Sparkles className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">Orbit {info.version} is available</div>
              <div className="text-xs text-muted">{info.installerUrl ? "Download the installer and run it to update." : "See the release page for downloads."}</div>
            </div>
            <button onClick={() => setInfo(null)} className="text-faint hover:text-fg" aria-label="Dismiss">
              <X className="size-3.5" />
            </button>
          </div>
          {info.notes && (
            <div className="mt-3 rounded-xl bg-panel-2 px-3 py-2">
              <p className="line-clamp-4 text-xs leading-relaxed break-words whitespace-pre-line text-muted">{info.notes}</p>
            </div>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => set({ updateSnoozed: info.version })}>
              Later
            </Button>
            <Button size="sm" variant="primary" icon={<Download className="size-3.5" />} data-href={href} onClick={() => void native?.openExternal(href)}>
              Download
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
