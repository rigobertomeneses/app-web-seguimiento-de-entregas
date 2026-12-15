import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drivers, orders, trackingTokens } from '../src/db/schema.js';
import { startTestApp, type TestApp } from './helpers.js';

let t: TestApp;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  t = await startTestApp();
  for (const who of ['dispatcher', 'driver1', 'driver2', 'driver3', 'driver4', 'driver5', 'driver6', 'driver7', 'driver8']) {
    tokens[who] = await t.login(`${who}@example.com`);
  }
});
afterAll(async () => { await t.close(); });

async function call(method: 'GET' | 'POST', url: string, who?: string, payload?: object) {
  const r = await t.app.inject({
    method, url: `/api/v1${url}`, payload,
    headers: who ? { authorization: `Bearer ${tokens[who]}` } : {},
  });
  return { status: r.statusCode, body: r.json() };
}

/** On shift, available, seen now, a few blocks from the destination used below. */
async function ready(driverId: number, patch: Partial<typeof drivers.$inferInsert> = {}) {
  await t.ctx.db.update(drivers).set({
    onShift: true, status: 'available', lastSeenAt: new Date(), lastLat: -34.5905 + driverId * 0.001, lastLng: -58.4305,
    lastHeading: 90, lastRecordedAt: new Date(), ...patch,
  }).where(eq(drivers.id, driverId));
}

const destination = { street: 'Gurruchaga', number: '1234', area: 'Palermo', lat: -34.5895, lng: -58.4250 };

async function newOrder(assignment: object = { mode: 'none' }) {
  const start = new Date(Date.now() + 3_600_000);
  return call('POST', '/orders', 'dispatcher', {
    recipientName: 'Ana Prueba', address: destination, windowStart: start.toISOString(),
    windowEnd: new Date(start.getTime() + 2 * 3_600_000).toISOString(), assignment,
  });
}

const tokenOf = (trackingUrl: string) => trackingUrl.split('/').at(-1)!;
const deliveryCode = async (id: number) =>
  (await t.ctx.db.select({ c: orders.deliveryCode }).from(orders).where(eq(orders.id, id)))[0]!.c;
const driverStatus = async (id: number) =>
  (await t.ctx.db.select({ s: drivers.status }).from(drivers).where(eq(drivers.id, id)))[0]!.s;

describe('create', () => {
  it('creates an order with a unique code, a tracking link and no delivery code in the answer', async () => {
    const a = await newOrder();
    const b = await newOrder();
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ status: 'created', driverId: null, eta: null });
    expect(a.body.code).toMatch(/^JE-\d+$/);
    expect(a.body.code).not.toBe(b.body.code);
    expect(a.body.trackingUrl).toMatch(/\/[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(a.body)).not.toContain('deliveryCode');
    expect(await deliveryCode(a.body.id)).toMatch(/^\d{4}$/);
  });

  it('assigns on creation when the mode is manual', async () => {
    await ready(7);
    const r = await newOrder({ mode: 'manual', driverId: 7 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'assigned', driverId: 7 });
    expect(await driverStatus(7)).toBe('busy');
  });

  it('creates nothing when the manual driver is not available', async () => {
    const [before] = await t.ctx.db.select({ n: sql<number>`count(*)::int` }).from(orders);
    const r = await newOrder({ mode: 'manual', driverId: 8 }); // driver 8 is off shift
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'driver_not_available', details: { reason: 'off_shift' } });
    const [after] = await t.ctx.db.select({ n: sql<number>`count(*)::int` }).from(orders);
    expect(after!.n).toBe(before!.n);
  });

  it('answers 202 searching for an automatic assignment, without a queue in tests', async () => {
    const r = await newOrder({ mode: 'auto' });
    expect(r.status).toBe(201);
    expect((await call('POST', `/orders/${r.body.id}/auto-assign`, 'dispatcher')).body).toEqual({ status: 'searching' });
  });
});

