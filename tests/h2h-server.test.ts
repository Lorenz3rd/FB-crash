import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { startH2HServer } from '../server/h2h';

type Msg = { t: string; [k: string]: unknown };

/** A test client that queues every message so tests can wait for the next one of a type. */
function client(port: number) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const inbox: Msg[] = [];
  const waiters: { t: string; ok: (m: Msg) => void }[] = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw)) as Msg;
    const i = waiters.findIndex((w) => w.t === m.t);
    if (i >= 0) waiters.splice(i, 1)[0].ok(m);
    else inbox.push(m);
  });
  const opened = new Promise((ok) => ws.on('open', ok));
  return {
    ws,
    send: async (m: unknown) => {
      await opened;
      ws.send(JSON.stringify(m));
    },
    next: (t: string) =>
      new Promise<Msg>((ok, fail) => {
        const i = inbox.findIndex((m) => m.t === t);
        if (i >= 0) return ok(inbox.splice(i, 1)[0]);
        waiters.push({ t, ok });
        setTimeout(() => fail(new Error(`no ${t} message`)), 3000);
      }),
  };
}

describe('Head-To-Head relay server', () => {
  let srv: Awaited<ReturnType<typeof startH2HServer>>;
  beforeAll(async () => {
    srv = await startH2HServer({ port: 0, publicUrl: 'http://game.test' });
  });
  afterAll(() => srv.close());

  it('pairs phones with the host room and relays messages both ways', async () => {
    const host = client(srv.port);
    await host.send({ t: 'host' });
    const room = await host.next('room');
    expect(room.code).toMatch(/^[A-Z]{4}$/);
    expect(room.joinUrl).toBe(`http://game.test/phone.html?room=${room.code}`);

    const phone = client(srv.port);
    await phone.send({ t: 'join', room: String(room.code).toLowerCase(), clientId: 'abc' });
    await phone.next('joined');
    expect((await host.next('phone')).clientId).toBe('abc');

    await phone.send({ t: 'send', data: { k: 'hello' } });
    expect(await host.next('from')).toEqual({ t: 'from', clientId: 'abc', data: { k: 'hello' } });

    await host.send({ t: 'send', to: 'abc', data: { k: 'state', phase: 'lobby' } });
    expect((await phone.next('msg')).data).toEqual({ k: 'state', phase: 'lobby' });

    const res = await fetch(`http://localhost:${srv.port}/api/qr?room=${room.code}`);
    expect(res.headers.get('content-type')).toContain('svg');
    expect(await res.text()).toContain('<svg');

    phone.ws.close();
    expect((await host.next('left')).clientId).toBe('abc');
    host.ws.close();
  });

  it('turns away a phone for a room that does not exist', async () => {
    const phone = client(srv.port);
    await phone.send({ t: 'join', room: 'ZZZZ', clientId: 'x' });
    expect(String((await phone.next('error')).message)).toMatch(/closed/);
    phone.ws.close();
  });

  it('tells phones when the host leaves', async () => {
    const host = client(srv.port);
    await host.send({ t: 'host' });
    const room = await host.next('room');
    const phone = client(srv.port);
    await phone.send({ t: 'join', room: room.code, clientId: 'p' });
    await phone.next('joined');
    host.ws.close();
    await phone.next('host-left');
  });
});
