// Order use cases, shared by the REST routes and the queue jobs (ADR 0008). Each state change runs in one transaction:
// lock the order (and the driver when it changes), check the transition table, write the change and its event, commit,
// and only then broadcast through ctx.bus.
import { randomInt, timingSafeEqual } from 'node:crypto';
import {
  MAX_DELIVERY_ATTEMPTS, OFFLINE_AFTER_MS, type Candidate, type CreateOrder, type DriverStatus, type Order,
} from '@faro/contracts';
import { eq, sql } from 'drizzle-orm';
import type { Identity } from '../auth/identity.js';
import type { Ctx } from '../context.js';
import { drivers, orderEvents, orders, trackingTokens } from '../db/schema.js';
import { distanceM } from '../domain/geo.js';
import { toDriver } from '../domain/mappers.js';
import { AppError } from '../http/errors.js';
import { enqueueNotification } from '../jobs/notify.js';
import { issueToken, trackingUrl } from '../tracking/tokens.js';
import {
  TRACKING_TTL_AFTER_FINAL_MS, isFinal, timestampOf, transitions, type ActorType, type OrderAction, type Transition,
} from './states.js';
import { buildTrackingView } from './tracking-view.js';
import { activeOrdersByDriver, driverRows, loadOrderRow, toOrders, type DriverRow, type OrderRow } from './views.js';

type Tx = Parameters<Parameters<Ctx['db']['transaction']>[0]>[0];

export interface Actor { type: ActorType; userId: number | null; driverId: number | null }
export const systemActor: Actor = { type: 'system', userId: null, driverId: null };
export function actorOf(who: Identity): Actor {
  return { type: who.role === 'driver' ? 'driver' : 'dispatcher', userId: who.userId, driverId: who.driverId };
}

export type UnavailableReason = 'off_shift' | 'offline' | 'busy';

/** Why a driver cannot take an order now, or null. Same rule for manual and automatic assignment (docs/flows.md § 2). */
export function unavailableReason(d: DriverRow, now: Date, hasActiveOrder = false): UnavailableReason | null {
  if (!d.onShift) return 'off_shift';
  if (d.status === 'offline' || !d.lastSeenAt || now.getTime() - d.lastSeenAt.getTime() > OFFLINE_AFTER_MS) return 'offline';
  if (d.status === 'busy' || hasActiveOrder) return 'busy';
  return null;
}

/** What to broadcast once the transaction has committed. */
interface Effects {
  order: OrderRow;
  assignedTo?: number;
  unassignedFrom?: number;
  driverStatus?: { id: number; status: DriverStatus; lastSeenAt: Date | null };
}

async function lockOrder(tx: Tx, id: number): Promise<OrderRow> {
  // NO KEY UPDATE, not UPDATE: a batch of positions holds the driver row and then asks for KEY SHARE on the order
  // (foreign key driver_locations.order_id), while a transition holds the order and then locks the driver. With
  // FOR UPDATE both wait on each other (deadlock 40P01, reproduced delivering during an upload); NO KEY UPDATE does
  // not conflict with KEY SHARE and still serialises transitions of the same order.
  const [row] = await tx.select().from(orders).where(eq(orders.id, id)).for('no key update');
  if (!row) throw new AppError('not_found');
  return row;
}

async function lockDriver(tx: Tx, id: number): Promise<DriverRow> {
  const [row] = await tx.select().from(drivers).where(eq(drivers.id, id)).for('update');
  if (!row) throw new AppError('not_found');
  return row;
}

function authorize(t: Transition, order: OrderRow, actor: Actor): void {
  if (!t.actors.includes(actor.type)) throw new AppError('forbidden');
  if (actor.type === 'driver' && (actor.driverId == null || order.driverId !== actor.driverId)) throw new AppError('forbidden');
}

function checkFrom(t: Transition, order: OrderRow): void {
  if (!t.from.includes(order.status as Order['status'])) throw new AppError('invalid_transition', { status: order.status });
}

