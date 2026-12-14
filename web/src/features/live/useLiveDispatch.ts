'use client';
// Socket.IO connection of the dispatch panel. On every `connect` it asks `state:sync` and replaces the state with
// the answer; while disconnected the last data stays on screen, stale (docs/flows.md § 5).
import type { ClientToServerEvents, ServerToClientEvents, SyncAnswer } from '@faro/contracts';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { initialLiveState, liveReducer, type LiveAction } from './state';
import { LatencyWindow } from './latency';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const SYNC_TIMEOUT_MS = 8_000;

interface Options {
  token: string | null;
  locale: string;
  /** The handshake was refused with `unauthenticated`: the token expired. */
  onUnauthorized: () => void;
}

export function useLiveDispatch({ token, locale, onUnauthorized }: Options) {
  const [state, dispatch] = useReducer(liveReducer, initialLiveState);
  const [p95, setP95] = useState<number | null>(null);
  const socketRef = useRef<ClientSocket | null>(null);
  const latency = useRef(new LatencyWindow());
  const unauthorized = useRef(onUnauthorized);
  useEffect(() => {
    unauthorized.current = onUnauthorized;
  }, [onUnauthorized]);

  const sync = useCallback(() => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    socket.timeout(SYNC_TIMEOUT_MS).emit('state:sync', {}, (err: Error | null, ack) => {
      if (err) return dispatch({ type: 'sync_failed', code: 'sync_timeout' });
      if (!ack.ok) {
        if (ack.code === 'unauthenticated') unauthorized.current();
        return dispatch({ type: 'sync_failed', code: ack.code });
      }
      const answer = ack as SyncAnswer;
      if (!('drivers' in answer)) return dispatch({ type: 'sync_failed', code: 'unexpected_response' });
      dispatch({ type: 'sync', drivers: answer.drivers, orders: answer.orders });
      // `state:sync` lists open orders only; the day's finished ones come by REST so «Terminados» survives a reload.
      api.finishedToday(locale).then((page) => dispatch({ type: 'finished_loaded', orders: page.items }), () => {});
    });
  }, [locale]);

  useEffect(() => {
    if (!token) return;
    const socket: ClientSocket = io(API_URL, {
      auth: { token },
      transports: ['websocket'],
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 8_000,
    });
    socketRef.current = socket;
    const send = (a: LiveAction) => dispatch(a);
    send({ type: 'connecting' });

    socket.on('connect', () => {
      send({ type: 'connected' });
      sync();
    });
    socket.on('disconnect', () => send({ type: 'disconnected' }));
    socket.on('connect_error', (err) => {
      if (err.message === 'unauthenticated') {
        socket.disconnect();
        unauthorized.current();
        return;
      }
      send({ type: 'disconnected' });
    });
    socket.io.on('reconnect_attempt', (attempt) => send({ type: 'reconnect_attempt', attempt }));

    socket.on('driver:moved', (p) => {
      latency.current.add(Date.now() - Date.parse(p.recordedAt));
      send({ type: 'driver_moved', payload: p });
    });
    socket.on('driver:status', (p) => send({ type: 'driver_status', payload: p }));
    socket.on('order:updated', (o) => send({ type: 'order_updated', order: o }));
    socket.on('assignment:failed', (p) => send({ type: 'assignment_failed', orderId: p.orderId }));

    const tick = window.setInterval(() => setP95(latency.current.p95()), 2_000);
    return () => {
      window.clearInterval(tick);
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token, sync]);

  /** «Reintentar»: ask the sync again, or reconnect if the socket is down. */
  const retry = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) return;
    if (socket.connected) sync();
    else socket.connect();
  }, [sync]);

  return { state, dispatch, retry, p95 };
}
