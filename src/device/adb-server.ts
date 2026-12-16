import { AdbServerClient } from "@yume-chan/adb";
import { AdbDeviceClient } from "./adb-device";
import { buildBridgeUrl, openWsBytes } from "./ws-transport";

/**
 * The desktop app can also drive Google's adb server (adb.exe on Windows). It sees phones
 * through any vendor driver (Samsung, Xiaomi …), and it does Android 11+ pairing codes.
 * The page reaches the server's TCP port through the app's own local bridge.
 */
const SERVER_PORT = 5037;

function connector(bridge: string): AdbServerClient.ServerConnector {
  return {
    async connect() {
      const b = await openWsBytes(buildBridgeUrl(bridge, "127.0.0.1", SERVER_PORT), 5000).catch((e: Error) => {
        throw new Error(/closed|reach|refus|ECONNREFUSED/i.test(e.message) ? "The adb server isn't running. Start it from Drivers & setup → ADB engine." : e.message);
      });
      return { readable: b.readable, writable: b.writable, closed: b.closed, close: b.close } as AdbServerClient.ServerConnection;
    },
    // Reverse tunnels would need a listening socket in the page; Orbit uses forward tunnels instead.
    addReverseTunnel() {
      throw new Error("Reverse tunnels aren't available through the adb server in Orbit.");
    },
    removeReverseTunnel() {},
    clearReverseTunnels() {},
  };
}

let cached: { bridge: string; client: AdbServerClient } | null = null;
export function serverClient(bridge: string) {
  if (cached?.bridge !== bridge) cached = { bridge, client: new AdbServerClient(connector(bridge)) };
  return cached.client;
}

export interface ServerDevice {
  serial: string;
  state: AdbServerClient.ConnectionState;
  model?: string;
  product?: string;
  device?: string;
  wireless: boolean;
}

export async function listServerDevices(bridge: string): Promise<ServerDevice[]> {
  const list = await serverClient(bridge).getDevices(["device", "unauthorized", "offline"]);
  return list.map((d) => ({
    serial: d.serial,
    state: d.state,
    model: d.model?.replace(/_/g, " "),
    product: d.product,
    device: d.device,
    wireless: /:\d+$/.test(d.serial) || d.serial.includes("._adb-tls-connect."),
  }));
}

export async function connectServerDevice(bridge: string, serial: string): Promise<AdbDeviceClient> {
  const client = serverClient(bridge);
  const adb = await client.createAdb({ serial });
  const label = (await client.getDevices()).find((d) => d.serial === serial)?.model?.replace(/_/g, " ") ?? serial;
  return new AdbDeviceClient(adb, label, "adb");
}

/** Android 11+ "Wireless debugging → Pair device with pairing code". */
export async function pairDevice(bridge: string, address: string, code: string) {
  await serverClient(bridge).wireless.pair(address, code);
}

export async function connectAddress(bridge: string, address: string) {
  try {
    await serverClient(bridge).wireless.connect(address);
  } catch (e) {
    if (!(e instanceof AdbServerClient.AlreadyConnectedError)) throw e;
  }
}

export async function serverVersion(bridge: string) {
  return serverClient(bridge).getVersion();
}
