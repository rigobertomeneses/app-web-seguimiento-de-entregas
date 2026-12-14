// Queue handlers called as plain functions over ctx (no pg-boss in tests): assign-order, driver-heartbeat, notify.
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { drivers, notifications, orderEvents, orders } from '../src/db/schema.js';
import { runAssignOrder } from '../src/jobs/assign-order.js';
import { runDriverHeartbeat } from '../src/jobs/driver-heartbeat.js';
import { enqueueNotification, runNotify } from '../src/jobs/notify.js';
import * as service from '../src/orders/service.js';
import { startTestApp, type TestApp } from './helpers.js';

// listCandidates is wrapped so a test can take a driver between the search and the assignment (a lost race).
vi.mock('../src/orders/service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/orders/service.js')>();
  return { ...actual, listCandidates: vi.fn(actual.listCandidates) };
});
const actual = await vi.importActual<typeof import('../src/orders/service.js')>('../src/orders/service.js');

let t: TestApp;
let token: string;
let base: Date;

beforeAll(async () => {
  t = await startTestApp();
  token = await t.login('dispatcher@example.com');
});
afterAll(async () => { await t.close(); });

beforeEach(async () => {
  base = new Date();
  t.setNow(base);
  vi.restoreAllMocks();
  // Every test starts with no active orders and every driver off shift, without a position.
  await t.ctx.db.update(orders).set({ status: 'cancelled', cancelledAt: base })
    .where(inArray(orders.status, ['assigned', 'picked_up', 'in_transit']));
  await t.ctx.db.update(drivers).set({ onShift: false, status: 'offline', lastSeenAt: null, lastLat: null, lastLng: null });
});

const destination = { street: 'Gurruchaga', number: '1234', area: 'Palermo', lat: -34.5895, lng: -58.4250 };
const near = { lastLat: -34.5900, lastLng: -58.4255 };
const middle = { lastLat: -34.6000, lastLng: -58.4350 };
const far = { lastLat: -34.6200, lastLng: -58.4500 };

/** On shift, available, seen at the test clock, at the given position. */
async function ready(driverId: number, patch: Partial<typeof drivers.$inferInsert> = {}) {
  await t.ctx.db.update(drivers).set({
    onShift: true, status: 'available', lastSeenAt: t.ctx.now(), ...near, lastRecordedAt: t.ctx.now(), ...patch,
  }).where(eq(drivers.id, driverId));
}

async function call(method: 'GET' | 'POST', url: string, payload?: object) {
  const r = await t.app.inject({ method, url: `/api/v1${url}`, payload, headers: { authorization: `Bearer ${token}` } });
  return { status: r.statusCode, body: r.json() };
}

async function newOrder(assignment: object = { mode: 'none' }) {
  const start = new Date(Date.now() + 3_600_000);
  const r = await call('POST', '/orders', {
    recipientName: 'Ana Prueba', address: destination, windowStart: start.toISOString(),
    windowEnd: new Date(start.getTime() + 2 * 3_600_000).toISOString(), assignment,
  });
  expect(r.status).toBe(201);
  return r.body as { id: number; code: string; trackingUrl: string };
}

const orderRow = async (id: number) => (await t.ctx.db.select().from(orders).where(eq(orders.id, id)))[0]!;
const driverStatus = async (id: number) =>
  (await t.ctx.db.select({ s: drivers.status }).from(drivers).where(eq(drivers.id, id)))[0]!.s;
const eventsOf = async (id: number) => t.ctx.db.select().from(orderEvents).where(eq(orderEvents.orderId, id));