/** The transition itself, on a locked order inside the caller's transaction. */
async function applyTransition(
  tx: Tx, ctx: Ctx, order: OrderRow, action: OrderAction, actor: Actor,
  opts: { driverId?: number; note?: string | null } = {},
): Promise<Effects> {
  const t = transitions[action];
  checkFrom(t, order);
  const now = ctx.now();
  const effects: Partial<Effects> = {};
  const set: Partial<typeof orders.$inferInsert> = { status: t.to, updatedAt: now };
  const column = timestampOf[t.to];
  if (column) set[column] = now;

  if (t.driver === 'take') {
    const driverId = opts.driverId;
    if (driverId == null) throw new AppError('validation_failed', undefined, { driverId: ['required'] });
    const d = await lockDriver(tx, driverId);
    const reason = unavailableReason(d, now);
    if (reason) throw new AppError('driver_not_available', { reason });
    await tx.update(drivers).set({ status: 'busy' }).where(eq(drivers.id, d.id));
    set.driverId = d.id;
    effects.assignedTo = d.id;
    effects.driverStatus = { id: d.id, status: 'busy', lastSeenAt: d.lastSeenAt };
  } else if (t.driver === 'release' && order.driverId != null) {
    const d = await lockDriver(tx, order.driverId);
    // An offline driver stays offline: the next position or the heartbeat decides their status.
    if (d.status === 'busy') {
      await tx.update(drivers).set({ status: 'available' }).where(eq(drivers.id, d.id));
      effects.driverStatus = { id: d.id, status: 'available', lastSeenAt: d.lastSeenAt };
    }
  }
  if (action === 'unassign') {
    set.driverId = null;
    set.assignedAt = null;
    effects.unassignedFrom = order.driverId ?? undefined;
  }
  if (action === 'fail') set.failureReason = opts.note ?? null;

  const [updated] = await tx.update(orders).set({ ...set, version: sql`${orders.version} + 1` })
    .where(eq(orders.id, order.id)).returning();
  await tx.insert(orderEvents).values({
    orderId: order.id, type: t.event, fromStatus: order.status, toStatus: t.to, actorType: actor.type,
    actorUserId: actor.userId, note: opts.note ?? null, createdAt: now,
  });
  if (isFinal(t.to)) {
    await tx.update(trackingTokens).set({ expiresAt: new Date(now.getTime() + TRACKING_TTL_AFTER_FINAL_MS) })
      .where(eq(trackingTokens.orderId, order.id));
  }
  return { ...effects, order: updated! };
}

function isActiveOrderConflict(err: unknown): boolean {
  for (let e = err as { code?: string; constraint?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code === '23505' && e.constraint === 'orders_one_active_per_driver') return true;
  }
  return false;
}

/** The partial unique index is the last line of defence when two assignments race (ADR 0008). */
async function guardActiveConflict<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isActiveOrderConflict(err)) throw new AppError('driver_not_available', { reason: 'busy' });
    throw err;
  }
}

/** Broadcast after commit. Returns the order as the contract shapes it. */
async function publish(ctx: Ctx, e: Effects): Promise<Order> {
  const [order] = await toOrders(ctx, [e.order]);
  ctx.bus.orderUpdated(order!);
  if (e.assignedTo) ctx.bus.orderAssigned(order!);
  if (e.unassignedFrom) ctx.bus.orderUnassigned(order!, e.unassignedFrom);
  if (e.driverStatus) ctx.bus.driverStatus(e.driverStatus.id, e.driverStatus.status, e.driverStatus.lastSeenAt);
  try {
    const view = await buildTrackingView(ctx, e.order.id);
    if (view) ctx.bus.trackingUpdated(e.order.id, view);
  } catch {
    // The change is committed; a tracking page that missed this event gets the state on its next state:sync.
  }
  await enqueueNotification(ctx, e.order);
  return order!;
}

