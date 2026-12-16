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

/** A WebSocket relayed to one TCP connection, as raw bytes (no ADB framing). */
export interface WsBytes {
  readable: ReadableStream<Uint8Array>;
  writable: MaybeConsumable.WritableStream<Uint8Array>;
  closed: Promise<undefined>;
  close(): void;
}

const HIGH_WATER = 4 * 1024 * 1024;

export function openWsBytes(url: string, timeoutMs = 8000): Promise<WsBytes> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    let settled = false;
    let resolveClosed!: (v: undefined) => void;
    const closed = new Promise<undefined>((r) => (resolveClosed = r));
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      ws.close();
      reject(new Error("Timed out reaching the Orbit bridge. Is it running, and is the URL (with its token) right?"));
    }, timeoutMs);

    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const readable = new ReadableStream<Uint8Array>({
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
      try {
        controller.enqueue(new Uint8Array(e.data as ArrayBuffer));
      } catch {
        /* reader went away */
      }
    };
    ws.onclose = (e) => {
      try {
        controller.close();
      } catch {
        /* already closed */
      }
      resolveClosed(undefined);
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(e.reason || "The Orbit bridge closed the connection. Check the address and that the service is running."));
      }
    };
    ws.onerror = () => {
      /* onclose follows with details */
    };
    const ready = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const writable = new MaybeConsumable.WritableStream<Uint8Array>({
        write: async (chunk) => {
          if (ws.readyState !== WebSocket.OPEN) throw new Error("The Orbit bridge connection is closed.");
          ws.send(chunk.slice());
          // WebSocket.send never pushes back. Through the adb server there is no ADB-level flow
          // control either, so a big push would otherwise queue the whole file in memory.
          while (ws.bufferedAmount > HIGH_WATER && ws.readyState === WebSocket.OPEN) await new Promise((r) => setTimeout(r, 4));
        },
        close: () => ws.close(),
        abort: () => ws.close(),
      });
      resolve({ readable, writable, closed, close: () => ws.close() });
    };
  });
}

export async function openWsConnection(url: string, timeoutMs = 8000): Promise<WsConnection> {
  const b = await openWsBytes(url, timeoutMs);
  const readable = b.readable.pipeThrough(new StructDeserializeStream(AdbPacket)) as unknown as ReadableStream<AdbPacketData>;
  const writable = pipeFrom(b.writable, new AdbPacketSerializeStream());
  return { connection: { readable, writable } as never, closed: b.closed as Promise<void>, close: b.close };
}
