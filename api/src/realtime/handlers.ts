// OWNER: T7. Client → server events (state:sync, driver:positions, order:watch/unwatch).
import type { Socket } from 'socket.io';
import type { Ctx } from '../context.js';

export function registerHandlers(_ctx: Ctx, _socket: Socket): void {
  // implemented in T7
}
