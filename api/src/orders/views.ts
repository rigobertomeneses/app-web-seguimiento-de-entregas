// Read side of orders and drivers: rows → contract shapes, with the ETA where it applies.
import { activeOrderStatuses, type Driver, type Order, type OrderDetail, type Vehicle } from '@faro/contracts';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Ctx } from '../context.js';
import type { Db } from '../db/client.js';
import { driverLocations, drivers, orderEvents, orders, users } from '../db/schema.js';
import { toDriver, toOrder, toOrderEvent } from '../domain/mappers.js';
import { estimateEta } from './eta.js';
import { isMoving } from './states.js';

export type Exec = Pick<Db, 'select'>;
export type OrderRow = typeof orders.$inferSelect;
export type DriverRow = typeof drivers.$inferSelect;
export interface DriverWithUser { drivers: DriverRow; users: typeof users.$inferSelect }

const active = [...activeOrderStatuses];

/** driverId → id of their active order (at most one, held by orders_one_active_per_driver). */
export async function activeOrdersByDriver(exec: Exec, driverIds?: number[]): Promise<Map<number, number>> {
  if (driverIds && driverIds.length === 0) return new Map();
  const rows = await exec.select({ id: orders.id, driverId: orders.driverId }).from(orders)
    .where(and(inArray(orders.status, active), driverIds ? inArray(orders.driverId, driverIds) : undefined));
  return new Map(rows.filter((r) => r.driverId != null).map((r) => [r.driverId!, r.id]));
}

export async function driverRows(exec: Exec, ids?: number[]): Promise<DriverWithUser[]> {
  if (ids && ids.length === 0) return [];
  return exec.select().from(drivers).innerJoin(users, eq(users.id, drivers.userId))
    .where(ids ? inArray(drivers.id, ids) : undefined).orderBy(asc(drivers.id));
}

export async function loadDrivers(ctx: Ctx): Promise<Driver[]> {
  const rows = await driverRows(ctx.db);
  const activeMap = await activeOrdersByDriver(ctx.db);
  return rows.map((r) => toDriver(r.drivers, r.users, activeMap.get(r.drivers.id) ?? null));
}

export function etaFor(o: OrderRow, d: DriverRow | undefined, now: Date): Order['eta'] {
  return estimateEta({
    status: o.status,
    destination: { lat: o.lat, lng: o.lng },
    position: d && d.lastLat != null && d.lastLng != null ? { lat: d.lastLat, lng: d.lastLng } : null,
    vehicle: (d?.vehicle as Vehicle | undefined) ?? null,
    now,
  });
}

/** Orders as the contract shapes them; the ETA needs the driver's last position, loaded in one query. */
export async function toOrders(ctx: Ctx, rows: OrderRow[], exec: Exec = ctx.db): Promise<Order[]> {
  const ids = [...new Set(rows.filter((o) => isMoving(o.status) && o.driverId != null).map((o) => o.driverId!))];
  const byId = new Map((await driverRows(exec, ids)).map((r) => [r.drivers.id, r.drivers]));
  const now = ctx.now();
  return rows.map((o) => toOrder(o, { eta: etaFor(o, o.driverId ? byId.get(o.driverId) : undefined, now), now }));
}

export async function loadOrderRow(exec: Exec, id: number): Promise<OrderRow | undefined> {
  const [row] = await exec.select().from(orders).where(eq(orders.id, id));
  return row;
}

export async function loadOrderDetail(ctx: Ctx, row: OrderRow): Promise<OrderDetail> {
  const [order] = await toOrders(ctx, [row]);
  let driver: Driver | null = null;
  if (row.driverId) {
    const [d] = await driverRows(ctx.db, [row.driverId]);
    const activeMap = await activeOrdersByDriver(ctx.db, [row.driverId]);
    if (d) driver = toDriver(d.drivers, d.users, activeMap.get(d.drivers.id) ?? null);
  }
  const events = await ctx.db.select({ e: orderEvents, name: users.name }).from(orderEvents)
    .leftJoin(users, eq(users.id, orderEvents.actorUserId))
    .where(eq(orderEvents.orderId, row.id)).orderBy(asc(orderEvents.createdAt), asc(orderEvents.id));
  const route = await ctx.db.select({ lat: driverLocations.lat, lng: driverLocations.lng, recordedAt: driverLocations.recordedAt })
    .from(driverLocations).where(eq(driverLocations.orderId, row.id)).orderBy(asc(driverLocations.recordedAt), asc(driverLocations.seq));
  return {
    order: order!,
    driver,
    timeline: events.map((r) => toOrderEvent(r.e, r.name)),
    route: route.map((p) => ({ lat: p.lat, lng: p.lng, recordedAt: p.recordedAt.toISOString() })),
  };
}
