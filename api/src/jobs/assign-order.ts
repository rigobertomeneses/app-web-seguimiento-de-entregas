// assign-order: the nearest eligible driver takes a `created` order (docs/flows.md § 2). Idempotent: the state of the
// order decides, so a retry or a duplicate job never assigns twice.
import { eq } from 'drizzle-orm';
import type { Ctx } from '../context.js';
import { orderEvents, orders } from '../db/schema.js';
import { AppError } from '../http/errors.js';
import { assignOrder, listCandidates } from '../orders/service.js';
import { loadOrderRow } from '../orders/views.js';

export interface AssignOrderData { orderId: number }

export type AssignOutcome =
  | { result: 'assigned'; driverId: number }
  | { result: 'skipped'; status: string | null }
  | { result: 'failed' };

export async function runAssignOrder(ctx: Ctx, orderId: number): Promise<AssignOutcome> {
  const order = await loadOrderRow(ctx.db, orderId);
  if (!order || order.status !== 'created') return { result: 'skipped', status: order?.status ?? null };

  const eligible = (await listCandidates(ctx, orderId)).filter((c) => c.eligible);
  for (const c of eligible) {
    try {
      await assignOrder(ctx, orderId, c.driver.id);
      return { result: 'assigned', driverId: c.driver.id };
    } catch (err) {
      // Lost the race for this driver (taken, went offline or ended the shift meanwhile): try the next one.
      if (err instanceof AppError && err.code === 'driver_not_available') continue;
      // Someone assigned or cancelled the order meanwhile: nothing left to do.
      if (err instanceof AppError && err.code === 'invalid_transition') return { result: 'skipped', status: String(err.details?.status ?? '') };
      throw err;
    }
  }
  return (await recordAssignmentFailed(ctx, orderId)) ? { result: 'failed' } : { result: 'skipped', status: null };
}

/**
 * Leaves the order `created` with an `assignment_failed` event and tells dispatch, unless the order changed meanwhile.
 * Also used when the job exhausts its retries (ADR 0002).
 */
export async function recordAssignmentFailed(ctx: Ctx, orderId: number): Promise<boolean> {
  const recorded = await ctx.db.transaction(async (tx) => {
    const [row] = await tx.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId)).for('update');
    if (row?.status !== 'created') return false;
    await tx.insert(orderEvents).values({
      orderId, type: 'assignment_failed', fromStatus: 'created', toStatus: 'created', actorType: 'system',
      actorUserId: null, note: null, createdAt: ctx.now(),
    });
    return true;
  });
  if (recorded) ctx.bus.assignmentFailed(orderId);
  return recorded;
}
