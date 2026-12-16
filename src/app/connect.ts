import { native, nativeBridgeUrl, nativeError } from "@/native";
import { toast, useApp, useFastboot, useSettings } from "./store";

/** Pair a new USB device. Must be called from a user gesture (WebUSB requirement). */
export async function connectUsbDevice(existing?: import("@yume-chan/adb-daemon-webusb").AdbDaemonWebUsbDevice) {
  const { setConnecting, addDevice } = useApp.getState();
  try {
    // Load the ADB stack only when it is actually needed: keeps first paint fast.
    const mod = await import("@/device/adb-device");
    if (!mod.webUsbSupported()) {
      toast({ tone: "error", title: "WebUSB unavailable", body: "Open Orbit in Chrome, Edge, Opera, Brave or Arc (desktop or Android) over HTTPS or localhost." });
      return;
    }
    setConnecting({ stage: "picking" });
    const device = existing ?? (await mod.pickUsbDevice());
    if (!device) {
      setConnecting(null);
      return;
    }
    setConnecting({ stage: "authorizing", label: device.name });
    const client = await mod.connectUsb(device);
    setConnecting({ stage: "loading", label: device.name });
    await addDevice(client);
    toast({ tone: "success", title: `Connected to ${useApp.getState().sessions[client.id]?.info?.marketName ?? device.name}` });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/No device selected|cancel/i.test(msg)) return;
    if (native && /in use by another program|claim|busy/i.test(msg)) {
      // On the desktop the likeliest owner is Google's adb server: offer to go through it.
      toast({
        tone: "warn",
        title: "The phone is in use by the adb server",
        body: "Connect through the adb server instead, or stop it so Orbit can use USB directly.",
        action: { label: "Connect via adb server", run: () => void connectAdbServer() },
      });
      return;
    }
    toast({ tone: "error", title: "Couldn't connect", body: msg });
  } finally {
    setConnecting(null);
  }
}

/* ---------------------------------------------------- desktop: adb server */

/** Make sure Google's adb server is up (desktop app only). Returns the bridge URL. */
export async function ensureAdbServer(): Promise<string> {
  if (!native) throw new Error("The adb server engine is part of the Orbit desktop app.");
  const bridge = await nativeBridgeUrl();
  if (!bridge) throw new Error("Orbit's local bridge didn't start. Restart Orbit.");
  const st = await native.adb.status();
  if (!st.running) {
    if (!st.path) {
      useApp.getState().navigate("drivers");
      throw new Error("adb isn't installed yet. Download Google platform-tools in Drivers & setup → ADB engine.");
    }
    await native.adb.start().catch((e) => {
      throw new Error(nativeError(e));
    });
  }
  return bridge;
}

/** Connect a phone the adb server can see. With no serial: the only one, or ask. */
export async function connectAdbServer(serial?: string) {
  const { setConnecting, addDevice, sessions } = useApp.getState();
  setConnecting({ stage: "loading", label: "adb server" });
  try {
    const bridge = await ensureAdbServer();
    const srv = await import("@/device/adb-server");
    if (!serial) {
      const list = (await srv.listServerDevices(bridge)).filter((d) => !Object.values(sessions).some((s) => s.client.serial === d.serial && s.client.transport === "adb"));
      const ready = list.filter((d) => d.state === "device");
      if (list.some((d) => d.state === "unauthorized") && !ready.length) throw new Error("Unlock the phone and tap Allow on the “Allow USB debugging?” prompt, then try again.");
      if (!ready.length) throw new Error("The adb server doesn't see any phone. Check the cable and that USB debugging is on.");
      if (ready.length > 1) {
        useApp.getState().navigate("drivers");
        toast({ tone: "info", title: `${ready.length} phones found`, body: "Pick one in Drivers & setup → ADB engine." });
        return false;
      }
      serial = ready[0].serial;
    }
    setConnecting({ stage: "authorizing", label: serial });
    const client = await srv.connectServerDevice(bridge, serial);
    setConnecting({ stage: "loading", label: serial });
    await addDevice(client);
    toast({ tone: "success", title: `Connected to ${useApp.getState().sessions[client.id]?.info?.marketName ?? serial}`, body: "Through the adb server" });
    return true;
  } catch (e) {
    toast({ tone: "error", title: "Couldn't connect through adb", body: nativeError(e) });
    return false;
  } finally {
    setConnecting(null);
  }
}