async function runTransition(
  ctx: Ctx, orderId: number, action: OrderAction, actor: Actor, opts: { driverId?: number; note?: string | null } = {},
): Promise<Order> {
  const effects = await guardActiveConflict(() => ctx.db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    authorize(transitions[action], order, actor);
    return applyTransition(tx, ctx, order, action, actor, opts);
  }));
  return publish(ctx, effects);
}

/** created → assigned. Used by POST /orders/{id}/assign and by the assign-order job (actor = systemActor). */
export function assignOrder(ctx: Ctx, orderId: number, driverId: number, actor: Actor = systemActor): Promise<Order> {
  return runTransition(ctx, orderId, 'assign', actor, { driverId });
}
export const unassignOrder = (ctx: Ctx, orderId: number, actor: Actor) => runTransition(ctx, orderId, 'unassign', actor);
export const cancelOrder = (ctx: Ctx, orderId: number, reason: string, actor: Actor) =>
  runTransition(ctx, orderId, 'cancel', actor, { note: reason });
export const pickupOrder = (ctx: Ctx, orderId: number, actor: Actor) => runTransition(ctx, orderId, 'pickup', actor);
export const startOrder = (ctx: Ctx, orderId: number, actor: Actor) => runTransition(ctx, orderId, 'start', actor);
export const failOrder = (ctx: Ctx, orderId: number, reason: string, actor: Actor) =>
  runTransition(ctx, orderId, 'fail', actor, { note: reason });

const sameCode = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * in_transit → delivered with the recipient's code. A wrong code is counted and recorded in the timeline (committed,
 * so the count survives the error answer); after MAX_DELIVERY_ATTEMPTS the code is locked.
 */
export async function deliverOrder(ctx: Ctx, orderId: number, code: string, actor: Actor): Promise<Order> {
  const r = await ctx.db.transaction(async (tx): Promise<{ effects: Effects } | { attempts: number }> => {
    const order = await lockOrder(tx, orderId);
    const t = transitions.deliver;
    authorize(t, order, actor);
    checkFrom(t, order);
    if (order.deliveryAttempts >= MAX_DELIVERY_ATTEMPTS) throw new AppError('delivery_code_locked');
    if (!sameCode(code, order.deliveryCode)) {
      const now = ctx.now();
      const attempts = order.deliveryAttempts + 1;
      await tx.update(orders).set({ deliveryAttempts: attempts, updatedAt: now }).where(eq(orders.id, order.id));
      await tx.insert(orderEvents).values({
        orderId: order.id, type: 'delivery_code_rejected', fromStatus: order.status, toStatus: order.status,
        actorType: actor.type, actorUserId: actor.userId, note: null, createdAt: now,
      });
      return { attempts };
    }
    return { effects: await applyTransition(tx, ctx, order, 'deliver', actor) };
  });
  if ('attempts' in r) {
    const attemptsLeft = MAX_DELIVERY_ATTEMPTS - r.attempts;
    if (attemptsLeft <= 0) throw new AppError('delivery_code_locked');
    throw new AppError('invalid_delivery_code', { attemptsLeft });
  }
  return publish(ctx, r.effects);
}

/** Serialises code generation between concurrent creations; the number is arbitrary but fixed. */
const ORDER_CODE_LOCK = 7_401_040;
const FIRST_CODE_NUMBER = 1040;

/**
 * POST /orders: the order, its `created` event and its tracking token in one transaction; a manual assignment runs in
 * that same transaction, so an unavailable driver leaves no order behind.
 */
