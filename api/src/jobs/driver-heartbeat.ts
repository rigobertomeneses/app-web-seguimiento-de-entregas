// driver-heartbeat: an on-shift driver silent for more than OFFLINE_AFTER_MS goes `offline` (docs/flows.md § 6). The
// active order stays assigned; a position or a reconnection brings the driver back (locations/service.ts).
import { OFFLINE_AFTER_MS } from '@faro/contracts';
import { and, eq, inArray, isNull, lt, ne, or } from 'drizzle-orm';
import type { Ctx } from '../context.js';
import { drivers } from '../db/schema.js';

/** Returns the ids that went offline. */
export async function runDriverHeartbeat(ctx: Ctx): Promise<number[]> {
  const cutoff = new Date(ctx.now().getTime() - OFFLINE_AFTER_MS);
  const stale = await ctx.db.transaction(async (tx) => {
    // A row locked by a position batch belongs to a driver who is alive right now: skip it, never wait for it.
    const rows = await tx.select({ id: drivers.id, lastSeenAt: drivers.lastSeenAt }).from(drivers)
      .where(and(
        eq(drivers.onShift, true), ne(drivers.status, 'offline'),
        or(isNull(drivers.lastSeenAt), lt(drivers.lastSeenAt, cutoff)),
      ))
      .for('update', { skipLocked: true });
    if (rows.length > 0) await tx.update(drivers).set({ status: 'offline' }).where(inArray(drivers.id, rows.map((r) => r.id)));
    return rows;
  });
  for (const d of stale) ctx.bus.driverStatus(d.id, 'offline', d.lastSeenAt);
  return stale.map((d) => d.id);
}
