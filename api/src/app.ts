import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { identityFromPayload } from './auth/identity.js';
import { authRoutes } from './auth/routes.js';
import type { Ctx } from './context.js';
import { errorHandler } from './http/errors.js';
import { healthRoutes } from './http/health.js';
import { orderRoutes } from './orders/routes.js';
import { locationRoutes } from './locations/routes.js';
import { createSocketServer } from './realtime/server.js';

export async function buildApp(ctx: Ctx, opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: false });
  app.setErrorHandler(errorHandler);
  await app.register(cors, { origin: ctx.config.webOrigins });
  await app.register(rateLimit, { global: false });
  await app.register(jwt, {
    secret: ctx.config.JWT_SECRET,
    formatUser: (p) => identityFromPayload(p),
  });
  await app.register(async (api) => {
    await healthRoutes(api, ctx);
    await authRoutes(api, ctx);
    await orderRoutes(api, ctx);
    await locationRoutes(api, ctx);
  }, { prefix: '/api/v1' });
  const io = createSocketServer(app, ctx);
  ctx.bus.attach(io);
  app.addHook('onClose', async () => { await io.close(); });
  return app;
}
