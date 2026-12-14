// Real time and positions (docs/api.md § Real time, docs/flows.md §3, §5; ADR 0007).
// Each test uses its own driver so they do not depend on each other's state. Orders are put in an active state
// directly in the database: this file tests positions and rooms, not the order state machine.
import type { ClientToServerEvents, DriverMoved, Order, Position, ServerToClientEvents } from '@faro/contracts';
import { and, asc, eq } from 'drizzle-orm';
import type { Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { driverLocations, drivers, orders } from '../src/db/schema.js';
import { startTestApp, type TestApp } from './helpers.js';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let t: TestApp;
const tokens: Record<string, string> = {};
const trackingTokenOf = (code: string) => t.links.find((l) => l.startsWith(`${code} `))!.split(' ')[1]!;

beforeAll(async () => {
  t = await startTestApp();
  for (const email of ['dispatcher@example.com', ...[1, 2, 3, 4, 5, 6, 7].map((n) => `driver${n}@example.com`)]) {
    tokens[email] = await t.login(email);
  }
});
afterAll(async () => { await t.close(); });

const tokenOf = (driverN: number) => tokens[`driver${driverN}@example.com`]!;

function positions(from: number, to: number, base = { lat: -34.6, lng: -58.4 }): Position[] {
  const out: Position[] = [];
  for (let seq = from; seq <= to; seq++) {
    out.push({
      seq, lat: base.lat + seq * 0.0001, lng: base.lng + seq * 0.0001, heading: 90, speedMps: 5, accuracyM: 8,
      recordedAt: new Date(Date.UTC(2026, 11, 14, 15, 0, seq)).toISOString(),
    });
  }
  return out;
}

async function startShift(driverN: number) {
  const r = await t.app.inject({
    method: 'POST', url: '/api/v1/me/shift', headers: { authorization: `Bearer ${tokenOf(driverN)}` }, payload: { onShift: true },
  });
  expect(r.statusCode).toBe(200);
  return r.json();
}

async function activate(orderId: number, driverId: number, status: 'assigned' | 'picked_up' | 'in_transit') {
  const now = new Date();
  await t.ctx.db.update(orders).set({
    status, driverId, assignedAt: now, ...(status !== 'assigned' ? { pickedUpAt: now } : {}),
  }).where(eq(orders.id, orderId));
}

const send = (s: Client, p: Position[]) => s.timeout(5_000).emitWithAck('driver:positions', { positions: p });
const sync = (s: Client) => s.timeout(5_000).emitWithAck('state:sync', {});

/** Collects driver:moved; wait() resolves once one with the given seq has arrived. */
function collectMoved(s: Client, driverId?: number) {
  const seen: DriverMoved[] = [];
  const waiters: Array<{ seq: number; resolve: () => void }> = [];
  s.on('driver:moved', (m) => {
    if (driverId !== undefined && m.driverId !== driverId) return;
    seen.push(m);
    for (const w of waiters.filter((x) => x.seq === m.seq)) w.resolve();
  });
  const wait = (seq: number) => new Promise<void>((resolve, reject) => {
    if (seen.some((m) => m.seq === seq)) return resolve();
    const timer = setTimeout(() => reject(new Error(`driver:moved seq ${seq} did not arrive`)), 5_000);
    waiters.push({ seq, resolve: () => { clearTimeout(timer); resolve(); } });
  });
  return { seen, wait };
}

async function storedSeqs(driverId: number) {
  const rows = await t.ctx.db.select({ seq: driverLocations.seq }).from(driverLocations)
    .where(eq(driverLocations.driverId, driverId)).orderBy(asc(driverLocations.seq));
  return rows.map((r) => r.seq);
}

describe('state:sync', () => {
  it('gives dispatch every driver and the open orders', async () => {
    const s = await t.socket({ token: tokens['dispatcher@example.com']! });
    const a = await sync(s);
    expect(a.ok).toBe(true);
    if (!a.ok || !('drivers' in a)) throw new Error('expected the dispatch answer');
    expect(a.drivers).toHaveLength(8);
    expect(a.orders.length).toBeGreaterThan(0);
    expect(a.orders.every((o: Order) => !['delivered', 'cancelled', 'failed'].includes(o.status))).toBe(true);
  });

  it('gives a driver only their own data and last seq', async () => {
    const s = await t.socket({ token: tokenOf(7) });
    const a = await sync(s);
    expect(a).toMatchObject({ ok: true, driver: { id: 7 }, orders: [], lastSeq: 0 });
  });

  it('gives a tracking client the view of its order', async () => {
    const s = await t.socket({ trackingToken: trackingTokenOf('JE-1040') });
    const a = await sync(s);
    expect(a).toMatchObject({ ok: true, tracking: { orderCode: 'JE-1040' } });
  });
});

describe('driver:positions', () => {
  it('accepts a batch once: the same batch again only counts duplicates', async () => {
    await startShift(1);
    const s = await t.socket({ token: tokenOf(1) });
    const batch = positions(1, 3);
    expect(await send(s, batch)).toEqual({ ok: true, accepted: 3, duplicates: 0, lastSeq: 3 });
    expect(await send(s, batch)).toEqual({ ok: true, accepted: 0, duplicates: 3, lastSeq: 3 });
    expect(await storedSeqs(1)).toEqual([1, 2, 3]);
    const [d] = await t.ctx.db.select().from(drivers).where(eq(drivers.id, 1));
    expect(d).toMatchObject({ lastSeq: 3, lastBroadcastSeq: 3, lastLat: batch[2]!.lat, status: 'available' });
  });

  it('a late batch fills the route but never moves the marker backwards', async () => {
    await startShift(2);
    const dispatch = await t.socket({ token: tokens['dispatcher@example.com']! });
    const moved = collectMoved(dispatch, 2);
    const s = await t.socket({ token: tokenOf(2) });
    await send(s, positions(5, 6));
    await moved.wait(6);
    expect(await send(s, positions(3, 4))).toMatchObject({ ok: true, accepted: 2 });
    await send(s, positions(7, 7));
    await moved.wait(7);
    expect(moved.seen.map((m) => m.seq)).toEqual([6, 7]);
    expect(await storedSeqs(2)).toEqual([3, 4, 5, 6, 7]);
  });

  it('after a reconnection the queued batch arrives whole and dispatch sees the newest position', async () => {
    await startShift(3);
    const dispatch = await t.socket({ token: tokens['dispatcher@example.com']! });
    const moved = collectMoved(dispatch, 3);
    const first = await t.socket({ token: tokenOf(3) });
    await send(first, positions(1, 2));
    await moved.wait(2);
    first.close();

    // While offline the app queued 3..10; it reconnects with a new socket, syncs and sends the outbox.
    const again = await t.socket({ token: tokenOf(3) });
    expect(await sync(again)).toMatchObject({ ok: true, lastSeq: 2 });
    expect(await send(again, positions(3, 10))).toEqual({ ok: true, accepted: 8, duplicates: 0, lastSeq: 10 });
    await moved.wait(10);
    // The ack got lost and the app sends the same batch again: nothing changes.
    expect(await send(again, positions(3, 10))).toMatchObject({ ok: true, accepted: 0, duplicates: 8 });

    expect(moved.seen.map((m) => m.seq)).toEqual([2, 10]);
    expect(moved.seen.at(-1)).toMatchObject({ driverId: 3, seq: 10, lat: positions(10, 10)[0]!.lat });
    expect(await storedSeqs(3)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('a tracking client only gets the positions of its own order, without the driver id', async () => {
    await startShift(4);
    await startShift(5);
    await activate(2, 4, 'picked_up');
    await activate(3, 5, 'in_transit');
    const mine = await t.socket({ trackingToken: trackingTokenOf('JE-1041') });
    const other = await t.socket({ trackingToken: trackingTokenOf('JE-1042') });
    const mineMoved = collectMoved(mine);
    const otherMoved = collectMoved(other);

    await send(await t.socket({ token: tokenOf(4) }), positions(1, 1, { lat: -34.61, lng: -58.41 }));
    await mineMoved.wait(1);
    await send(await t.socket({ token: tokenOf(5) }), positions(40, 40, { lat: -34.7, lng: -58.5 }));
    await otherMoved.wait(40);

    expect(mineMoved.seen).toHaveLength(1);
    expect(mineMoved.seen[0]).not.toHaveProperty('driverId');
    expect(otherMoved.seen.map((m) => m.seq)).toEqual([40]);
    const rows = await t.ctx.db.select({ orderId: driverLocations.orderId }).from(driverLocations)
      .where(and(eq(driverLocations.driverId, 4), eq(driverLocations.seq, 1)));
    expect(rows).toEqual([{ orderId: 2 }]);
  });

  it('refuses positions without an active shift', async () => {
    const s = await t.socket({ token: tokenOf(6) });
    expect(await send(s, positions(1, 1))).toEqual({ ok: false, code: 'driver_off_shift' });
    const r = await t.app.inject({
      method: 'POST', url: '/api/v1/me/positions', headers: { authorization: `Bearer ${tokenOf(6)}` },
      payload: { positions: positions(1, 1) },
    });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('driver_off_shift');
    expect(await storedSeqs(6)).toEqual([]);
  });

  it('answers validation_failed and forbidden through the ack', async () => {
    const driver = await t.socket({ token: tokenOf(7) });
    expect(await driver.timeout(5_000).emitWithAck('driver:positions', { positions: [] })).toEqual({ ok: false, code: 'validation_failed' });
    expect(await driver.timeout(5_000).emitWithAck('order:watch', { orderId: 1 })).toEqual({ ok: false, code: 'forbidden' });
    const dispatch = await t.socket({ token: tokens['dispatcher@example.com']! });
    expect(await send(dispatch, positions(1, 1))).toEqual({ ok: false, code: 'forbidden' });
  });
});

describe('POST /me/shift', () => {
  it('starts busy with an active order and refuses to end the shift while it lasts', async () => {
    await activate(5, 7, 'assigned');
    expect(await startShift(7)).toMatchObject({ id: 7, onShift: true, status: 'busy', activeOrderId: 5 });
    const r = await t.app.inject({
      method: 'POST', url: '/api/v1/me/shift', headers: { authorization: `Bearer ${tokenOf(7)}` }, payload: { onShift: false },
    });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ code: 'invalid_transition', details: { status: 'assigned' } });
  });

  it('ends the shift as offline when there is no active order', async () => {
    await startShift(1);
    const r = await t.app.inject({
      method: 'POST', url: '/api/v1/me/shift', headers: { authorization: `Bearer ${tokenOf(1)}` }, payload: { onShift: false },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id: 1, onShift: false, status: 'offline' });
  });
});
