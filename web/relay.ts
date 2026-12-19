/**
 * The browser side of the Head-To-Head relay (server/h2h.ts): one WebSocket that reconnects
 * by itself and re-sends its hello (host or join) each time.
 */
export interface Relay {
  send(msg: unknown): void;
  close(): void;
}

export interface RelayHandlers {
  /** First message after each (re)connect, e.g. {t:'host'} or {t:'join', ...}. */
  hello: () => unknown;
  onMessage: (msg: { t: string; [k: string]: unknown }) => void;
  /** Connected (true) or lost the connection (false). */
  onStatus?: (up: boolean) => void;
  /** Stop reconnecting after this message type (e.g. the room is gone). */
  stopOn?: string[];
}

export function relayUrl() {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

export function openRelay(h: RelayHandlers): Relay {
  let ws: WebSocket | null = null;
  let stopped = false;
  let delay = 500;
  const connect = () => {
    if (stopped) return;
    ws = new WebSocket(relayUrl());
    ws.onopen = () => {
      delay = 500;
      ws!.send(JSON.stringify(h.hello()));
      h.onStatus?.(true);
    };
    ws.onmessage = (e) => {
      let m: { t: string };
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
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
