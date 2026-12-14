// Driver shift and positions (docs/flows.md §3, §5, §6; ADR 0007). Every write locks the driver row first, so two
// batches of the same driver never race on last_seq / last_broadcast_seq.
import { activeOrderStatuses, finalOrderStatuses, type Driver, type DriverStatus, type Order, type Position, type PositionsAck } from '@faro/contracts';
import { and, asc, eq, inArray, notInArray } from 'drizzle-orm';
import type { Ctx } from '../context.js';
import { driverLocations, drivers, orders, users } from '../db/schema.js';
import { toDriver, toOrder } from '../domain/mappers.js';
import { AppError } from '../http/errors.js';

type Tx = Parameters<Parameters<Ctx['db']['transaction']>[0]>[0];
type DriverRow = typeof drivers.$inferSelect;

/** Positions are linked to the order only while the parcel is on board. */
const routeStatuses = ['picked_up', 'in_transit'];

async function lockDriver(tx: Tx, driverId: number): Promise<DriverRow> {
  const [row] = await tx.select().from(drivers).where(eq(drivers.id, driverId)).for('update');
  if (!row) throw new AppError('not_found');
  return row;
}

async function activeOrderOf(tx: Tx | Ctx['db'], driverId: number) {
  const [row] = await tx.select({ id: orders.id, status: orders.status }).from(orders)
    .where(and(eq(orders.driverId, driverId), inArray(orders.status, [...activeOrderStatuses])));
  return row ?? null;
}

const onShiftStatus = (active: { id: number } | null): DriverStatus => (active ? 'busy' : 'available');

export async function ingestPositions(ctx: Ctx, driverId: number, positions: Position[]): Promise<PositionsAck> {
  const now = ctx.now();
  const newest = positions.reduce((a, b) => (b.seq > a.seq ? b : a));

  const result = await ctx.db.transaction(async (tx) => {
    const driver = await lockDriver(tx, driverId);
    if (!driver.onShift) throw new AppError('driver_off_shift');
    const active = await activeOrderOf(tx, driverId);
    const routeOrderId = active && routeStatuses.includes(active.status) ? active.id : null;

    const inserted = await tx.insert(driverLocations).values(positions.map((p) => ({
      driverId, seq: p.seq, lat: p.lat, lng: p.lng, heading: p.heading, speedMps: p.speedMps, accuracyM: p.accuracyM,
      recordedAt: new Date(p.recordedAt), receivedAt: now, orderId: routeOrderId,
    }))).onConflictDoNothing({ target: [driverLocations.driverId, driverLocations.seq] }).returning({ seq: driverLocations.seq });

    const changes: Partial<DriverRow> = { lastSeenAt: now };
    if (newest.seq > driver.lastSeq) {
      Object.assign(changes, {
        lastLat: newest.lat, lastLng: newest.lng, lastHeading: newest.heading,
        lastRecordedAt: new Date(newest.recordedAt), lastSeq: newest.seq,
      });
    }
    // A late batch fills the route but must not move the marker backwards.
    const broadcast = newest.seq > driver.lastBroadcastSeq;
    if (broadcast) changes.lastBroadcastSeq = newest.seq;
    const status = driver.status === 'offline' ? onShiftStatus(active) : null;
    if (status) changes.status = status;
    await tx.update(drivers).set(changes).where(eq(drivers.id, driverId));

    return { accepted: inserted.length, broadcast, status, routeOrderId };
  });

  // Emitted after the commit: a rolled-back batch never reaches a client.
  if (result.status) ctx.bus.driverStatus(driverId, result.status, now);
  if (result.broadcast) {
    ctx.bus.driverMoved({
      driverId, lat: newest.lat, lng: newest.lng, heading: newest.heading, speedMps: newest.speedMps,
      recordedAt: new Date(newest.recordedAt).toISOString(), receivedAt: now.toISOString(), seq: newest.seq,
    }, result.routeOrderId);
  }
  return { accepted: result.accepted, duplicates: positions.length - result.accepted, lastSeq: newest.seq };
}

/** Starts or ends the shift. Ending it with an active order is a 409: the order would be left without a driver. */
export async function setShift(ctx: Ctx, driverId: number, onShift: boolean): Promise<void> {
  const now = ctx.now();
  const status = await ctx.db.transaction(async (tx) => {
    await lockDriver(tx, driverId);
    const active = await activeOrderOf(tx, driverId);
    if (onShift) {
      const next = onShiftStatus(active);
      await tx.update(drivers).set({ onShift: true, status: next, lastSeenAt: now }).where(eq(drivers.id, driverId));
      return next;
    }
    if (active) throw new AppError('invalid_transition', { status: active.status });
    await tx.update(drivers).set({ onShift: false, status: 'offline' }).where(eq(drivers.id, driverId));
    return 'offline' as const;
  });
  const [row] = await ctx.db.select({ lastSeenAt: drivers.lastSeenAt }).from(drivers).where(eq(drivers.id, driverId));
  ctx.bus.driverStatus(driverId, status, row?.lastSeenAt ?? null);
}

/**
 * A reconnection counts as a sign of life (flows §6): an on-shift driver the heartbeat marked offline comes back
 * as available or busy without waiting for the next position.
 */
export async function markSeen(ctx: Ctx, driverId: number): Promise<void> {
  const now = ctx.now();
  const status = await ctx.db.transaction(async (tx) => {
    const driver = await lockDriver(tx, driverId);
    if (!driver.onShift) return null;
    const next = driver.status === 'offline' ? onShiftStatus(await activeOrderOf(tx, driverId)) : null;
    await tx.update(drivers).set({ lastSeenAt: now, ...(next ? { status: next } : {}) }).where(eq(drivers.id, driverId));
    return next;
  });
  if (status) ctx.bus.driverStatus(driverId, status, now);
}

/** Drivers as the contract shapes them, plus last_seq (what the app needs after a reconnection). */
export async function loadDrivers(ctx: Ctx, driverId?: number): Promise<Array<{ driver: Driver; lastSeq: number }>> {
  const rows = await ctx.db.select().from(drivers).innerJoin(users, eq(users.id, drivers.userId))
    .where(driverId === undefined ? undefined : eq(drivers.id, driverId)).orderBy(asc(drivers.id));
  const active = await ctx.db.select({ id: orders.id, driverId: orders.driverId }).from(orders)
    .where(inArray(orders.status, [...activeOrderStatuses]));
  const activeBy = new Map(active.map((o) => [o.driverId, o.id]));
  return rows.map((r) => ({ driver: toDriver(r.drivers, r.users, activeBy.get(r.drivers.id) ?? null), lastSeq: r.drivers.lastSeq }));
}

/** Orders not in a final state; only the driver's own when driverId is given. */
export async function loadOpenOrders(ctx: Ctx, driverId?: number): Promise<Order[]> {
  const open = notInArray(orders.status, [...finalOrderStatuses]);
  const rows = await ctx.db.select().from(orders)
    .where(driverId === undefined ? open : and(open, eq(orders.driverId, driverId)))
    .orderBy(asc(orders.windowStart), asc(orders.id));
  const now = ctx.now();
  return rows.map((o) => toOrder(o, { now }));
}
