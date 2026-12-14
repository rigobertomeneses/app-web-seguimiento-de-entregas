// notify: simulated customer notices (docs/database.md § notifications). Nothing is sent; a row is written. The payload
// carries the order code and status only: never the tracking link or its token, which would grant access to the page.
import { and, eq, sql } from 'drizzle-orm';
import type { Ctx } from '../context.js';
import { notifications, orders } from '../db/schema.js';
import { QUEUES } from './queues.js';

const templates: Record<string, string> = {
  assigned: 'order_assigned',
  in_transit: 'order_in_transit',
  delivered: 'order_delivered',
  failed: 'order_failed',
};

export interface NotifyData { orderId: number; status: string; at: string }

/** Called after the commit of a status change; a status without a template is ignored. Never throws. */
export async function enqueueNotification(ctx: Ctx, order: { id: number; status: string; updatedAt: Date }): Promise<void> {
  if (!ctx.boss || !templates[order.status]) return;
  const data: NotifyData = { orderId: order.id, status: order.status, at: order.updatedAt.toISOString() };
  try {
    await ctx.boss.send(QUEUES.notify, data, { singletonKey: `${order.id}:${order.status}:${data.at}` });
  } catch {
    // The status change is committed; a lost simulated notice is not worth failing the request.
  }
}

export const recipientAddress = (code: string) => `recipient+${code.toLowerCase()}@example.com`;

/** Writes the notice once per (order, status change): a retried job finds the row and stops. */
export async function runNotify(ctx: Ctx, data: NotifyData): Promise<boolean> {
  const template = templates[data.status];
  if (!template) return false;
  const [order] = await ctx.db.select({ code: orders.code }).from(orders).where(eq(orders.id, data.orderId));
  if (!order) return false;
  const [seen] = await ctx.db.select({ id: notifications.id }).from(notifications).where(and(
    eq(notifications.orderId, data.orderId), eq(notifications.template, template), sql`${notifications.payload}->>'at' = ${data.at}`,
  ));
  if (seen) return false;
  await ctx.db.insert(notifications).values({
    orderId: data.orderId, channel: 'email', toAddress: recipientAddress(order.code), template,
    payload: { orderCode: order.code, status: data.status, at: data.at }, createdAt: ctx.now(),
  });
  return true;
}
