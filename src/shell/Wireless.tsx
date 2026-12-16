import { Download, History, KeyRound, Wifi } from "lucide-react";
import { useState } from "react";
import { connectWireless, pairWireless } from "@/app/connect";
import { useApp, useSettings } from "@/app/store";
import { isDesktop } from "@/native";
import { Button, cx, Input, Segmented } from "@/ui/kit";

export const BRIDGE_CMD = "node orbit-bridge.mjs";

/** Connect to a phone over Wi-Fi via Orbit Bridge. Shared by Toolbox and the welcome screen. */
export function WirelessConnect(props: { defaultHost?: string; compact?: boolean; onConnected?: () => void }) {
  return isDesktop ? <DesktopWireless {...props} /> : <BrowserWireless {...props} />;
}

/** Desktop app: the bridge is built in, and Google's adb server handles pairing codes. */
function DesktopWireless({ defaultHost, compact, onConnected }: { defaultHost?: string; compact?: boolean; onConnected?: () => void }) {
  const { recentHosts } = useSettings();
  const [mode, setMode] = useState<"pair" | "ip">("pair");
  const [pairAddr, setPairAddr] = useState("");
  const [code, setCode] = useState("");
  const [connAddr, setConnAddr] = useState(defaultHost ?? "");
  const [host, setHost] = useState(defaultHost ?? recentHosts[0] ?? "");
  const connecting = useApp((s) => s.connecting);

  const connectIp = async (h = host) => {
    const [addr, port] = h.trim().split(":");
    if (!addr) return;
    if (await connectWireless(null, addr, Number(port) || 5555)) onConnected?.();
  };
  const pair = async () => {
    if (await pairWireless(pairAddr.trim(), code.trim(), connAddr.trim() || undefined)) onConnected?.();
  };
  const txt = cx("space-y-2 text-[13px] text-muted", compact && "text-xs");

  return (
    <div className="space-y-3">
      <Segmented
        size="sm"
        value={mode}
        onChange={setMode}
        options={[
          { value: "pair", label: "Pairing code · Android 11+" },
          { value: "ip", label: "IP address · adb tcpip" },
        ]}
      />
      {mode === "pair" ? (
        <>
          <ol className={txt}>
            <li className="flex gap-2">
              <Num n={1} />
              <span>
                On the phone: Developer options → <b className="text-fg">Wireless debugging</b> → on → <b className="text-fg">Pair device with pairing code</b>.
              </span>
            </li>
            <li className="flex gap-2">
              <Num n={2} />
              <span>Type the IP address &amp; port and the 6-digit code it shows. Add the address from the main Wireless debugging screen to connect straight away.</span>
            </li>
          </ol>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void pair();
            }}
          >
            <div className="flex gap-2">
              <Input value={pairAddr} onChange={(e) => setPairAddr(e.target.value)} placeholder="Pairing address  192.168.1.42:37199" aria-label="Pairing address" className="flex-1 font-mono" />
              <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Code" inputMode="numeric" aria-label="Pairing code" className="w-28 text-center font-mono tracking-[.3em]" />
            </div>
            <div className="flex gap-2">
              <Input value={connAddr} onChange={(e) => setConnAddr(e.target.value)} placeholder="Connect address  192.168.1.42:41235" aria-label="Connect address" className="flex-1 font-mono" />
              <Button type="submit" variant="primary" icon={<KeyRound className="size-4" />} loading={!!connecting} disabled={!/:\d+$/.test(pairAddr.trim()) || code.length !== 6}>
                Pair
              </Button>
            </div>
          </form>
          <p className="text-xs text-faint">Pairing uses Google's adb server (Drivers &amp; setup → ADB engine). Orbit starts it for you if adb is installed.</p>
        </>
      ) : (
        <>
          <ol className={txt}>
            <li className="flex gap-2">
              <Num n={1} />
              <span>
                While connected by USB, turn on wireless ADB in Toolbox (or <code className="kbd">adb tcpip 5555</code>).
              </span>
            </li>
            <li className="flex gap-2">
              <Num n={2} />
              <span>Unplug, and enter the phone's Wi-Fi IP address. Orbit's built-in relay does the rest: nothing else to run.</span>
            </li>
          </ol>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void connectIp();
            }}
          >
            <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.42:5555" aria-label="Device address" className="flex-1 font-mono" />
            <Button type="submit" variant="primary" icon={<Wifi className="size-4" />} loading={!!connecting} disabled={!host.trim()}>
              Connect
            </Button>
          </form>
          {recentHosts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-faint">
              <History className="size-3.5" /> Recent:
              {recentHosts.map((h) => (
                <button key={h} onClick={() => (setHost(h), void connectIp(h))} className="rounded-full border border-line px-2 py-0.5 font-mono hover:border-line-2 hover:text-fg">
                  {h}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function BrowserWireless({ defaultHost, compact, onConnected }: { defaultHost?: string; compact?: boolean; onConnected?: () => void }) {
  const { bridgeUrl, recentHosts } = useSettings();
  const [bridge, setBridge] = useState(bridgeUrl);
  const [host, setHost] = useState(defaultHost ?? recentHosts[0] ?? "");
  const connecting = useApp((s) => s.connecting);
  const submit = async (h = host) => {
    const [addr, port] = h.trim().split(":");
    if (!bridge.trim() || !addr) return;
    if (await connectWireless(bridge.trim(), addr, Number(port) || 5555)) onConnected?.();
  };
  return (
    <div className="space-y-3">
      <ol className={cx("space-y-2 text-[13px] text-muted", compact && "text-xs")}>
        <li className="flex gap-2">
          <Num n={1} />
          <span>
            On a computer on the same network, run{" "}
            <a className="text-accent hover:underline" href={`${import.meta.env.BASE_URL}bridge/orbit-bridge.mjs`} download="orbit-bridge.mjs">
              orbit-bridge.mjs <Download className="inline size-3" />
            </a>{" "}
            with Node 18+: <code className="kbd">{BRIDGE_CMD}</code>. It's a tiny, dependency-free relay (browsers can't open TCP sockets themselves).
          </span>
        </li>
        <li className="flex gap-2">
          <Num n={2} />
          <span>Paste the Bridge URL it prints (it includes a one-time token).</span>
        </li>
        <li className="flex gap-2">
          <Num n={3} />
          <span>Enter the phone's address. Turn wireless ADB on first via Toolbox while connected by USB, or with <code className="kbd">adb tcpip 5555</code>.</span>
        </li>
      </ol>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Input value={bridge} onChange={(e) => setBridge(e.target.value)} placeholder="ws://127.0.0.1:15037/?token=…" aria-label="Bridge URL" className="font-mono" />
        <div className="flex gap-2">
          <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.42:5555" aria-label="Device address" className="flex-1 font-mono" />
          <Button type="submit" variant="primary" icon={<Wifi className="size-4" />} loading={!!connecting} disabled={!bridge.trim() || !host.trim()}>
            Connect
          </Button>
        </div>
      </form>
      {recentHosts.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-faint">
          <History className="size-3.5" /> Recent:
          {recentHosts.map((h) => (
            <button key={h} onClick={() => (setHost(h), void submit(h))} className="rounded-full border border-line px-2 py-0.5 font-mono hover:border-line-2 hover:text-fg">
              {h}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Num({ n }: { n: number }) {
  return <span className="mt-px grid size-[18px] shrink-0 place-items-center rounded-full bg-panel-3 text-[10px] font-semibold text-fg">{n}</span>;
}
