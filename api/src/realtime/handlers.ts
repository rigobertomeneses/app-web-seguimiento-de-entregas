// Client → server events (docs/api.md § Real time). Every payload is parsed with Zod and every handler answers
// through its ack, including on failure: a client waiting on an ack must never hang.
import { OrderWatchRequest, PositionsBatch, SyncRequest, rooms, type Ack, type ClientToServerEvents, type ErrorCode, type ServerToClientEvents } from '@faro/contracts';
import { eq } from 'drizzle-orm';
import type { Socket } from 'socket.io';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { orders } from '../db/schema.js';
import { AppError } from '../http/errors.js';
import { ingestPositions, loadDrivers, loadOpenOrders, markSeen } from '../locations/service.js';
import { buildTrackingView } from '../orders/tracking-view.js';
import type { SocketData } from './bus.js';

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

class AckError extends Error {
  constructor(public code: ErrorCode) { super(code); }
}

function parsePayload<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new AckError('validation_failed');
  return r.data;
}

/** Wraps a handler: finds the ack (last argument), runs the handler and always answers. */
function handle(socket: AppSocket, event: keyof ClientToServerEvents, run: (payload: unknown) => Promise<object>) {
  socket.on(event, async (...args: unknown[]) => {
    const ack = args.at(-1);
    if (typeof ack !== 'function') return; // without an ack there is nobody to answer; the contract requires one
    const payload = args.length > 1 ? args[0] : undefined;
    let answer: Ack<object>;
    try {
      answer = { ok: true, ...(await run(payload)) };
    } catch (err) {
      const code: ErrorCode = err instanceof AckError || err instanceof AppError ? err.code : 'internal_error';
      if (code === 'internal_error') console.error(`socket ${event} failed`, err);
      answer = { ok: false, code };
    }
    try {
      ack(answer);
    } catch {
      // the client went away while we were answering
    }
  });
}

export function registerHandlers(ctx: Ctx, socket: AppSocket): void {
  const d = socket.data;

  handle(socket, 'state:sync', async (payload) => {
    parsePayload(SyncRequest, payload);
    if (d.kind === 'staff') {
      const [drivers, open] = await Promise.all([loadDrivers(ctx), loadOpenOrders(ctx)]);
      return { drivers: drivers.map((r) => r.driver), orders: open };
    }
    if (d.kind === 'driver' && d.driverId) {
      await markSeen(ctx, d.driverId);
      const [[mine], open] = await Promise.all([loadDrivers(ctx, d.driverId), loadOpenOrders(ctx, d.driverId)]);
      if (!mine) throw new AckError('not_found');
      return { driver: mine.driver, orders: open, lastSeq: mine.lastSeq };
    }
    if (d.kind === 'tracking' && d.orderId) {
      const tracking = await buildTrackingView(ctx, d.orderId);
      if (!tracking) throw new AckError('tracking_not_found');
      return { tracking };
    }
    throw new AckError('forbidden');
  });

  handle(socket, 'driver:positions', async (payload) => {
    if (d.kind !== 'driver' || !d.driverId) throw new AckError('forbidden');
    const batch = parsePayload(PositionsBatch, payload);
    return ingestPositions(ctx, d.driverId, batch.positions);
  });

  handle(socket, 'order:watch', async (payload) => {
    if (d.kind !== 'staff') throw new AckError('forbidden');
    const { orderId } = parsePayload(OrderWatchRequest, payload);
    const [row] = await ctx.db.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId));
    if (!row) throw new AckError('not_found');
    await socket.join(rooms.order(orderId));
    return {};
  });

  handle(socket, 'order:unwatch', async (payload) => {
    if (d.kind !== 'staff') throw new AckError('forbidden');
    const { orderId } = parsePayload(OrderWatchRequest, payload);
    await socket.leave(rooms.order(orderId));
    return {};
  });
}