describe('assign-order', () => {
  it('assigns the nearest available driver', async () => {
    await ready(1, far);
    await ready(2, near);
    await ready(3, middle);
    const o = await newOrder();
    expect(await runAssignOrder(t.ctx, o.id)).toEqual({ result: 'assigned', driverId: 2 });
    expect(await orderRow(o.id)).toMatchObject({ status: 'assigned', driverId: 2 });
    expect(await driverStatus(2)).toBe('busy');
    const assigned = (await eventsOf(o.id)).find((e) => e.type === 'assigned');
    expect(assigned).toMatchObject({ actorType: 'system', actorUserId: null });
  });

  it('ignores offline, off-shift, busy, silent and position-less drivers', async () => {
    await ready(1, { status: 'offline' });
    await ready(2, { onShift: false });
    await ready(3);
    await newOrder({ mode: 'manual', driverId: 3 }); // driver 3 is now busy
    await ready(4, { lastLat: null, lastLng: null });
    await ready(5, { lastSeenAt: new Date(base.getTime() - 61_000) });
    await ready(6, far);
    const o = await newOrder();
    expect(await runAssignOrder(t.ctx, o.id)).toEqual({ result: 'assigned', driverId: 6 });
  });

  it('tries the next driver when the nearest one is taken meanwhile', async () => {
    await ready(1, near);
    await ready(2, far);
    const other = await newOrder();
    const o = await newOrder();
    vi.mocked(service.listCandidates).mockImplementationOnce(async (ctx, id) => {
      const candidates = await actual.listCandidates(ctx, id);
      await actual.assignOrder(ctx, other.id, 1); // another assignment wins driver 1 first
      return candidates;
    });
    expect(await runAssignOrder(t.ctx, o.id)).toEqual({ result: 'assigned', driverId: 2 });
    expect((await orderRow(other.id)).driverId).toBe(1);
  });

  it('leaves the order created and tells dispatch when nobody is available', async () => {
    const failed = vi.spyOn(t.ctx.bus, 'assignmentFailed');
    await ready(1);
    await newOrder({ mode: 'manual', driverId: 1 }); // the only driver on shift is busy
    const o = await newOrder();
    expect(await runAssignOrder(t.ctx, o.id)).toEqual({ result: 'failed' });
    expect(await orderRow(o.id)).toMatchObject({ status: 'created', driverId: null });
    expect(failed).toHaveBeenCalledWith(o.id);
    const event = (await eventsOf(o.id)).find((e) => e.type === 'assignment_failed');
    expect(event).toMatchObject({ actorType: 'system', fromStatus: 'created', toStatus: 'created' });
  });

  it('changes nothing when run again on an assigned order', async () => {
    await ready(1);
    await ready(2, far);
    const o = await newOrder();
    await runAssignOrder(t.ctx, o.id);
    const before = await orderRow(o.id);
    const eventsBefore = (await eventsOf(o.id)).length;
    expect(await runAssignOrder(t.ctx, o.id)).toEqual({ result: 'skipped', status: 'assigned' });
    const after = await orderRow(o.id);
    expect(after).toMatchObject({ status: 'assigned', driverId: before.driverId, version: before.version });
    expect((await eventsOf(o.id)).length).toBe(eventsBefore);
    expect(await driverStatus(2)).toBe('available');
  });

  it('answers 503 when the queue does not take the job', async () => {
    const o = await newOrder();
    t.ctx.boss = { send: async () => { throw new Error('queue down'); } } as unknown as PgBoss;
    try {
      const r = await call('POST', `/orders/${o.id}/auto-assign`);
      expect(r.status).toBe(503);
      expect(r.body).toMatchObject({ code: 'service_unavailable' });
    } finally {
      t.ctx.boss = null;
    }
  });
});

describe('driver-heartbeat', () => {
  it('marks a silent driver offline only once the 60 s are past, keeping the active order', async () => {
    const status = vi.spyOn(t.ctx.bus, 'driverStatus');
    await ready(1);
    const o = await newOrder({ mode: 'manual', driverId: 1 });

    t.setNow(new Date(base.getTime() + 59_000));
    expect(await runDriverHeartbeat(t.ctx)).not.toContain(1);
    expect(await driverStatus(1)).toBe('busy');

    t.setNow(new Date(base.getTime() + 60_001));
    expect(await runDriverHeartbeat(t.ctx)).toContain(1);
    expect(await driverStatus(1)).toBe('offline');
    expect(status).toHaveBeenCalledWith(1, 'offline', base);
    expect(await orderRow(o.id)).toMatchObject({ status: 'assigned', driverId: 1 });

    expect(await runDriverHeartbeat(t.ctx)).not.toContain(1); // already offline: no second event
  });

  it('leaves off-shift drivers alone', async () => {
    await ready(2, { onShift: false, status: 'available' });
    t.setNow(new Date(base.getTime() + 120_000));
    expect(await runDriverHeartbeat(t.ctx)).not.toContain(2);
    expect(await driverStatus(2)).toBe('available');
  });
});

describe('notify', () => {
  it('writes a simulated notice without the tracking link or its token, once', async () => {
    await ready(1);
    const o = await newOrder({ mode: 'manual', driverId: 1 });
    const row = await orderRow(o.id);
    const data = { orderId: o.id, status: 'assigned', at: row.updatedAt.toISOString() };

    expect(await runNotify(t.ctx, data)).toBe(true);
    expect(await runNotify(t.ctx, data)).toBe(false); // a retried job finds the row

    const rows = await t.ctx.db.select().from(notifications)
      .where(and(eq(notifications.orderId, o.id), eq(notifications.template, 'order_assigned')));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      channel: 'email', toAddress: `recipient+${o.code.toLowerCase()}@example.com`,
      payload: { orderCode: o.code, status: 'assigned' },
    });
    const stored = JSON.stringify(rows[0]);
    const tokenPart = o.trackingUrl.split('/').at(-1)!;
    expect(stored).not.toContain(tokenPart);
    expect(stored).not.toContain('seguimiento');
  });

  it('enqueues nothing without a queue and nothing for a status without a template', async () => {
    const [before] = await t.ctx.db.select({ n: sql<number>`count(*)::int` }).from(notifications);
    await enqueueNotification(t.ctx, { id: 1, status: 'assigned', updatedAt: base });
    const send = vi.fn(async () => 'job-id');
    t.ctx.boss = { send } as unknown as PgBoss;
    try {
      await enqueueNotification(t.ctx, { id: 1, status: 'picked_up', updatedAt: base });
      expect(send).not.toHaveBeenCalled();
      await enqueueNotification(t.ctx, { id: 1, status: 'delivered', updatedAt: base });
      expect(send).toHaveBeenCalledWith('notify', { orderId: 1, status: 'delivered', at: base.toISOString() }, expect.anything());
    } finally {
      t.ctx.boss = null;
    }
    const [after] = await t.ctx.db.select({ n: sql<number>`count(*)::int` }).from(notifications);
    expect(after!.n).toBe(before!.n);
  });
});