/** Android 11+ wireless debugging: pair with the 6-digit code, then connect. */
export async function pairWireless(pairAddress: string, code: string, connectAddress?: string) {
  const { setConnecting } = useApp.getState();
  setConnecting({ stage: "authorizing", label: pairAddress });
  try {
    const bridge = await ensureAdbServer();
    const srv = await import("@/device/adb-server");
    await srv.pairDevice(bridge, pairAddress, code);
    toast({ tone: "success", title: "Paired", body: connectAddress ? "Connecting…" : "Now enter the IP address & port shown on the Wireless debugging screen." });
    if (!connectAddress) return true;
    await srv.connectAddress(bridge, connectAddress);
    // the server may list the device under its mDNS name rather than ip:port
    let serial = connectAddress;
    for (let i = 0; i < 10; i++) {
      const list = await srv.listServerDevices(bridge);
      const hit = list.find((d) => d.serial === connectAddress && d.state === "device") ?? list.find((d) => d.wireless && d.state === "device");
      if (hit) {
        serial = hit.serial;
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    setConnecting(null);
    const st = useSettings.getState();
    st.set({ recentHosts: [connectAddress, ...st.recentHosts.filter((h) => h !== connectAddress)].slice(0, 5) });
    return await connectAdbServer(serial);
  } catch (e) {
    const msg = nativeError(e);
    toast({
      tone: "error",
      title: "Pairing failed",
      body: /pairing|refused|unable|failed/i.test(msg) ? `${msg} Check the pairing address and code: both change each time the pairing dialog opens, and the phone must be on the same Wi-Fi.` : msg,
    });
    return false;
  } finally {
    setConnecting(null);
  }
}

/** How many simulated phones can be connected at once (one per demo profile). */
export const DEMO_LIMIT = 3;

export const demoCount = (sessions: ReturnType<typeof useApp.getState>["sessions"]) => Object.values(sessions).filter((s) => s.client.transport === "demo").length;

/** Add the next simulated phone that isn't connected yet. */
export async function connectDemo() {
  const { setConnecting, addDevice } = useApp.getState();
  setConnecting({ stage: "loading", label: "Demo device" });
  try {
    const { DemoDeviceClient, DEMO_PROFILES } = await import("@/device/demo-device");
    const sessions = useApp.getState().sessions;
    const profile = DEMO_PROFILES.slice(0, DEMO_LIMIT).find((p) => !sessions[`demo:${p.key}`]);
    if (!profile) {
      toast({ tone: "info", title: `All ${DEMO_LIMIT} demo devices are connected` });
      return;
    }
    await addDevice(new DemoDeviceClient(profile));
  } finally {
    setConnecting(null);
  }
}

export async function listKnownDevices() {
  try {
    const mod = await import("@/device/adb-device");
    return mod.webUsbSupported() ? await mod.knownUsbDevices() : [];
  } catch {
    return [];
  }
}

/** Wireless ADB through Orbit Bridge (the desktop app has one built in: pass null). */
export async function connectWireless(bridgeUrl: string | null, host: string, port = 5555) {
  const { setConnecting, addDevice } = useApp.getState();
  const bridge = bridgeUrl ?? (await nativeBridgeUrl());
  if (!bridge) {
    toast({ tone: "error", title: "No bridge", body: "Start Orbit Bridge and paste its URL." });
    return false;
  }
  setConnecting({ stage: "authorizing", label: `${host}:${port}` });
  try {
    const mod = await import("@/device/adb-device");
    const client = await mod.connectTcp(bridge, host, port);
    setConnecting({ stage: "loading", label: `${host}:${port}` });
    await addDevice(client);
    const st = useSettings.getState();
    st.set({ bridgeUrl: bridgeUrl ?? st.bridgeUrl, recentHosts: [`${host}:${port}`, ...st.recentHosts.filter((h) => h !== `${host}:${port}`)].slice(0, 5) });
    toast({ tone: "success", title: `Connected to ${useApp.getState().sessions[client.id]?.info?.marketName ?? host} over Wi-Fi` });
    return true;
  } catch (e) {
    toast({ tone: "error", title: "Wireless connection failed", body: e instanceof Error ? e.message : String(e) });
    return false;
  } finally {
    setConnecting(null);
  }
}

/** Fastboot devices are separate from ADB sessions: one at a time. */
export async function connectFastboot(demo = false) {
  const { connectFastbootDemo, connectFastbootUsb, fastbootSupported } = await import("@/device/fastboot");
  const store = useFastboot.getState();
  await store.client?.close().catch(() => {});
  try {
    if (!demo && !fastbootSupported()) throw new Error("WebUSB is not available in this browser.");
    const client = demo ? connectFastbootDemo() : await connectFastbootUsb();
    useFastboot.getState().set(client);
    client.disconnected.then(() => {
      if (useFastboot.getState().client === client) {
        useFastboot.getState().set(null);
        toast({ tone: "warn", title: "Fastboot device disconnected" });
      }
    });
    toast({ tone: "success", title: `Fastboot: ${client.name}` });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!/No device selected|cancel/i.test(msg)) toast({ tone: "error", title: "Couldn't open fastboot device", body: msg });
  }
}
