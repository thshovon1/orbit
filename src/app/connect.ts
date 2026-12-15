import { toast, useApp } from "./store";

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
    if (!/No device selected|cancel/i.test(msg)) toast({ tone: "error", title: "Couldn't connect", body: msg });
  } finally {
    setConnecting(null);
  }
}

export async function connectDemo() {
  const { setConnecting, addDevice } = useApp.getState();
  setConnecting({ stage: "loading", label: "Demo device" });
  try {
    const { DemoDeviceClient } = await import("@/device/demo-device");
    await addDevice(new DemoDeviceClient());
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
