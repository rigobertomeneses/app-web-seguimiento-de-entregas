// OWNER: T5. Order routes of docs/api.md: /orders, /drivers, /orders/{id}/..., /tracking/{token}.
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';

export async function orderRoutes(_app: FastifyInstance, _ctx: Ctx): Promise<void> {}
