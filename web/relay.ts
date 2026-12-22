/**
 * How the Head-To-Head PC (web/h2h.ts) and phones (web/phone.ts) reach each other.
 *
 * Default ("internet"): both sides connect to a free public MQTT broker over a secure
 * WebSocket and talk on topics named after the room code. Nothing has to run on the PC,
 * so Head-To-Head works straight from the website, and phones can be on any network
 * (Wi-Fi or mobile data). Room codes are random; game messages are not private.
 *
 * "local" (`?relay=local`, used with `npm run h2h`): a WebSocket to server/h2h.ts on the PC.
 *
 * Both give the pages the same messages (see server/h2h.ts for the protocol):
 *   host  sends {t:'host'} first and gets {t:'room', code, joinUrl}, then {t:'phone'|'left'|'from'}
 *   phone sends {t:'join', room, clientId} first and gets {t:'joined'|'msg'|'host-left'|'error'}
 *   both send {t:'send', data} (the host also gives `to`: a clientId or '*')
 */
import mqtt, { MqttClient } from 'mqtt';

export interface Relay {
  send(msg: unknown): void;
  close(): void;
}

type Msg = { t: string; [k: string]: unknown };

export interface RelayHandlers {
  /** First message after connecting: {t:'host'} or {t:'join', room, clientId}. */
  hello: () => unknown;
  onMessage: (msg: Msg) => void;
  /** Connected (true) or lost the connection (false). */
  onStatus?: (up: boolean) => void;
  /** Stop reconnecting after this message type (e.g. the room is gone). */
  stopOn?: string[];
}

/** Public brokers, tried in order by the PC. Port 443 first, since some networks block others. */
export const BROKERS = ['wss://public.cloud.shiftr.io', 'wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const BROKER_LOGIN: Record<string, { username: string; password: string }> = {
  'wss://public.cloud.shiftr.io': { username: 'public', password: 'public' },
};
/** Where phones load the controller when the PC page isn't on an address they can open. */
export const PUBLIC_SITE = 'https://lorenz3rd.github.io/FB-crash/';
const TOPIC = 'fbcrash/h2h/v1';

const params = new URLSearchParams(location.search);
export const relayMode = (): 'local' | 'internet' => (params.get('relay') === 'local' ? 'local' : 'internet');

// ---------------------------------------------------------------- local server

function openLocal(h: RelayHandlers): Relay {
  let ws: WebSocket | null = null;
  let stopped = false;
  let delay = 500;
  const connect = () => {
    if (stopped) return;
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => {
      delay = 500;
      ws!.send(JSON.stringify(h.hello()));
      h.onStatus?.(true);
    };
    ws.onmessage = (e) => {
      let m: Msg;
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m.t === 'room') m.joinUrls = ((m.joinUrls as string[] | undefined) ?? [String(m.joinUrl)]).map((u) => withParams(u, { relay: 'local' }));
      if (h.stopOn?.includes(m.t)) stopped = true;
      h.onMessage(m);
    };
    ws.onclose = () => {
      h.onStatus?.(false);
      if (stopped) return;
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, 5000);
    };
  };
  connect();
  return {
    send: (msg) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg)),
    close: () => {
      stopped = true;
      ws?.close();
    },
  };
}

function withParams(url: string, extra: Record<string, string>) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  return u.toString();
}

// ---------------------------------------------------------------- internet (MQTT broker)
//
// Topics, under fbcrash/h2h/v1/<ROOM>/:
//   alive         retained "1" while the PC's room is open, "0" once it closes (also its last will)
//   host          phones -> PC: {t:'hello'|'data'|'bye', clientId, data?}  (a phone's last will is its bye)
//   p/<clientId>  PC -> one phone: {t:'joined'} or {t:'msg', data}
//   all           PC -> every phone: {t:'msg', data}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');

/** The broker to use: ?broker= (for testing), else the phone link's ?b= index, else null (the PC tries each). */
function brokerFromUrl(): string | null {
  const b = params.get('broker');
  if (b) return b;
  const i = params.get('b');
  return i !== null && BROKERS[Number(i)] ? BROKERS[Number(i)] : null;
}

/** Opens a connection to the first broker that answers within a few seconds. */
async function connectBroker(will: { topic: string; payload: string; retain: boolean }): Promise<{ client: MqttClient; url: string }> {
  const fixed = brokerFromUrl();
  const list = fixed ? [fixed] : BROKERS;
  for (const url of list) {
    const client = mqtt.connect(url, {
      ...BROKER_LOGIN[url],
      clientId: `fbcrash_${Math.random().toString(36).slice(2, 12)}`,
      keepalive: 10,
      reconnectPeriod: 2000,
      connectTimeout: 6000,
      clean: true,
      will: { topic: will.topic, payload: will.payload, qos: 1, retain: will.retain },
    });
    const ok = await new Promise<boolean>((done) => {
      const t = setTimeout(() => done(false), fixed ? 20000 : 6000);
      client.once('connect', () => {
        clearTimeout(t);
        done(true);
      });
    });
    if (ok) return { client, url };
    client.end(true);
  }
  throw new Error('Could not reach the game relay. Check that this device is online.');
}

