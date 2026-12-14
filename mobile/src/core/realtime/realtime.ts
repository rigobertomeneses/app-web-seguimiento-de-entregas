// Socket.IO client of the driver app (docs/api.md § Real time, flows §1 and §5). On every `connect` it asks for the
// current state with state:sync and replaces its own with the answer; only then does it hand over to the outbox.
import type { Ack, ClientToServerEvents, Order, PositionsAck, Position, ServerToClientEvents, SyncAnswer } from '@faro/contracts';
import { io, type Socket } from 'socket.io-client';
import { API_ORIGIN, REQUEST_TIMEOUT_MS, REST_FALLBACK_AFTER_MS } from '../config';
import { BatchRejected, TransportNotReady } from '../positions/sender';

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type DriverSync = Extract<SyncAnswer, { lastSeq: number }>;

export interface RealtimeHooks {
  onStatus: (status: 'connecting' | 'online' | 'offline') => void;
  onSynced: (answer: DriverSync) => void;
  onOrder: (order: Order) => void;
  onOrderRemoved: (order: Order) => void;
  onUnauthenticated: () => void;
}

const SYNC_RETRY_MS = 5_000;

export class RealtimeClient {
  private socket: AppSocket | null = null;
  private synced = false;
  private disconnectedSince: number | null = null;
  private syncRetry: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly hooks: RealtimeHooks) {}

  connect(token: string): void {
    this.disconnect();
    this.disconnectedSince = Date.now();
    const socket: AppSocket = io(API_ORIGIN, {
      auth: { token },
      transports: ['websocket'],
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 5_000,
    });
    this.socket = socket;
    this.hooks.onStatus('connecting');

    socket.on('connect', () => {
      this.disconnectedSince = null;
      this.hooks.onStatus('online');
      void this.sync(socket);
    });
    socket.on('disconnect', () => {
      this.synced = false;
      this.disconnectedSince ??= Date.now();
      this.hooks.onStatus('offline');
    });
    socket.on('connect_error', (err) => {
      this.synced = false;
      this.disconnectedSince ??= Date.now();
      if (err.message === 'unauthenticated') {
        this.hooks.onUnauthenticated();
        return;
      }
      this.hooks.onStatus('offline');
    });
    socket.io.on('reconnect_attempt', () => this.hooks.onStatus('connecting'));

    socket.on('order:updated', (o) => this.hooks.onOrder(o));
    socket.on('order:assigned', (o) => this.hooks.onOrder(o));
    socket.on('order:unassigned', (o) => this.hooks.onOrderRemoved(o));
  }

  disconnect(): void {
    if (this.syncRetry) clearTimeout(this.syncRetry);
    this.syncRetry = null;
    this.socket?.removeAllListeners();
    this.socket?.io.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.synced = false;
  }

  /** Asks for the current state; retried while the socket stays connected and the answer does not arrive. */
  private async sync(socket: AppSocket): Promise<void> {
    if (this.syncRetry) clearTimeout(this.syncRetry);
    this.syncRetry = null;
    let answer: Ack<SyncAnswer> | null;
    try {
      answer = await socket.timeout(REQUEST_TIMEOUT_MS).emitWithAck('state:sync', {});
    } catch {
      answer = null; // no ack in time
    }
    if (socket !== this.socket || !socket.connected) return;
    if (answer?.ok && 'lastSeq' in answer) {
      this.synced = true;
      this.hooks.onSynced(answer);
      return;
    }
    this.syncRetry = setTimeout(() => {
      if (socket === this.socket && socket.connected) void this.sync(socket);
    }, SYNC_RETRY_MS);
  }

  /**
   * Sends a batch: through the socket once it is connected and synced; through `POST /me/positions` only if the
   * socket has been down for a while (REST_FALLBACK_AFTER_MS). Right after a reconnection the socket goes first.
   */
  async sendPositions(positions: Position[], rest: (p: Position[]) => Promise<PositionsAck>): Promise<PositionsAck> {
    const socket = this.socket;
    if (socket?.connected && this.synced) {
      let ack: Ack<PositionsAck>;
      try {
        ack = await socket.timeout(REQUEST_TIMEOUT_MS).emitWithAck('driver:positions', { positions });
      } catch (err) {
        // No ack in time on a socket that still looks connected: the network died under it and Socket.IO would only
        // notice at the next ping timeout. Closing the transport makes it reconnect now (state:sync, then the queue).
        if (socket === this.socket && socket.connected) socket.io.engine?.close();
        throw err;
      }
      if (!ack.ok) throw new BatchRejected(ack.code);
      return ack;
    }
    if (socket?.connected || this.disconnectedSince === null || Date.now() - this.disconnectedSince < REST_FALLBACK_AFTER_MS) {
      throw new TransportNotReady();
    }
    return rest(positions);
  }
}
