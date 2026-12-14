// One simulated driver, talking to the API exactly as the app does (docs/flows.md §1, §3–§5): REST login and shift,
// Socket.IO with `auth: { token }`, `state:sync` on every connect, numbered positions from an outbox, and state
// changes through the same endpoints. Nothing here is visible to the API as different from a phone.
import {
  activeOrderStatuses, type ApiError, type ClientToServerEvents, type LatLng, type LoginResponse, type Order,
  type OrderStatus, type Position, type ServerToClientEvents, type Vehicle,
} from '@faro/contracts';
import type { WriteStream } from 'node:fs';
import { io, type Socket } from 'socket.io-client';
import { distanceM } from '../domain/geo.js';
import { step, ARRIVED_WITHIN_M } from './mover.js';
import { isDropping, type SimOptions } from './options.js';
import { Outbox } from './outbox.js';
import { pointAt, project, speedMpsOf, type Path, type RouteFeature } from './routes.js';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

/** A route counts as the order's when it ends this close to the destination (OSRM snaps points to the street). */
const ROUTE_END_WITHIN_M = 60;
/** Farther than this from a route, taking it would make the marker jump: the driver stays put instead. */
const ROUTE_START_WITHIN_M = 150;
/** Pause at the depot or at the door between two state changes. */
const HOLD_MS = 2_000;
const ACK_TIMEOUT_MS = 10_000;

export interface SimRoute { feature: RouteFeature; path: Path }

export interface SimShared {
  options: SimOptions;
  routes: SimRoute[];
  depot: LatLng;
  password: string;
  /** The simulator is a development tool: it reads the code the recipient would read out at the door. */
  deliveryCode: (orderId: number) => Promise<string | null>;
  latency: WriteStream | null;
  log: (line: string) => void;
}

class RequestError extends Error {
  constructor(readonly status: number, readonly code: string) { super(`${status} ${code}`); }
}

interface ActiveOrder { id: number; code: string; status: OrderStatus; destination: LatLng }

export class SimDriver {
  driverId = 0;
  vehicle: Vehicle = 'moto';
  onShift = false;
  activeOrderId: number | null = null;
  readonly stats = { sent: 0, accepted: 0, duplicates: 0, reconnects: 0 };
  private token = '';
  private socket: Client | null = null;
  private readonly outbox = new Outbox();
  private synced = false;
  private stopped = false;
  private dropping = false;
  private inflight = false;
  private acting = false;
  private holdUntil = 0;
  private lastTick = 0;
  private position: LatLng;
  private order: ActiveOrder | null = null;
  private path: Path | null = null;
  private along = 0;
  private arrived = false;

  constructor(readonly key: string, private readonly email: string, private readonly shared: SimShared) {
    this.position = shared.depot;
  }

  private log(line: string): void {
    this.shared.log(`${this.key} ${line}`);
  }

