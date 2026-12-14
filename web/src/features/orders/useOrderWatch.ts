'use client';
// `order:watch` while a detail is open, `order:unwatch` when it closes (docs/api.md § Real time). The server joins the
// socket to `order:{id}`, so the detail hears `tracking:updated` on every state change of that order.
//
// The dispatch screen's socket lives inside useLiveDispatch and is not reachable from the detail slot, so the detail
// opens its own staff connection (same token, same rules). A reconnected socket loses its rooms: the watch is sent
// again on every `connect`.
import type { ClientToServerEvents, ServerToClientEvents } from '@faro/contracts';
import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL } from '@/lib/config';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
const ACK_TIMEOUT_MS = 8_000;

export function useOrderWatch(orderId: number, token: string | null, onChange: () => void): void {
  const changed = useRef(onChange);
  useEffect(() => {
    changed.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!token) return;
    const socket: ClientSocket = io(API_URL, {
      auth: { token },
      transports: ['websocket'],
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 8_000,
    });
    let watching = false;
    let connections = 0;
    socket.on('connect', () => {
      const again = connections++ > 0;
      socket.timeout(ACK_TIMEOUT_MS).emit('order:watch', { orderId }, (err: Error | null, ack) => {
        watching = !err && ack.ok;
        // Events sent while disconnected are lost: after a reconnection, reload once the room is joined again.
        if (watching && again) changed.current();
      });
    });
    socket.on('tracking:updated', () => changed.current());
    socket.on('connect_error', (err) => {
      if (err.message === 'unauthenticated') socket.disconnect();
    });

    return () => {
      socket.removeAllListeners();
      if (socket.connected && watching) {
        // Leave the room, then close; if the ack never comes, close anyway.
        const close = window.setTimeout(() => socket.disconnect(), 1_000);
        socket.emit('order:unwatch', { orderId }, () => {
          window.clearTimeout(close);
          socket.disconnect();
        });
      } else {
        socket.disconnect();
      }
    };
  }, [orderId, token]);
}