describe('transitions', () => {
  it('goes created → assigned → picked_up → in_transit → delivered and frees the driver', async () => {
    await ready(1);
    const { body: o } = await newOrder();
    expect((await call('POST', `/orders/${o.id}/assign`, 'dispatcher', { driverId: 1 })).body).toMatchObject({ status: 'assigned', driverId: 1 });
    expect((await call('POST', `/orders/${o.id}/pickup`, 'driver1')).body.status).toBe('picked_up');
    const started = await call('POST', `/orders/${o.id}/start`, 'driver1');
    expect(started.body.status).toBe('in_transit');
    expect(started.body.eta).toMatchObject({ approximate: true });
    expect(started.body.eta.remainingM).toBeGreaterThan(0);
    const done = await call('POST', `/orders/${o.id}/deliver`, 'driver1', { code: await deliveryCode(o.id) });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'delivered', eta: null });
    expect(await driverStatus(1)).toBe('available');

    const [row] = await t.ctx.db.select().from(orders).where(eq(orders.id, o.id));
    expect(row!.version).toBe(5);
    expect([row!.assignedAt, row!.pickedUpAt, row!.inTransitAt, row!.deliveredAt].every(Boolean)).toBe(true);
    const [tok] = await t.ctx.db.select().from(trackingTokens).where(eq(trackingTokens.orderId, o.id));
    expect(tok!.expiresAt!.getTime() - row!.deliveredAt!.getTime()).toBe(24 * 3_600_000);

    const detail = await call('GET', `/orders/${o.id}`, 'dispatcher');
    expect(detail.body.timeline.map((e: { type: string }) => e.type))
      .toEqual(['created', 'assigned', 'picked_up', 'in_transit', 'delivered']);
  });

  it('answers 409 invalid_transition with the current status', async () => {
    await ready(3);
    const { body: o } = await newOrder({ mode: 'manual', driverId: 3 });
    const skip = await call('POST', `/orders/${o.id}/start`, 'driver3');
    expect(skip.status).toBe(409);
    expect(skip.body).toMatchObject({ code: 'invalid_transition', details: { status: 'assigned' } });
    await call('POST', `/orders/${o.id}/pickup`, 'driver3');
    const cancel = await call('POST', `/orders/${o.id}/cancel`, 'dispatcher', { reason: 'Cliente ausente' });
    expect(cancel.body).toMatchObject({ code: 'invalid_transition', details: { status: 'picked_up' } });
    const unassign = await call('POST', `/orders/${o.id}/unassign`, 'dispatcher');
    expect(unassign.body.details).toEqual({ status: 'picked_up' });
    // The dispatcher may still fail it, which frees the driver for the next tests.
    expect((await call('POST', `/orders/${o.id}/fail`, 'dispatcher', { reason: 'Dirección incorrecta' })).body.status).toBe('failed');
    expect(await driverStatus(3)).toBe('available');
  });

  it('unassigns and cancels, giving the driver back', async () => {
    await ready(8);
    const { body: o } = await newOrder({ mode: 'manual', driverId: 8 });
    expect((await call('POST', `/orders/${o.id}/unassign`, 'dispatcher')).body).toMatchObject({ status: 'created', driverId: null });
    expect(await driverStatus(8)).toBe('available');
    await call('POST', `/orders/${o.id}/assign`, 'dispatcher', { driverId: 8 });
    expect((await call('POST', `/orders/${o.id}/cancel`, 'dispatcher', { reason: 'Pedido duplicado' })).body.status).toBe('cancelled');
    expect(await driverStatus(8)).toBe('available');
  });

  it('refuses drivers who are off shift, offline or busy', async () => {
    const { body: o } = await newOrder();
    await ready(4, { lastSeenAt: new Date(Date.now() - 61_000) });
    expect((await call('POST', `/orders/${o.id}/assign`, 'dispatcher', { driverId: 4 })).body.details).toEqual({ reason: 'offline' });
    await ready(4, { status: 'offline' });
    expect((await call('POST', `/orders/${o.id}/assign`, 'dispatcher', { driverId: 4 })).body.details).toEqual({ reason: 'offline' });
    await ready(4, { onShift: false });
    expect((await call('POST', `/orders/${o.id}/assign`, 'dispatcher', { driverId: 4 })).body.details).toEqual({ reason: 'off_shift' });
    const busy = await call('POST', `/orders/${o.id}/assign`, 'dispatcher', { driverId: 7 }); // took an order in «create»
    expect(busy.status).toBe(409);
    expect(busy.body).toMatchObject({ code: 'driver_not_available', details: { reason: 'busy' } });
  });
});