  async login(): Promise<void> {
    const res = await fetch(`${this.shared.options.apiUrl}/api/v1/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: this.email, password: this.shared.password }),
    });
    if (!res.ok) throw new RequestError(res.status, ((await res.json().catch(() => ({}))) as Partial<ApiError>).code ?? 'unknown');
    const body = (await res.json()) as LoginResponse;
    if (!body.driver) throw new Error(`${this.email} is not a driver`);
    this.token = body.accessToken;
    this.driverId = body.driver.id;
    this.vehicle = body.driver.vehicle;
    this.onShift = body.driver.onShift;
    this.activeOrderId = body.driver.activeOrderId;
    if (body.driver.position) this.position = body.driver.position;
    if (this.socket) this.socket.auth = { token: this.token };
  }

  /** REST call with the access token; an expired token is renewed once, as the app would send the user to log in. */
  private async request<T>(method: 'POST', path: string, body: object = {}, retry = true): Promise<T> {
    const res = await fetch(`${this.shared.options.apiUrl}/api/v1${path}`, {
      method, headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` }, body: JSON.stringify(body),
    });
    if (res.status === 401 && retry) {
      await this.login();
      return this.request(method, path, body, false);
    }
    if (!res.ok) throw new RequestError(res.status, ((await res.json().catch(() => ({}))) as Partial<ApiError>).code ?? 'unknown');
    return (await res.json()) as T;
  }

  async setShift(onShift: boolean): Promise<void> {
    await this.request('POST', '/me/shift', { onShift });
    this.onShift = onShift;
  }

  connect(): void {
    const socket: Client = io(this.shared.options.apiUrl, { auth: { token: this.token }, transports: ['websocket'] });
    this.socket = socket;
    socket.on('connect', () => { void this.sync(); });
    socket.on('disconnect', () => { if (!this.stopped && !this.dropping) this.stats.reconnects++; });
    socket.on('connect_error', (err) => {
      // A handshake refused by the server is not retried by socket.io-client: log in again and reconnect by hand.
      if (socket.active || this.stopped) return;
      void (async () => {
        try {
          if (err.message === 'unauthenticated') await this.login();
        } catch (e) {
          this.log(`login failed: ${String(e)}`);
        }
        setTimeout(() => { if (!this.stopped && !this.dropping) socket.connect(); }, 1_000);
      })();
    });
    socket.on('order:assigned', (o) => this.setOrder(o));
    socket.on('order:unassigned', (o) => { if (this.order?.id === o.id) this.setOrder(null); });
    socket.on('order:updated', (o) => { if (this.order?.id === o.id) this.setOrder(o); });
  }

  private async sync(): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    try {
      const a = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck('state:sync', {});
      if (!a.ok || !('lastSeq' in a)) {
        this.log(`state:sync refused: ${a.ok ? 'not a driver answer' : a.code}`);
        return;
      }
      this.outbox.syncLastSeq(a.lastSeq);
      if (!this.synced && a.driver.position) this.position = a.driver.position;
      this.synced = true;
      this.setOrder(a.orders.find((o: Order) => activeOrderStatuses.includes(o.status)) ?? null);
    } catch {
      // no ack in time: the next connect syncs again
    }
  }

  /** Takes the route that ends at the order's destination and starts where the driver stands. */
  private setOrder(o: Order | null): void {
    if (!o || o.driverId !== this.driverId || !activeOrderStatuses.includes(o.status)) {
      this.order = null;
      this.path = null;
      this.arrived = false;
      return;
    }
    if (this.order?.id === o.id) {
      this.order.status = o.status;
      return;
    }
    this.order = { id: o.id, code: o.code, status: o.status, destination: { lat: o.address.lat, lng: o.address.lng } };
    const dest = this.order.destination;
    const candidates = this.shared.routes
      .filter((r) => distanceM(r.path.points.at(-1)!, dest) <= ROUTE_END_WITHIN_M)
      .sort((a, b) => Number(b.feature.properties.driverKey === this.key) - Number(a.feature.properties.driverKey === this.key));
    for (const r of candidates) {
      const along = project(r.path, this.position);
      if (distanceM(pointAt(r.path, along), this.position) <= ROUTE_START_WITHIN_M) {
        this.path = r.path;
        this.along = along;
        this.arrived = r.path.length - along <= ARRIVED_WITHIN_M;
        this.log(`${o.code} ${o.status}: route ${r.feature.properties.id}, ${Math.round(r.path.length - along)} m to go`);
        return;
      }
    }
    this.path = null;
    this.arrived = false;
    this.log(`${o.code} ${o.status}: no precomputed route from here to its address; staying put`);
  }

  /** One reading per tick, as the phone's GPS would give it. */
  tick(elapsedS: number): void {
    if (this.stopped || !this.synced) return;
    const now = Date.now();
    const seconds = this.lastTick ? Math.min(5, (now - this.lastTick) / 1000) : 1;
    this.lastTick = now;

    const drop = isDropping(this.shared.options.drops.get(this.key), elapsedS);
    if (drop && !this.dropping) {
      this.dropping = true;
      this.log(`network cut: positions queue locally (outbox ${this.outbox.size})`);
      this.socket?.disconnect();
    } else if (!drop && this.dropping) {
      this.dropping = false;
      this.log(`network back: sending ${this.outbox.size} queued positions`);
      this.socket?.connect();
    }

    let speedMps = 0;
    let heading: number | null = null;
    if (this.order?.status === 'in_transit' && this.path && !this.arrived) {
      const v = speedMpsOf(this.vehicle) * this.shared.options.speed;
      const s = step(this.path, this.along, v, seconds);
      this.position = s.point;
      this.along = s.along;
      heading = s.heading;
      speedMps = Math.round(v * 10) / 10;
      if (s.arrived) {
        this.arrived = true;
        this.holdUntil = now + HOLD_MS;
        this.log(`${this.order.code} at the door`);
      }
    }
    this.outbox.push({
      lat: Math.round(this.position.lat * 1e7) / 1e7, lng: Math.round(this.position.lng * 1e7) / 1e7,
      heading, speedMps, accuracyM: 5, recordedAt: new Date(now).toISOString(),
    });
    void this.flush();
    void this.act();
  }

  private async flush(): Promise<void> {
    const socket = this.socket;
    if (this.inflight || this.dropping || !socket?.connected || this.outbox.size === 0) return;
    this.inflight = true;
    const batch: Position[] = this.outbox.batch();
    const sentAt = new Date().toISOString();
    try {
      const a = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck('driver:positions', { positions: batch });
      if (a.ok) {
        this.outbox.confirm(a.lastSeq);
        this.stats.sent += batch.length;
        this.stats.accepted += a.accepted;
        this.stats.duplicates += a.duplicates;
        if (this.shared.latency) {
          const ackAt = new Date().toISOString();
          for (const p of batch) this.shared.latency.write(`${this.key},${this.driverId},${p.seq},${p.recordedAt},${sentAt},${ackAt}\n`);
        }
      } else if (a.code === 'driver_off_shift') {
        this.log('the API says the shift ended: starting it again');
        await this.setShift(true);
      } else {
        this.log(`driver:positions refused: ${a.code}`);
      }
    } catch {
      // no ack in time: the batch stays in the outbox and goes again
    } finally {
      this.inflight = false;
    }
  }

  /** Moves the order on through the real endpoints. State changes need a connection (D-20), like in the app. */
  private async act(): Promise<void> {
    const order = this.order;
    if (this.acting || !order || this.dropping || !this.socket?.connected || Date.now() < this.holdUntil) return;
    if (order.status === 'in_transit' && !this.arrived) return;
    if (order.status !== 'assigned' && order.status !== 'picked_up' && order.status !== 'in_transit') return;
    if (!this.path) return;
    this.acting = true;
    try {
      if (order.status === 'assigned') {
        this.setOrder(await this.request<Order>('POST', `/orders/${order.id}/pickup`));
        this.log(`${order.code} picked up`);
      } else if (order.status === 'picked_up') {
        this.setOrder(await this.request<Order>('POST', `/orders/${order.id}/start`));
        this.log(`${order.code} on the way`);
      } else {
        const code = await this.shared.deliveryCode(order.id);
        if (!code) throw new Error('order without a delivery code');
        await this.request<Order>('POST', `/orders/${order.id}/deliver`, { code });
        this.setOrder(null);
        this.log(`${order.code} delivered; free at the address`);
      }
      this.holdUntil = Date.now() + HOLD_MS;
    } catch (err) {
      this.log(`${order.code} ${order.status}: ${err instanceof Error ? err.message : String(err)}`);
      this.holdUntil = Date.now() + 5 * HOLD_MS;
      if (err instanceof RequestError && err.code === 'invalid_transition') void this.sync();
    } finally {
      this.acting = false;
    }
  }

  get queued(): number {
    return this.outbox.size;
  }

  get orderLabel(): string {
    return this.order ? `${this.order.code} ${this.order.status}` : 'free';
  }

  /** Last batch, end of shift when nothing is pending, socket closed. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.dropping = false;
    if (this.socket?.connected && this.outbox.size > 0) {
      await this.waitFlush();
    }
    if (!this.order && this.onShift) {
      try {
        await this.setShift(false);
      } catch (err) {
        this.log(`could not end the shift: ${String(err)}`);
      }
    }
    this.socket?.close();
  }

  private async waitFlush(): Promise<void> {
    for (let i = 0; i < 30 && this.inflight; i++) await new Promise((r) => setTimeout(r, 100));
    await this.flush();
  }
}
