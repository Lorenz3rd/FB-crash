/**
 * Head-To-Head game server: serves the built site/ folder and relays messages between the
 * PC running the game (the "host") and the phones that call plays.
 *
 *   npm run h2h            build the pages, then serve them on port 8080
 *
 * The server knows nothing about football. The host page (web/h2h.ts) runs the whole game;
 * the server only pairs phones with the host's room and passes JSON messages along.
 *
 * Wire protocol (JSON over one WebSocket at /ws):
 *   host  -> server  {t:'host'}                          open a room
 *   server -> host   {t:'room', code, joinUrl, joinUrls}   joinUrls: every address of this PC, best first
 *   phone -> server  {t:'join', room, clientId}          clientId is kept by the phone, so a
 *   server -> phone  {t:'joined'} | {t:'error', message}  reconnect takes over its old spot
 *   server -> host   {t:'phone', clientId}  /  {t:'left', clientId}
 *   phone -> server  {t:'send', data}         -> host   {t:'from', clientId, data}
 *   host  -> server  {t:'send', to, data}     -> phone  {t:'msg', data}   (to: a clientId or '*')
 *   server -> phones {t:'host-left'}                     the room is gone
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, IncomingMessage, Server } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';

export interface H2HServerOptions {
  port?: number;
  /** Folder of built pages to serve (default: site/). */
  root?: string;
  /** Address phones should open, e.g. https://fbcrash.example.com. Default: this PC's LAN address. */
  publicUrl?: string;
}

interface Room {
  code: string;
  host: WebSocket;
  phones: Map<string, WebSocket>;
  /** Join links to try, best first: one per address of this PC (only one with a public URL). */
  joinUrls: string[];
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

// Adapters phones can't reach: virtual switches (Hyper-V/WSL, VirtualBox, VMware, Docker) and VPNs.
const VIRTUAL = /vethernet|wsl|hyper-?v|virtualbox|vbox|vmware|vmnet|docker|br-|veth|virbr|tailscale|zerotier|vpn|tun|tap|utun|bluetooth|loopback|npcap/i;
// Adapters that usually are the Wi-Fi or wired network.
const REAL = /wi-?fi|wlan|wireless|ethernet|^en\d|^eth\d|^wl/i;

/**
 * This PC's IPv4 addresses that phones on the same network might reach, best guess first:
 * Wi-Fi or wired adapters before virtual ones (Windows often has a Hyper-V or WSL adapter
 * listed first), and home-network ranges (192.168.x, then 10.x) before others.
 */
export function lanAddresses(): string[] {
  const found: { address: string; score: number }[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      let score = 0;
      if (VIRTUAL.test(name)) score -= 100;
      if (REAL.test(name)) score += 20;
      if (a.address.startsWith('192.168.')) score += 10;
      else if (a.address.startsWith('10.')) score += 5;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(a.address)) score += 1; // also the usual WSL/Docker range
      found.push({ address: a.address, score });
    }
  }
  const list = found.sort((x, y) => y.score - x.score).map((f) => f.address);
  return list.length ? list : ['localhost'];
}

