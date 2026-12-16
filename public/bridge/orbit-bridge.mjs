#!/usr/bin/env node
/**
 * Orbit Bridge — lets the Orbit web app reach Android devices over Wi-Fi.
 *
 * Browsers can't open raw TCP sockets, so this ~200-line, zero-dependency script relays
 * one WebSocket ⇄ one TCP connection to an ADB daemon (the "adb tcpip 5555" kind).
 *
 *   node orbit-bridge.mjs            # listens on ws://127.0.0.1:15037
 *   node orbit-bridge.mjs --port 9000 --any-host
 *
 * Safety: a random token is required on every connection, it listens on localhost only,
 * and by default it relays only to private-network / loopback addresses (no internet hops).
 */
import { createServer } from "node:http";
import { connect, isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { createHash, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function isPrivate(ip) {
  if (ip.includes(":")) return ip === "::1" || /^f[cd]/i.test(ip) || /^fe80:/i.test(ip) || /^::ffff:(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(ip);
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

function frame(opcode, payload) {
  const len = payload.length;
  const head = len < 126 ? Buffer.alloc(2) : len < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  head[0] = 0x80 | opcode;
  if (len < 126) head[1] = len;
  else if (len < 65536) (head[1] = 126), head.writeUInt16BE(len, 2);
  else (head[1] = 127), head.writeBigUInt64BE(BigInt(len), 2);
  return Buffer.concat([head, payload]);
}

/**
 * Start a bridge. Used by the CLI below and, in-process, by the Orbit desktop app.
 * Resolves once listening, with the URL to hand to Orbit.
 */
export function startBridge({ port = 15037, listen = "127.0.0.1", anyHost = false, token = randomBytes(18).toString("base64url"), log = () => {} } = {}) {
const PORT = port, HOST = listen, ANY_HOST = anyHost, TOKEN = token;
const server = createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" });
  res.end("Orbit Bridge is running. Paste the ws:// URL printed in the terminal into Orbit.\n");
});

server.on("upgrade", async (req, socket) => {
  const fail = (code, msg) => {
    socket.end(`HTTP/1.1 ${code} ${msg}\r\nContent-Length: 0\r\n\r\n`);
  };
  const url = new URL(req.url ?? "/", "http://x");
  if (url.searchParams.get("token") !== TOKEN) return fail(401, "Bad token");
  const key = req.headers["sec-websocket-key"];
  if (!key) return fail(400, "Not a WebSocket");
  const target = url.searchParams.get("target") ?? "";
  const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(target);
  if (!m) return fail(400, "target must be host:port");
  const [, host, portStr] = m;
  const port = Number(portStr);
  if (port < 1 || port > 65535) return fail(400, "Bad port");

  const accept = createHash("sha1").update(key + GUID).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  const sendText = (t) => socket.write(frame(0x1, Buffer.from(t)));
  const close = (reason = "") => {
    try {
      socket.end(frame(0x8, Buffer.concat([Buffer.from([0x03, 0xe8]), Buffer.from(reason).subarray(0, 120)])));
    } catch {}
  };

  let ip = host;
  try {
    if (!isIP(host)) ip = (await lookup(host)).address;
  } catch {
    sendText(`Can't resolve ${host}`);
    return close("resolve failed");
  }
  if (!ANY_HOST && !isPrivate(ip)) {
    sendText(`Refusing ${ip}: not a private-network address (start the bridge with --any-host to allow).`);
    return close("not private");
  }

  const tcp = connect({ host: ip, port });
  tcp.setNoDelay(true);
  let open = false;
  tcp.on("connect", () => {
    open = true;
    log(`→ ${ip}:${port} connected`);
    sendText("OK");
  });
  tcp.on("data", (d) => socket.write(frame(0x2, d)));
  tcp.on("error", (e) => {
    if (!open) sendText(`Can't reach ${ip}:${port} (${e.code ?? e.message}). Is wireless ADB on?`);
    close(e.code ?? "tcp error");
  });
  tcp.on("close", () => {
    if (open) log(`× ${ip}:${port} closed`);
    close("tcp closed");
  });

  // WebSocket frame parser (client frames are always masked)
  let buf = Buffer.alloc(0);
  let fragments = [];
  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80;
      const op = buf[0] & 0x0f;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        off = 10;
      }
      const masked = buf[1] & 0x80;
      const maskOff = off;
      if (masked) off += 4;
      if (buf.length < off + len) return;
      const payload = Buffer.from(buf.subarray(off, off + len));
      if (masked) for (let i = 0; i < len; i++) payload[i] ^= buf[maskOff + (i & 3)];
      buf = buf.subarray(off + len);
      if (op === 0x8) {
        tcp.end();
        return close();
      }
      if (op === 0x9) {
        socket.write(frame(0xa, payload));
        continue;
      }
      if (op === 0xa) continue;
      fragments.push(payload);
      if (!fin) continue;
      const data = Buffer.concat(fragments);
      fragments = [];
      if (op === 0x2 || op === 0x0) tcp.write(data);
    }
  });
  socket.on("close", () => tcp.destroy());
  socket.on("error", () => tcp.destroy());
});

return new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(PORT, HOST, () => {
    const actual = server.address().port;
    resolve({ url: `ws://${HOST === "0.0.0.0" ? "127.0.0.1" : HOST}:${actual}/?token=${TOKEN}`, port: actual, close: () => server.close() });
  });
});
}

// CLI: node orbit-bridge.mjs [--port 15037] [--listen 127.0.0.1] [--token x] [--any-host]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opt = (n, d) => {
    const i = args.indexOf(n);
    return i >= 0 && args[i + 1] ? args[i + 1] : d;
  };
  const anyHost = args.includes("--any-host");
  const log = (s) => console.log(`[${new Date().toLocaleTimeString()}] ${s}`);
  startBridge({ port: Number(opt("--port", 15037)), listen: opt("--listen", "127.0.0.1"), token: opt("--token", randomBytes(9).toString("base64url")), anyHost, log })
    .then(({ url }) => {
      console.log("\n  Orbit Bridge ready\n");
      console.log(`  Bridge URL:  ${url}`);
      console.log(`  Relays to:   ${anyHost ? "any host" : "private-network devices only"}`);
      console.log("\n  Paste the Bridge URL into Orbit → Toolbox → Wireless. Ctrl+C to stop.\n");
    })
    .catch((e) => {
      console.error(`Orbit Bridge couldn't start: ${e.message}`);
      process.exit(1);
    });
}
