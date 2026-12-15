import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { Eraser, Plus, RotateCcw, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useActive, useSettings } from "@/app/store";
import type { DeviceClient, Pty } from "@/device/types";
import { Badge, Button, Card, cx } from "@/ui/kit";

const SNIPPETS = [
  { label: "Device props", cmd: "getprop | grep -E 'model|version.release|soc'" },
  { label: "Battery", cmd: "dumpsys battery" },
  { label: "Storage", cmd: "df -h /data" },
  { label: "Top 10", cmd: "top -b -n 1 -m 10" },
  { label: "User apps", cmd: "pm list packages -3" },
  { label: "Current activity", cmd: "dumpsys activity activities | grep -m1 ResumedActivity" },
  { label: "Network", cmd: "ip -brief addr" },
  { label: "Screen size", cmd: "wm size; wm density" },
];

function readTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string) => css.getPropertyValue(n).trim();
  const dark = document.documentElement.classList.contains("dark");
  return {
    background: "#00000000",
    foreground: v("--text"),
    cursor: v("--a"),
    cursorAccent: v("--bg"),
    selectionBackground: dark ? "#ffffff30" : "#0000002a",
    black: dark ? "#1b1d26" : "#1f2330",
    brightBlack: "#6b7084",
    red: "#ff6b81",
    green: "#3ddc97",
    yellow: "#f5c26b",
    blue: "#6ea8ff",
    magenta: "#b392f0",
    cyan: "#4fd6e0",
    white: dark ? "#d9dbe5" : "#4a4f62",
  };
}

interface Tab {
  id: number;
  title: string;
}

export default function Shell() {
  const s = useActive();
  const [tabs, setTabs] = useState<Tab[]>([{ id: 1, title: "shell 1" }]);
  const [active, setActive] = useState(1);
  const seq = useRef(1);
  if (!s) return null;
  const add = () => {
    const id = ++seq.current;
    setTabs((t) => [...t, { id, title: `shell ${id}` }]);
    setActive(id);
  };
  const close = (id: number) => {
    setTabs((t) => {
      const n = t.filter((x) => x.id !== id);
      if (active === id && n.length) setActive(n[n.length - 1].id);
      return n.length ? n : [{ id: ++seq.current, title: `shell ${seq.current}` }];
    });
  };
  return (
    <div className="mx-auto flex h-full max-w-[1400px] flex-col gap-3 px-4 pb-24 md:px-6 md:pb-6">
      <div className="flex items-center gap-1.5 overflow-x-auto">
        {tabs.map((t) => (
          <div key={t.id} className={cx("group flex h-8 items-center gap-2 rounded-xl border pr-1 pl-3 text-[13px] transition-colors", active === t.id ? "border-line-2 bg-panel text-fg shadow-[var(--shadow)]" : "border-transparent text-muted hover:text-fg")}>
            <button className="flex items-center gap-2" onClick={() => setActive(t.id)}>
              <SquareTerminal className={cx("size-3.5", active === t.id && "text-accent")} />
              {t.title}
            </button>
            <button onClick={() => close(t.id)} className="grid size-5 place-items-center rounded-md text-faint opacity-0 group-hover:opacity-100 hover:bg-panel-3 hover:text-fg" aria-label={`Close ${t.title}`}>
              <X className="size-3" />
            </button>
          </div>
        ))}
        <Button size="icon-sm" variant="ghost" onClick={add} aria-label="New shell">
          <Plus className="size-4" />
        </Button>
        <Badge className="ml-auto" tone={s.client.transport === "demo" ? "amber" : "emerald"} dot>
          {s.client.transport === "demo" ? "Simulated shell" : "PTY · shell protocol"}
        </Badge>
      </div>
      {tabs.map((t) => (
        <TermView key={`${s.client.id}-${t.id}`} client={s.client} visible={t.id === active} />
      ))}
    </div>
  );
}

