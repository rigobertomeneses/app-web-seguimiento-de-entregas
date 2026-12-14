// POST /me/shift and POST /me/positions (REST fallback of driver:positions, same use case and answer).
import { PositionsBatch, ShiftRequest, type Driver, type PositionsAck } from '@faro/contracts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { loadDriverForUser } from '../auth/routes.js';
import { requireRole } from '../auth/identity.js';
import type { Ctx } from '../context.js';
import { AppError, parse } from '../http/errors.js';
import { ingestPositions, setShift } from './service.js';

function driverIdOf(req: FastifyRequest): number {
  if (!req.user.driverId) throw new AppError('forbidden');
  return req.user.driverId;
}

export async function locationRoutes(app: FastifyInstance, ctx: Ctx): Promise<void> {
  app.post('/me/shift', { preHandler: requireRole('driver') }, async (req): Promise<Driver> => {
    const body = parse(ShiftRequest, req.body);
    await setShift(ctx, driverIdOf(req), body.onShift);
    const driver = await loadDriverForUser(ctx, req.user.userId);
    if (!driver) throw new AppError('not_found');
    return driver;
  });

  app.post('/me/positions', { preHandler: requireRole('driver') }, async (req): Promise<PositionsAck> => {
    const body = parse(PositionsBatch, req.body);
    return ingestPositions(ctx, driverIdOf(req), body.positions);
  });
}
