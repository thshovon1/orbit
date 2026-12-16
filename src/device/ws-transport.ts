import { AdbPacket, AdbPacketSerializeStream, type AdbPacketData, type AdbPacketInit } from "@yume-chan/adb";
import { MaybeConsumable, ReadableStream, StructDeserializeStream, pipeFrom, type Consumable, type ReadableWritablePair } from "@yume-chan/stream-extra";

/**
 * Browsers cannot open raw TCP sockets, so wireless ADB goes through Orbit Bridge: a
 * tiny local WebSocket→TCP relay (bridge/orbit-bridge.mjs). Each WebSocket carries one
 * ADB daemon TCP connection byte-for-byte; framing happens here, exactly like USB.
 */
export interface WsConnection {
  connection: ReadableWritablePair<AdbPacketData, Consumable<AdbPacketInit>>;
  closed: Promise<void>;
  close(): void;
}

export function buildBridgeUrl(bridge: string, host: string, port: number) {
  const u = new URL(bridge.includes("://") ? bridge : `ws://${bridge}`);
  u.searchParams.set("target", `${host}:${port}`);
  return u.toString();
}

export function openWsConnection(url: string, timeoutMs = 8000): Promise<WsConnection> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    let settled = false;
    let resolveClosed!: () => void;
    const closed = new Promise<void>((r) => (resolveClosed = r));
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      ws.close();
      reject(new Error("Timed out reaching Orbit Bridge. Is it running, and is the URL (with its token) right?"));
    }, timeoutMs);

    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const bytes = new ReadableStream<Uint8Array>({
      start: (c) => void (controller = c as never),
      cancel: () => ws.close(),
    });
    ws.onmessage = (e) => {
      if (typeof e.data === "string") {
        // the bridge sends "OK" once TCP is up, and reports relay errors as text frames
        if (e.data === "OK") return ready();
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(e.data));
        }
        return;
      }
      controller.enqueue(new Uint8Array(e.data as ArrayBuffer));
    };
    ws.onclose = (e) => {
      try {
        controller.close();
      } catch {
        /* already closed */
      }
      resolveClosed();
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(e.reason || "Orbit Bridge closed the connection. Check the device address and that wireless ADB is on."));
      }
    };
    ws.onerror = () => {
      /* onclose follows with details */
    };
    const ready = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const readable = bytes.pipeThrough(new StructDeserializeStream(AdbPacket)) as unknown as ReadableStream<AdbPacketData>;
      const writable = pipeFrom(
        new MaybeConsumable.WritableStream<Uint8Array>({
          write: (chunk) => {
            if (ws.readyState === WebSocket.OPEN) ws.send(chunk.slice());
          },
          close: () => ws.close(),
        }),
        new AdbPacketSerializeStream(),
      );
      resolve({ connection: { readable, writable } as never, closed, close: () => ws.close() });
    };
  });
}
