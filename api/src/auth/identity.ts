import type { Role } from '@faro/contracts';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../http/errors.js';

export interface Identity { userId: number; role: Role; driverId: number | null; name: string }

declare module '@fastify/jwt' {
  interface FastifyJWT { payload: { sub: string; role: Role; driverId: number | null; name: string }; user: Identity }
}

export function identityFromPayload(p: { sub: string; role: Role; driverId: number | null; name: string }): Identity {
  return { userId: Number(p.sub), role: p.role, driverId: p.driverId, name: p.name };
}

/** preHandler: valid Bearer token, and one of the roles when given. admin can do whatever a dispatcher can. */
export function requireRole(...allowed: Role[]) {
  return async (req: FastifyRequest) => {
    try {
      await req.jwtVerify();
    } catch {
      throw new AppError('unauthenticated');
    }
    const role = req.user.role;
    const ok = allowed.length === 0 || allowed.includes(role) || (role === 'admin' && allowed.includes('dispatcher'));
    if (!ok) throw new AppError('forbidden');
  };
}
