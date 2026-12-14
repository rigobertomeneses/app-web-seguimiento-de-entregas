import { LoginRequest, type LoginResponse } from '@faro/contracts';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import { drivers, orders, users } from '../db/schema.js';
import { toDriver } from '../domain/mappers.js';
import { AppError, parse } from '../http/errors.js';
import { requireRole } from './identity.js';
import { DUMMY_HASH, verifyPassword } from './passwords.js';
import { and, inArray } from 'drizzle-orm';

export async function loadDriverForUser(ctx: Ctx, userId: number) {
  const [row] = await ctx.db.select().from(drivers).innerJoin(users, eq(users.id, drivers.userId)).where(eq(drivers.userId, userId));
  if (!row) return null;
  const [active] = await ctx.db.select({ id: orders.id }).from(orders)
    .where(and(eq(orders.driverId, row.drivers.id), inArray(orders.status, ['assigned', 'picked_up', 'in_transit'])));
  return toDriver(row.drivers, row.users, active?.id ?? null);
}

export async function authRoutes(app: FastifyInstance, ctx: Ctx) {
  app.post('/auth/login', {
    config: { rateLimit: { max: 5, timeWindow: '1 minute', hook: 'preHandler', keyGenerator: (req) => `${req.ip}|${String((req.body as { email?: string } | undefined)?.email ?? '').toLowerCase()}` } },
  }, async (req): Promise<LoginResponse> => {
    const body = parse(LoginRequest, req.body);
    const [user] = await ctx.db.select().from(users).where(eq(users.email, body.email.toLowerCase()));
    const ok = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new AppError('invalid_credentials');
    const driver = user.role === 'driver' ? await loadDriverForUser(ctx, user.id) : null;
    const minutes = ctx.config.JWT_ACCESS_MINUTES;
    const accessToken = app.jwt.sign(
      { sub: String(user.id), role: user.role as LoginResponse['user']['role'], driverId: driver?.id ?? null, name: user.name },
      { expiresIn: `${minutes}m` },
    );
    return {
      accessToken,
      expiresAt: new Date(ctx.now().getTime() + minutes * 60_000).toISOString(),
      user: { id: user.id, email: user.email, name: user.name, role: user.role as LoginResponse['user']['role'] },
      driver,
    };
  });

  app.get('/auth/me', { preHandler: requireRole() }, async (req) => {
    const [user] = await ctx.db.select().from(users).where(eq(users.id, req.user.userId));
    if (!user) throw new AppError('unauthenticated');
    const driver = user.role === 'driver' ? await loadDriverForUser(ctx, user.id) : null;
    return { user: { id: user.id, email: user.email, name: user.name, role: user.role }, driver };
  });
}
