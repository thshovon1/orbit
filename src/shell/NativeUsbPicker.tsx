import { Smartphone, Usb } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SPECIAL_MODES, vendorByVid } from "@/device/vendors";
import { native, type NativeUsbDevice } from "@/native";
import { Button, cx, Dialog } from "@/ui/kit";

const hex = (n: number) => n.toString(16).padStart(4, "0");

/**
 * Desktop app only: Electron hands WebUSB's device chooser to the page, so Orbit shows
 * its own, live-updating picker instead of the browser's.
 */
export function NativeUsbPicker() {
  const [req, setReq] = useState<{ id: number; devices: NativeUsbDevice[] } | null>(null);
  const [sel, setSel] = useState<string>("");

  useEffect(() => {
    if (!native) return;
    return native.onUsbChoose((d) => {
      setReq((cur) => (d.update && cur?.id !== d.id ? cur : { id: d.id, devices: d.devices }));
      setSel((s) => (d.devices.some((x) => x.deviceId === s) ? s : (d.devices[0]?.deviceId ?? "")));
    });
  }, []);

  const answer = useCallback(
    (deviceId: string) => {
      if (!req) return;
      native?.chooseUsb(req.id, deviceId);
      setReq(null);
    },
    [req],
  );

  return (
    <Dialog open={!!req} onClose={() => answer("")}>
      <div className="p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-accent-grad text-accent-fg">
            <Usb className="size-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold">Choose a USB device</h2>
            <p className="text-xs text-muted">Plugged-in devices appear here as soon as your computer sees them.</p>
          </div>
        </div>
        <div className="mt-4 flex max-h-[320px] flex-col gap-1.5 overflow-y-auto" role="listbox" aria-label="USB devices">
          {req?.devices.length === 0 && (
            <div className="rounded-xl border border-dashed border-line-2 px-4 py-8 text-center text-sm text-muted">
              <span className="mx-auto mb-3 block size-5 rounded-full border-2 border-line-2 border-t-[var(--a)] spinner" />
              Waiting for a phone… Plug it in with a data cable and turn on USB debugging.
            </div>
          )}
          {req?.devices.map((d) => {
            const vid = hex(d.vendorId);
            const pid = hex(d.productId);
            const vendor = vendorByVid(vid);
            const mode = SPECIAL_MODES.find((m) => m.vid === vid && (!m.pid || m.pid === pid));
            const active = sel === d.deviceId;
            return (
              <button
                key={d.deviceId}
                role="option"
                aria-selected={active}
                onClick={() => setSel(d.deviceId)}
                onDoubleClick={() => answer(d.deviceId)}
                className={cx("flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors", active ? "border-[var(--a)] bg-panel-3" : "border-line hover:bg-panel-2")}
              >
                <Smartphone className={cx("size-5 shrink-0", active ? "text-accent" : "text-faint")} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{d.productName || vendor?.name || "USB device"}</span>
                  <span className="block truncate text-xs text-faint">
                    {[d.manufacturerName || vendor?.name, mode?.name, d.serialNumber && `S/N ${d.serialNumber}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="font-mono text-[11px] text-faint">
                  {vid}:{pid}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => answer("")}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!sel} onClick={() => answer(sel)}>
            Connect
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