export async function createOrder(ctx: Ctx, input: CreateOrder, actor: Actor): Promise<{ order: Order; trackingUrl: string }> {
  const { effects, token } = await guardActiveConflict(() => ctx.db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${ORDER_CODE_LOCK})`);
    const next = await tx.execute<{ next: number }>(sql`
      select coalesce(max(substring(code from 4)::int), ${FIRST_CODE_NUMBER - 1}) + 1 as next
      from orders where code ~ '^JE-[0-9]+$'`);
    const now = ctx.now();
    const [row] = await tx.insert(orders).values({
      code: `JE-${next.rows[0]!.next}`,
      recipientName: input.recipientName,
      street: input.address.street,
      number: input.address.number,
      area: input.address.area,
      lat: input.address.lat,
      lng: input.address.lng,
      notes: input.address.notes ?? null,
      windowStart: new Date(input.windowStart),
      windowEnd: new Date(input.windowEnd),
      deliveryCode: String(randomInt(0, 10_000)).padStart(4, '0'),
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    }).returning();
    await tx.insert(orderEvents).values({
      orderId: row!.id, type: 'created', toStatus: 'created', actorType: actor.type, actorUserId: actor.userId, createdAt: now,
    });
    const token = await issueToken(tx, row!.id);
    const effects: Effects = input.assignment.mode === 'manual'
      ? await applyTransition(tx, ctx, row!, 'assign', actor, { driverId: input.assignment.driverId })
      : { order: row! };
    return { effects, token };
  }));
  const order = await publish(ctx, effects);
  if (input.assignment.mode === 'auto') {
    try {
      await enqueueAssignment(ctx, order.id);
    } catch {
      // The order exists and stays `created`; the dispatcher can ask for the automatic assignment again.
    }
  }
  return { order, trackingUrl: trackingUrl(ctx, token) };
}

/** Starts the assign-order job; the singleton key keeps two clicks from starting two searches. */
export async function enqueueAssignment(ctx: Ctx, orderId: number): Promise<void> {
  await ctx.boss?.send('assign-order', { orderId }, { singletonKey: String(orderId) });
}

/** POST /orders/{id}/auto-assign: only a `created` order can be searched for. */
export async function requestAutoAssign(ctx: Ctx, orderId: number): Promise<void> {
  const order = await loadOrderRow(ctx.db, orderId);
  if (!order) throw new AppError('not_found');
  checkFrom(transitions.assign, order);
  try {
    await enqueueAssignment(ctx, orderId);
  } catch {
    throw new AppError('service_unavailable');
  }
}

/** A new link for the order; the previous one stops working. A finished order's link keeps its expiry. */
export async function regenerateTrackingLink(ctx: Ctx, orderId: number, actor: Actor): Promise<string> {
  const token = await ctx.db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    const token = await issueToken(tx, order.id);
    const finishedAt = order.deliveredAt ?? order.cancelledAt ?? order.failedAt;
    if (isFinal(order.status) && finishedAt) {
      await tx.update(trackingTokens).set({ expiresAt: new Date(finishedAt.getTime() + TRACKING_TTL_AFTER_FINAL_MS) })
        .where(eq(trackingTokens.orderId, order.id));
    }
    await tx.insert(orderEvents).values({
      orderId: order.id, type: 'tracking_link_regenerated', actorType: actor.type, actorUserId: actor.userId, createdAt: ctx.now(),
    });
    return token;
  });
  return trackingUrl(ctx, token);
}

/**
 * Every driver with distance to the order's destination (straight line, ADR 0004), nearest first; unknown positions
 * last. `eligible` drivers are the ones the assign-order job may take: available, seen recently and with a position.
 */
export async function listCandidates(ctx: Ctx, orderId: number): Promise<Candidate[]> {
  const order = await loadOrderRow(ctx.db, orderId);
  if (!order) throw new AppError('not_found');
  const rows = await driverRows(ctx.db);
  const activeMap = await activeOrdersByDriver(ctx.db);
  const now = ctx.now();
  const candidates: Candidate[] = rows.map(({ drivers: d, users: u }) => {
    const activeOrderId = activeMap.get(d.id) ?? null;
    const hasPosition = d.lastLat != null && d.lastLng != null;
    const reason = unavailableReason(d, now, activeOrderId != null) ?? (hasPosition ? null : 'no_position');
    return {
      driver: toDriver(d, u, activeOrderId),
      distanceM: hasPosition ? Math.round(distanceM({ lat: d.lastLat!, lng: d.lastLng! }, order)) : null,
      eligible: reason == null,
      reason,
    };
  });
  return candidates.sort((a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity) || a.driver.id - b.driver.id);
}
