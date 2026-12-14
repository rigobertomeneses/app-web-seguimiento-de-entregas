import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';

export async function healthRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/health', async (_req, reply) => {
    let db: 'ok' | 'down' = 'ok';
    try {
      await ctx.db.execute(sql`select 1`);
    } catch {
      db = 'down';
    }
    const queue: 'ok' | 'down' | 'disabled' = ctx.boss ? (db === 'ok' ? 'ok' : 'down') : 'disabled';
    const status = db === 'ok' && queue !== 'down' ? 'ok' : 'down';
    return reply.status(status === 'ok' ? 200 : 503).send({ status, db, queue });
  });
}
