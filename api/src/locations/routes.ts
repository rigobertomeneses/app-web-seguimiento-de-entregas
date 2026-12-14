// OWNER: T7. POST /me/shift and POST /me/positions (REST fallback of driver:positions).
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';

export async function locationRoutes(_app: FastifyInstance, _ctx: Ctx): Promise<void> {}
