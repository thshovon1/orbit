import { Activity, Boxes, FolderOpen, LayoutDashboard, ScreenShare, ScrollText, Settings2, SquareTerminal, Wrench, type LucideIcon } from "lucide-react";
import type { Route } from "@/app/store";

export interface NavItem {
  route: Route;
  label: string;
  icon: LucideIcon;
  key: string; // shortcut digit
  desc: string;
  needsDevice: boolean;
}

export const NAV: NavItem[] = [
  { route: "overview", label: "Overview", icon: LayoutDashboard, key: "1", desc: "Device identity, health and live vitals", needsDevice: true },
  { route: "mirror", label: "Mirror", icon: ScreenShare, key: "2", desc: "Low-latency screen mirroring with full control", needsDevice: true },
  { route: "apps", label: "Apps", icon: Boxes, key: "3", desc: "App manager, debloater and APK installer", needsDevice: true },
  { route: "files", label: "Files", icon: FolderOpen, key: "4", desc: "Browse, upload, download and preview files", needsDevice: true },
  { route: "shell", label: "Shell", icon: SquareTerminal, key: "5", desc: "Interactive terminal on the device", needsDevice: true },
  { route: "logcat", label: "Logcat", icon: ScrollText, key: "6", desc: "Live, filterable system log", needsDevice: true },
  { route: "performance", label: "Performance", icon: Activity, key: "7", desc: "CPU, memory, thermals and processes", needsDevice: true },
  { route: "toolbox", label: "Toolbox", icon: Wrench, key: "8", desc: "Reboot modes, display, developer tweaks", needsDevice: true },
  { route: "settings", label: "Settings", icon: Settings2, key: "9", desc: "Theme, accent, performance and privacy", needsDevice: false },
];

export const navOf = (r: Route) => NAV.find((n) => n.route === r)!;