function TermView({ client, visible }: { client: DeviceClient; visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const pty = useRef<Pty | null>(null);
  const [alive, setAlive] = useState(false);
  const [gen, setGen] = useState(0);
  const theme = useSettings((x) => `${x.theme}-${x.accent}`);

  useEffect(() => {
    const t = new Terminal({
      fontFamily: '"Geist Mono Variable", ui-monospace, Menlo, monospace',
      fontSize: 13.5,
      lineHeight: 1.3,
      cursorBlink: true,
      cursorStyle: "bar",
      allowTransparency: true,
      scrollback: 10000,
      theme: readTheme(),
    });
    const f = new FitAddon();
    t.loadAddon(f);
    t.open(host.current!);
    term.current = t;
    fit.current = f;
    requestAnimationFrame(() => f.fit());
    let disposed = false;
    t.writeln(`\x1b[2mConnecting to ${client.serial}…\x1b[0m`);
    void client
      .openPty()
      .then((p) => {
        if (disposed) return p.kill();
        pty.current = p;
        setAlive(true);
        p.onData((d) => t.write(d));
        p.onExit(() => {
          setAlive(false);
          t.writeln("\r\n\x1b[2m[session ended — press Restart]\x1b[0m");
        });
        t.onData((d) => p.write(d));
        t.onResize(({ cols, rows }) => p.resize(cols, rows));
        p.resize(t.cols, t.rows);
        t.focus();
      })
      .catch((e) => t.writeln(`\x1b[31mFailed to open shell: ${e}\x1b[0m`));
    const ro = new ResizeObserver(() => {
      try {
        f.fit();
      } catch {
        /* hidden */
      }
    });
    ro.observe(host.current!);
    return () => {
      disposed = true;
      ro.disconnect();
      pty.current?.kill();
      pty.current = null;
      t.dispose();
    };
  }, [client, gen]);

  useEffect(() => {
    if (term.current) term.current.options.theme = readTheme();
  }, [theme]);

  useEffect(() => {
    if (visible)
      requestAnimationFrame(() => {
        fit.current?.fit();
        term.current?.focus();
      });
  }, [visible]);

  return (
    <div className={cx("min-h-0 flex-1 flex-col gap-3", visible ? "flex" : "hidden")}>
      <Card className="relative min-h-[360px] flex-1 overflow-hidden !bg-[color-mix(in_oklab,var(--panel-solid)_88%,transparent)] p-1">
        <div className="flex items-center gap-1.5 px-3 pt-2 pb-1">
          <span className="size-2.5 rounded-full bg-[#ff5f57]" />
          <span className="size-2.5 rounded-full bg-[#febc2e]" />
          <span className="size-2.5 rounded-full bg-[#28c840]" />
          <span className="ml-3 text-xs text-faint">{alive ? "connected" : "idle"}</span>
          <div className="ml-auto flex gap-1">
            <Button size="icon-sm" variant="ghost" title="Clear" onClick={() => term.current?.clear()}>
              <Eraser className="size-3.5" />
            </Button>
            <Button size="icon-sm" variant="ghost" title="Restart session" onClick={() => setGen((g) => g + 1)}>
              <RotateCcw className="size-3.5" />
            </Button>
          </div>
        </div>
        <div ref={host} data-capture-keys className="absolute inset-x-3 top-10 bottom-2" />
      </Card>
      <div className="flex flex-wrap gap-1.5">
        {SNIPPETS.map((sn) => (
          <button
            key={sn.label}
            onClick={() => {
              pty.current?.write(sn.cmd + "\r");
              term.current?.focus();
            }}
            disabled={!alive}
            title={sn.cmd}
            className="h-8 rounded-full border border-line bg-panel px-3 text-xs text-muted backdrop-blur transition-colors hover:border-line-2 hover:text-fg disabled:opacity-40"
          >
            {sn.label}
          </button>
        ))}
      </div>
    </div>
  );
}