describe('concurrency', () => {
  it('gives one driver only one of two simultaneous assignments', async () => {
    await ready(5);
    const [a, b] = await Promise.all([newOrder(), newOrder()]);
    const results = await Promise.all([
      call('POST', `/orders/${a!.body.id}/assign`, 'dispatcher', { driverId: 5 }),
      call('POST', `/orders/${b!.body.id}/assign`, 'dispatcher', { driverId: 5 }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body).toMatchObject({ code: 'driver_not_available', details: { reason: 'busy' } });
    const active = await t.ctx.db.select().from(orders).where(sql`${orders.driverId} = 5 and ${orders.status} = 'assigned'`);
    expect(active).toHaveLength(1);
  });

  it('assigns one order only once when two dispatchers race for it', async () => {
    await ready(2);
    await ready(6);
    const { body: o } = await newOrder();
    const results = await Promise.all([
      call('POST', `/orders/${o.id}/assign`, 'dispatcher', { driverId: 2 }),
      call('POST', `/orders/${o.id}/assign`, 'dispatcher', { driverId: 6 }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body).toMatchObject({ code: 'invalid_transition', details: { status: 'assigned' } });
    // Leave both drivers free for the next tests.
    await call('POST', `/orders/${o.id}/unassign`, 'dispatcher');
    expect([await driverStatus(2), await driverStatus(6)]).toEqual(['available', 'available']);
  });
  it('delivers while the same driver uploads positions, without a deadlock (lock order: positions vs. transitions)', async () => {
    // Driver 1 is free again after the full cycle above (driver 7 keeps the order it took in «create»).
    await ready(1);
    for (let round = 0; round < 10; round++) {
      const created = await newOrder({ mode: 'manual', driverId: 1 });
      expect(created.status).toBe(201);
      const id = created.body.id as number;
      await call('POST', `/orders/${id}/pickup`, 'driver1');
      await call('POST', `/orders/${id}/start`, 'driver1');
      const [row] = await t.ctx.db.select({ code: orders.deliveryCode }).from(orders).where(eq(orders.id, id));
      const [d] = await t.ctx.db.select({ lastSeq: drivers.lastSeq }).from(drivers).where(eq(drivers.id, 1));
      let seq = d!.lastSeq;
      const batch = () => ({
        positions: Array.from({ length: 20 }, () => ({
          seq: ++seq, lat: -34.59, lng: -58.43, heading: 90, speedMps: 5, accuracyM: 5, recordedAt: new Date().toISOString(),
        })),
      });
      const answers = await Promise.all([
        call('POST', `/orders/${id}/deliver`, 'driver1', { code: row!.code }),
        call('POST', '/me/positions', 'driver1', batch()),
        call('POST', '/me/positions', 'driver1', batch()),
      ]);
      expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    }
  });
});

describe('permissions', () => {
  it('lets a driver touch and see only their own orders', async () => {
    await ready(2);
    const { body: o } = await newOrder({ mode: 'manual', driverId: 2 });
    expect((await call('POST', `/orders/${o.id}/pickup`, 'driver4')).body.code).toBe('forbidden');
    expect((await call('GET', `/orders/${o.id}`, 'driver4')).status).toBe(403);
    expect((await call('POST', `/orders/${o.id}/fail`, 'driver4', { reason: 'x' })).status).toBe(403);
    expect((await call('GET', `/orders/${o.id}`, 'driver2')).body.order).toMatchObject({ id: o.id, driverId: 2 });

    const mine = await call('GET', '/orders', 'driver2');
    expect(mine.status).toBe(200);
    expect(mine.body.items.length).toBeGreaterThan(0);
    expect(mine.body.items.every((i: { driverId: number }) => i.driverId === 2)).toBe(true);
    const none = await call('GET', '/orders', 'driver4');
    expect(none.body).toMatchObject({ items: [], total: 0 });
    const all = await call('GET', '/orders?pageSize=100', 'dispatcher');
    expect(all.body.total).toBeGreaterThan(mine.body.total);
  });

  it('keeps dispatcher actions away from drivers and driver actions away from dispatchers', async () => {
    const { body: o } = await newOrder();
    expect((await call('POST', '/orders', 'driver1', {})).status).toBe(403);
    expect((await call('GET', '/drivers', 'driver1')).status).toBe(403);
    expect((await call('POST', `/orders/${o.id}/assign`, 'driver1', { driverId: 1 })).status).toBe(403);
    expect((await call('POST', `/orders/${o.id}/pickup`, 'dispatcher')).status).toBe(403);
    expect((await call('GET', '/orders')).status).toBe(401);
    expect((await call('GET', '/orders/999999', 'dispatcher')).body.code).toBe('not_found');
  });
});

describe('delivery code', () => {
  it('counts wrong codes, then locks, and the order can still be failed', async () => {
    await ready(6);
    const { body: o } = await newOrder({ mode: 'manual', driverId: 6 });
    await call('POST', `/orders/${o.id}/pickup`, 'driver6');
    await call('POST', `/orders/${o.id}/start`, 'driver6');
    const right = await deliveryCode(o.id);
    const wrong = right === '0000' ? '1111' : '0000';

    const first = await call('POST', `/orders/${o.id}/deliver`, 'driver6', { code: wrong });
    expect(first.status).toBe(422);
    expect(first.body).toMatchObject({ code: 'invalid_delivery_code', details: { attemptsLeft: 2 } });
    expect((await call('POST', `/orders/${o.id}/deliver`, 'driver6', { code: wrong })).body.details).toEqual({ attemptsLeft: 1 });
    const third = await call('POST', `/orders/${o.id}/deliver`, 'driver6', { code: wrong });
    expect(third.status).toBe(409);
    expect(third.body.code).toBe('delivery_code_locked');
    expect((await call('POST', `/orders/${o.id}/deliver`, 'driver6', { code: right })).body.code).toBe('delivery_code_locked');

    expect((await call('POST', `/orders/${o.id}/fail`, 'driver6', { reason: 'Nadie en el domicilio' })).body.status).toBe('failed');
    const detail = await call('GET', `/orders/${o.id}`, 'dispatcher');
    expect(JSON.stringify(detail.body)).not.toContain(`"${right}"`);
    expect(detail.body.timeline.filter((e: { type: string }) => e.type === 'delivery_code_rejected')).toHaveLength(3);
  });

  it('rejects a code that is not four digits', async () => {
    expect((await call('POST', '/orders/1/deliver', 'driver1', { code: '12' })).status).toBe(422);
  });
});

describe('public tracking', () => {
  const track = (token: string) => t.app.inject({ method: 'GET', url: `/api/v1/tracking/${token}` });

  it('shows what each state allows', async () => {
    await ready(1);
    const { body: o } = await newOrder();
    const token = tokenOf(o.trackingUrl);

    const created = (await track(token)).json();
    expect(created).toMatchObject({
      company: t.ctx.config.COMPANY_NAME, orderCode: o.code, status: 'created', driver: null, position: null, eta: null,
      destination: { label: 'Gurruchaga 1234', lat: destination.lat, lng: destination.lng },
    });
    expect(created.deliveryCode).toBeNull();
    expect(JSON.stringify(created)).not.toContain('Ana Prueba');

    await call('POST', `/orders/${o.id}/assign`, 'dispatcher', { driverId: 1 });
    const assigned = (await track(token)).json();
    expect(assigned.driver).toEqual({ shortName: 'Diego M.', vehicle: 'moto' });
    expect(assigned.position).toBeNull();
    expect(assigned.deliveryCode).toBeNull();
    expect(JSON.stringify(assigned)).not.toContain('Molina');

    await call('POST', `/orders/${o.id}/pickup`, 'driver1');
    const pickedUp = (await track(token)).json();
    expect(pickedUp.position).toMatchObject({ lat: expect.any(Number), lng: expect.any(Number) });
    expect(pickedUp.eta).toMatchObject({ approximate: true });
    expect(pickedUp.deliveryCode).toMatch(/^\d{4}$/);
    expect(pickedUp.steps.map((s: { status: string }) => s.status)).toEqual(['created', 'assigned', 'picked_up', 'in_transit', 'delivered']);

    await call('POST', `/orders/${o.id}/start`, 'driver1');
    await call('POST', `/orders/${o.id}/deliver`, 'driver1', { code: await deliveryCode(o.id) });
    const delivered = (await track(token)).json();
    expect(delivered).toMatchObject({ status: 'delivered', driver: null, position: null, eta: null, deliveryCode: null });
    expect(delivered.deliveredAt).toEqual(expect.any(String));
  });

  it('answers the same 404 for malformed, unknown and expired tokens', async () => {
    const malformed = await track('nope');
    const unknown = await track('A'.repeat(43));
    const { body: o } = await newOrder();
    await t.ctx.db.update(trackingTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(trackingTokens.orderId, o.id));
    const expired = await track(tokenOf(o.trackingUrl));
    for (const r of [malformed, unknown, expired]) {
      expect(r.statusCode).toBe(404);
      expect(r.json()).toEqual(malformed.json());
    }
    expect(malformed.json().code).toBe('tracking_not_found');
  });

  it('stops the old link when a new one is generated', async () => {
    const { body: o } = await newOrder();
    const r = await call('POST', `/orders/${o.id}/tracking-link`, 'dispatcher');
    expect(r.body.trackingUrl).not.toBe(o.trackingUrl);
    expect((await track(tokenOf(o.trackingUrl))).statusCode).toBe(404);
    expect((await track(tokenOf(r.body.trackingUrl))).statusCode).toBe(200);
  });
});

describe('drivers and candidates', () => {
  it('lists every driver and ranks candidates by distance with the reason', async () => {
    const list = await call('GET', '/drivers', 'dispatcher');
    expect(list.body).toHaveLength(8);
    const { body: o } = await newOrder();
    const r = await call('GET', `/orders/${o.id}/candidates`, 'dispatcher');
    expect(r.status).toBe(200);
    const distances = r.body.map((c: { distanceM: number | null }) => c.distanceM).filter((d: number | null) => d != null);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    for (const c of r.body) expect(c.eligible).toBe(c.reason === null);
    expect(r.body.find((c: { driver: { id: number } }) => c.driver.id === 4).reason).toBe('off_shift');
  });
});