/** The best guess from lanAddresses(), or HOST_IP if set. */
export function lanAddress(): string {
  return process.env.HOST_IP || lanAddresses()[0];
}

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/;
// No I, O, 0 or 1, which are easy to misread.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function startH2HServer(opts: H2HServerOptions = {}): Promise<{ server: Server; port: number; close: () => Promise<void> }> {
  const root = resolve(opts.root ?? 'site');
  const rooms = new Map<string, Room>();

  /** Where phones should go: the given public address, the address the PC opened, or (for localhost) this PC's network addresses. */
  function baseUrls(req: IncomingMessage, port: number): string[] {
    if (opts.publicUrl) return [opts.publicUrl.replace(/\/$/, '')];
    const host = req.headers.host ?? `localhost:${port}`;
    const secure = (req.headers['x-forwarded-proto'] ?? '') === 'https';
    if (LOCAL.test(host)) {
      const all = process.env.HOST_IP ? [process.env.HOST_IP, ...lanAddresses()] : lanAddresses();
      return [...new Set(all)].map((ip) => `http://${ip}:${port}`);
    }
    return [`${secure ? 'https' : 'http'}://${host}`];
  }

  function newCode() {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
      if (!rooms.has(c)) return c;
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    // QR code for a room's join link, drawn on the PC's lobby screen.
    if (url.pathname === '/api/qr') {
      const room = rooms.get((url.searchParams.get('room') ?? '').toUpperCase());
      if (!room) {
        res.writeHead(404).end('No such room');
        return;
      }
      const alt = Math.max(0, Math.min(room.joinUrls.length - 1, Number(url.searchParams.get('alt')) || 0));
      const svg = await QRCode.toString(room.joinUrls[alt], { type: 'svg', margin: 1, color: { dark: '#17336b', light: '#ffffff' } });
      res.writeHead(200, { 'content-type': MIME['.svg'], 'cache-control': 'no-store' }).end(svg);
      return;
    }
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    createReadStream(file).pipe(res);
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
  const send = (ws: WebSocket, msg: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));

  wss.on('connection', (ws, req) => {
    let hosted: Room | null = null;
    let joined: { room: Room; clientId: string } | null = null;

    ws.on('message', (raw) => {
      let m: { t?: string; room?: string; clientId?: string; to?: string; data?: unknown };
      try {
        m = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (m.t === 'host' && !hosted && !joined) {
        const code = newCode();
        const joinUrls = baseUrls(req, (server.address() as { port: number }).port).map((b) => `${b}/phone.html?room=${code}`);
        hosted = { code, host: ws, phones: new Map(), joinUrls };
        rooms.set(code, hosted);
        send(ws, { t: 'room', code, joinUrl: joinUrls[0], joinUrls });
      } else if (m.t === 'join' && !hosted && !joined) {
        const room = rooms.get(String(m.room ?? '').toUpperCase());
        const clientId = String(m.clientId ?? '').slice(0, 64);
        if (!room || !clientId) {
          send(ws, { t: 'error', message: room ? 'Missing player id.' : 'That game room is closed. Scan the code on the TV again.' });
          return;
        }
        const old = room.phones.get(clientId);
        joined = { room, clientId };
        room.phones.set(clientId, ws);
        if (old && old !== ws) old.close(4000, 'Replaced by a new connection');
        send(ws, { t: 'joined', room: room.code });
        send(room.host, { t: 'phone', clientId });
      } else if (m.t === 'send' && joined) {
        send(joined.room.host, { t: 'from', clientId: joined.clientId, data: m.data });
      } else if (m.t === 'send' && hosted) {
        if (m.to === '*') for (const p of hosted.phones.values()) send(p, { t: 'msg', data: m.data });
        else {
          const p = hosted.phones.get(String(m.to));
          if (p) send(p, { t: 'msg', data: m.data });
        }
      }
    });

    ws.on('close', () => {
      if (hosted) {
        rooms.delete(hosted.code);
        for (const p of hosted.phones.values()) {
          send(p, { t: 'host-left' });
          p.close(4001, 'Host left');
        }
      }
      if (joined && joined.room.phones.get(joined.clientId) === ws) {
        joined.room.phones.delete(joined.clientId);
        send(joined.room.host, { t: 'left', clientId: joined.clientId });
      }
    });
  });

  // Keep idle connections from being dropped by home routers.
  const ping = setInterval(() => {
    for (const ws of wss.clients) if (ws.readyState === WebSocket.OPEN) ws.ping();
  }, 20000);

  return new Promise((ok) => {
    server.listen(opts.port ?? 8080, () => {
      const port = (server.address() as { port: number }).port;
      ok({
        server,
        port,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(ping);
            for (const ws of wss.clients) ws.terminate();
            wss.close();
            server.close(() => done());
          }),
      });
    });
  });
}

// Run directly: serve site/ and print where to open the game.
if (process.argv[1] && resolve(process.argv[1]).replace(/\.ts$/, '') === resolve('server/h2h')) {
  const port = Number(process.env.PORT) || 8080;
  startH2HServer({ port, publicUrl: process.env.PUBLIC_URL }).then(({ port }) => {
    console.log(`FB Crash is running.`);
    console.log(`  On this PC open:  http://localhost:${port}/  and choose Head-To-Head`);
    const [best, ...others] = process.env.HOST_IP ? [process.env.HOST_IP] : lanAddresses();
    console.log(`  Phones join at:   http://${best}:${port}/phone.html  (scan the code on screen)`);
    if (others.length) console.log(`  Other addresses of this PC, if phones can't connect: ${others.join(', ')}`);
    console.log(`Phones must be on the same Wi-Fi as this PC. Press Ctrl+C to stop.`);
  });
}