function phoneLink(code: string, brokerUrl: string): string {
  // Phones need an address they can open: this page's, unless it's only on this PC.
  const local = /^(localhost|127\.|\[::1\]|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
  const base = local ? PUBLIC_SITE : new URL('.', location.href).toString();
  const u = new URL('phone.html', base);
  u.searchParams.set('room', code);
  const i = BROKERS.indexOf(brokerUrl);
  if (i >= 0) u.searchParams.set('b', String(i));
  else u.searchParams.set('broker', brokerUrl);
  return u.toString();
}

function openInternet(h: RelayHandlers): Relay {
  const hello = h.hello() as { t: string; room?: string; clientId?: string };
  const isHost = hello.t === 'host';
  const code = isHost ? newCode() : String(hello.room ?? '').toUpperCase();
  const clientId = String(hello.clientId ?? '');
  const base = `${TOPIC}/${code}`;
  let client: MqttClient | null = null;
  let stopped = false;
  const emit = (m: Msg) => {
    if (stopped) return;
    if (h.stopOn?.includes(m.t)) stopped = true;
    h.onMessage(m);
    if (stopped) client?.end();
  };
  const pub = (topic: string, m: unknown, retain = false) => client?.publish(`${base}/${topic}`, JSON.stringify(m), { qos: 1, retain });
  /** The room's open/closed flag is a bare "1" or "0", the same as the PC's last will. */
  const setAlive = (open: boolean) => client?.publish(`${base}/alive`, open ? '1' : '0', { qos: 1, retain: true });

  const will = isHost
    ? { topic: `${base}/alive`, payload: '0', retain: true }
    : { topic: `${base}/host`, payload: JSON.stringify({ t: 'bye', clientId }), retain: false };

  connectBroker(will)
    .then(({ client: c, url }) => {
      client = c;
      let announced = false;
      let alive = false;
      let roomTimer: ReturnType<typeof setTimeout> | null = null;
      const onConnect = () => {
        h.onStatus?.(true);
        if (isHost) {
          c.subscribe(`${base}/host`, { qos: 1 });
          setAlive(true);
          if (!announced) {
            announced = true;
            emit({ t: 'room', code, joinUrl: phoneLink(code, url) });
          }
        } else {
          c.subscribe([`${base}/alive`, `${base}/all`, `${base}/p/${clientId}`], { qos: 1 });
          // The room's retained "alive" arrives right away if the PC has it open.
          if (!alive && !roomTimer) {
            roomTimer = setTimeout(() => {
              if (!alive) emit({ t: 'error', message: 'That game room is closed. Scan the code on the TV again.' });
            }, 8000);
          }
        }
      };
      c.on('connect', onConnect);
      c.on('close', () => !stopped && h.onStatus?.(false));
      c.on('message', (topic, payload) => {
        const text = payload.toString();
        const sub = topic.slice(base.length + 1);
        if (sub === 'alive') {
          if (text === '1') {
            alive = true;
            pub('host', { t: 'hello', clientId });
          } else if (text === '0' && alive) emit({ t: 'host-left' });
          else if (text === '0') emit({ t: 'error', message: 'That game room is closed. Scan the code on the TV again.' });
          return;
        }
        let m: Msg;
        try {
          m = JSON.parse(text);
        } catch {
          return;
        }
        if (isHost) {
          const id = String(m.clientId ?? '').slice(0, 64);
          if (!id) return;
          if (m.t === 'hello') {
            pub(`p/${id}`, { t: 'joined', room: code });
            emit({ t: 'phone', clientId: id });
          } else if (m.t === 'data') emit({ t: 'from', clientId: id, data: m.data });
          else if (m.t === 'bye') emit({ t: 'left', clientId: id });
        } else emit(m);
      });
      onConnect();
    })
    .catch((err: Error) => {
      if (isHost) h.onStatus?.(false);
      else emit({ t: 'error', message: err.message });
    });

  // A phone that closes its tab says goodbye right away (its last will covers a dropped connection).
  if (!isHost) addEventListener('pagehide', () => pub('host', { t: 'bye', clientId }));
  else addEventListener('pagehide', () => setAlive(false));

  return {
    send: (msg) => {
      const m = msg as { t: string; to?: string; data?: unknown };
      if (m.t !== 'send') return;
      if (!isHost) pub('host', { t: 'data', clientId, data: m.data });
      else if (m.to === '*') pub('all', { t: 'msg', data: m.data });
      else pub(`p/${m.to}`, { t: 'msg', data: m.data });
    },
    close: () => {
      stopped = true;
      if (isHost) setAlive(false);
      client?.end();
    },
  };
}

export function openRelay(h: RelayHandlers): Relay {
  return relayMode() === 'local' ? openLocal(h) : openInternet(h);
}
