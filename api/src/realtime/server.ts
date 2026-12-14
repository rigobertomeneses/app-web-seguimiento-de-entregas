// Socket.IO on the API's HTTP server (ADR 0001). The server decides the rooms from the identity, on every
// connection: a reconnected socket has a new id and none of its old rooms (measured in the F0 spike, ADR 0007).
import { rooms } from '@faro/contracts';
import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { identityFromPayload } from '../auth/identity.js';
import type { Ctx } from '../context.js';
import { resolveToken } from '../tracking/tokens.js';
import type { Io } from './bus.js';
import { registerHandlers } from './handlers.js';

export function createSocketServer(app: FastifyInstance, ctx: Ctx): Io {
  const io: Io = new Server(app.server, { cors: { origin: ctx.config.webOrigins }, serveClient: false });

  io.use(async (socket, next) => {
    const auth = socket.handshake.auth as { token?: unknown; trackingToken?: unknown };
    try {
      if (typeof auth.token === 'string') {
        const who = identityFromPayload(app.jwt.verify(auth.token));
        socket.data = {
          kind: who.role === 'driver' ? 'driver' : 'staff', userId: who.userId, driverId: who.driverId, orderId: null,
        };
        return next();
      }
      if (typeof auth.trackingToken === 'string') {
        const orderId = await resolveToken(ctx, auth.trackingToken);
        if (!orderId) return next(new Error('tracking_not_found'));
        socket.data = { kind: 'tracking', userId: null, driverId: null, orderId };
        return next();
      }
    } catch {
      // fall through
    }
    next(new Error('unauthenticated'));
  });

  io.on('connection', (socket) => {
    const d = socket.data;
    if (d.kind === 'staff') void socket.join(rooms.dispatch);
    if (d.kind === 'driver' && d.driverId) void socket.join(rooms.driver(d.driverId));
    if (d.kind === 'tracking' && d.orderId) void socket.join(rooms.order(d.orderId));
    registerHandlers(ctx, socket);
  });

  return io;
}
