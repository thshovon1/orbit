import { Activity, ArchiveRestore, Boxes, Camera, Database, FolderOpen, LayoutDashboard, LayoutGrid, Plug, ScreenShare, ScrollText, Settings2, SlidersHorizontal, SquareTerminal, Wrench, Zap, type LucideIcon } from "lucide-react";
import type { Route } from "@/app/store";

export interface NavItem {
  route: Route;
  label: string;
  icon: LucideIcon;
  key: string; // keyboard shortcut
  desc: string;
  needsDevice: boolean;
  group: "Device" | "Manage" | "Develop" | "Flash & setup" | "";
}

export const NAV: NavItem[] = [
  { route: "overview", label: "Overview", icon: LayoutDashboard, key: "1", desc: "Device identity, health and live vitals", needsDevice: true, group: "Device" },
  { route: "fleet", label: "Fleet", icon: LayoutGrid, key: "g", desc: "All connected phones side by side", needsDevice: true, group: "Device" },
  { route: "mirror", label: "Mirror", icon: ScreenShare, key: "2", desc: "Low-latency screen mirroring with audio and full control", needsDevice: true, group: "Device" },
  { route: "camera", label: "Webcam", icon: Camera, key: "3", desc: "Use the phone's cameras as a studio webcam", needsDevice: true, group: "Device" },
  { route: "performance", label: "Performance", icon: Activity, key: "4", desc: "CPU, memory, thermals and processes", needsDevice: true, group: "Device" },
  { route: "apps", label: "Apps", icon: Boxes, key: "5", desc: "App manager, debloater, permissions and APK installer", needsDevice: true, group: "Manage" },
  { route: "files", label: "Files", icon: FolderOpen, key: "6", desc: "Browse, upload, download and preview files", needsDevice: true, group: "Manage" },
  { route: "system", label: "System", icon: SlidersHorizontal, key: "7", desc: "Properties, settings database and hardware features", needsDevice: true, group: "Manage" },
  { route: "backup", label: "Backup", icon: ArchiveRestore, key: "b", desc: "Back up and restore apps, settings and files", needsDevice: true, group: "Manage" },
  { route: "shell", label: "Shell", icon: SquareTerminal, key: "8", desc: "Interactive terminal on the device", needsDevice: true, group: "Develop" },
  { route: "logcat", label: "Logcat", icon: ScrollText, key: "9", desc: "Live, filterable system log", needsDevice: true, group: "Develop" },
  { route: "toolbox", label: "Toolbox", icon: Wrench, key: "0", desc: "Reboot modes, display, developer tweaks, wireless ADB", needsDevice: true, group: "Develop" },
  { route: "fastboot", label: "Fastboot", icon: Zap, key: "f", desc: "Flash images and factory zips, manage slots and the bootloader", needsDevice: false, group: "Flash & setup" },
  { route: "drivers", label: "Drivers & setup", icon: Plug, key: "d", desc: "USB diagnostics, drivers, udev rules and connection help", needsDevice: false, group: "Flash & setup" },
  { route: "catalog", label: "Device catalog", icon: Database, key: "c", desc: "42,000+ Android devices: models, codenames, unlock policy", needsDevice: false, group: "Flash & setup" },
  { route: "settings", label: "Settings", icon: Settings2, key: ",", desc: "Theme, accent, performance and privacy", needsDevice: false, group: "" },
];

export const navOf = (r: Route) => NAV.find((n) => n.route === r)!;
