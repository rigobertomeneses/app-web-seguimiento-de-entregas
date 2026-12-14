// Order routes of docs/api.md: /drivers, /orders, /orders/{id}/..., /tracking/{token}. Status changes go through
// service.ts; handlers only parse, check the role and shape the answer.
import {
  AssignRequest, CreateOrder, DeliverRequest, ListOrdersQuery, ReasonRequest, type Order, type Page,
} from '@faro/contracts';
import { and, asc, count, eq, gte, inArray, lt, type SQL } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth/identity.js';
import type { Ctx } from '../context.js';
import { orders } from '../db/schema.js';
import { AppError, parse } from '../http/errors.js';
import { resolveToken } from '../tracking/tokens.js';
import {
  actorOf, assignOrder, cancelOrder, createOrder, deliverOrder, failOrder, listCandidates, pickupOrder,
  regenerateTrackingLink, requestAutoAssign, startOrder, unassignOrder,
} from './service.js';
import { buildTrackingView } from './tracking-view.js';
import { loadDrivers, loadOrderDetail, loadOrderRow, toOrders } from './views.js';

const IdParams = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });
const TokenParams = z.object({ token: z.string() });
/** Buenos Aires has no daylight saving time: a calendar day there is [00:00−03:00, +24 h). */
const LOCAL_OFFSET = '-03:00';

/** A malformed id cannot name an order: same answer as an unknown one. */
function idOf(req: FastifyRequest): number {
  const r = IdParams.safeParse(req.params);
  if (!r.success) throw new AppError('not_found');
  return r.data.id;
}

export async function orderRoutes(app: FastifyInstance, ctx: Ctx): Promise<void> {
  const staff = { preHandler: requireRole('dispatcher') };
  const driver = { preHandler: requireRole('driver') };

  app.get('/drivers', staff, async () => loadDrivers(ctx));

  app.get('/orders', { preHandler: requireRole('dispatcher', 'driver') }, async (req): Promise<Page<Order>> => {
    const q = parse(ListOrdersQuery, req.query);
    const where: (SQL | undefined)[] = [];
    if (req.user.role === 'driver') {
      if (req.user.driverId == null) return { items: [], page: q.page, pageSize: q.pageSize, total: 0 };
      where.push(eq(orders.driverId, req.user.driverId));
    }
    if (q.status?.length) where.push(inArray(orders.status, q.status));
    if (q.date) {
      const from = new Date(`${q.date}T00:00:00${LOCAL_OFFSET}`);
      where.push(gte(orders.windowStart, from), lt(orders.windowStart, new Date(from.getTime() + 24 * 3_600_000)));
    }
    const filter = and(...where);
    const [{ total } = { total: 0 }] = await ctx.db.select({ total: count() }).from(orders).where(filter);
    const rows = await ctx.db.select().from(orders).where(filter)
      .orderBy(asc(orders.windowStart), asc(orders.id)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
    return { items: await toOrders(ctx, rows), page: q.page, pageSize: q.pageSize, total };
  });

  app.post('/orders', staff, async (req, reply) => {
    const body = parse(CreateOrder, req.body);
    const { order, trackingUrl } = await createOrder(ctx, body, actorOf(req.user));
    return reply.status(201).send({ ...order, trackingUrl });
  });

  app.get('/orders/:id', { preHandler: requireRole('dispatcher', 'driver') }, async (req) => {
    const row = await loadOrderRow(ctx.db, idOf(req));
    if (!row) throw new AppError('not_found');
    if (req.user.role === 'driver' && row.driverId !== req.user.driverId) throw new AppError('forbidden');
    return loadOrderDetail(ctx, row);
  });

  app.get('/orders/:id/candidates', staff, async (req) => listCandidates(ctx, idOf(req)));

  app.post('/orders/:id/assign', staff, async (req) => {
    const { driverId } = parse(AssignRequest, req.body);
    return assignOrder(ctx, idOf(req), driverId, actorOf(req.user));
  });

  app.post('/orders/:id/auto-assign', staff, async (req, reply) => {
    await requestAutoAssign(ctx, idOf(req));
    return reply.status(202).send({ status: 'searching' });
  });

  app.post('/orders/:id/unassign', staff, async (req) => unassignOrder(ctx, idOf(req), actorOf(req.user)));

  app.post('/orders/:id/tracking-link', staff, async (req) => ({
    trackingUrl: await regenerateTrackingLink(ctx, idOf(req), actorOf(req.user)),
  }));

  app.post('/orders/:id/cancel', staff, async (req) => {
    const { reason } = parse(ReasonRequest, req.body);
    return cancelOrder(ctx, idOf(req), reason, actorOf(req.user));
  });

  app.post('/orders/:id/pickup', driver, async (req) => pickupOrder(ctx, idOf(req), actorOf(req.user)));
  app.post('/orders/:id/start', driver, async (req) => startOrder(ctx, idOf(req), actorOf(req.user)));

  app.post('/orders/:id/deliver', driver, async (req) => {
    const { code } = parse(DeliverRequest, req.body);
    return deliverOrder(ctx, idOf(req), code, actorOf(req.user));
  });

  app.post('/orders/:id/fail', { preHandler: requireRole('dispatcher', 'driver') }, async (req) => {
    const { reason } = parse(ReasonRequest, req.body);
    return failOrder(ctx, idOf(req), reason, actorOf(req.user));
  });

  // Public: no login, rate limited, and the same 404 for malformed, unknown and expired tokens (ADR 0009).
  app.get('/tracking/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { token } = TokenParams.parse(req.params);
    const orderId = await resolveToken(ctx, token);
    const view = orderId ? await buildTrackingView(ctx, orderId) : null;
    if (!view) throw new AppError('tracking_not_found');
    return view;
  });
}
