// Measures the real-time path on one machine (docs/realtime.md): position → dispatch socket latency, ack latency,
// loss and duplicates across network cuts, and the time of the automatic assignment. It drives the real API through
// the same REST endpoints and Socket.IO events as the app and the simulator; nothing in the API knows it is measured.
//
//   cd api && npx tsx --env-file=.env.w1 scripts/measure-realtime.ts
//
// MEASURE_SCENARIO  latency (default) | cuts | assign
// MEASURE_DRIVERS   drivers sending one position per second (default 8; drivers 9..N are created in the database)
// MEASURE_SECONDS   measured time for latency and cuts (default 180)
// MEASURE_API_URL   API origin (default http://localhost:$PORT)
// MEASURE_CUTS      network cuts in the cuts scenario (default 5)
// MEASURE_ORDERS    orders created in the assign scenario (default 30)
// MEASURE_ORDER_GAP_MS  pause between two orders in the assign scenario (default 1000)
//
// It writes to the database (it creates drivers and orders), so it only runs against a work database whose name ends
// in _w1, _w2, _w3 or _bench. Re-seed it before each run; the seed's truncate also removes the drivers created here.
import {
  type Ack, type ClientToServerEvents, type DriverMoved, type LoginResponse, type Order, type Position, type PositionsAck,
  type ServerToClientEvents, type SyncAnswer, type Vehicle,
} from '@faro/contracts';
import { inArray, sql } from 'drizzle-orm';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { cpus, totalmem, type as osType, release as osRelease } from 'node:os';
import { io, type Socket } from 'socket.io-client';
import { hashPassword } from '../src/auth/passwords.js';
import { assertDatabaseName } from '../src/config.js';
import { createDb, type Db } from '../src/db/client.js';
import { drivers, orderEvents, orders, users } from '../src/db/schema.js';
import { Outbox } from '../src/simulator/outbox.js';
import { headingAt, loadRoutes, pointAt, speedMpsOf, toPath, type Path } from '../src/simulator/routes.js';
import data from '../seed/data/jacaranda.json' with { type: 'json' };

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const TICK_MS = 1_000;
const WARMUP_S = 10;
const ACK_TIMEOUT_MS = 10_000;
const DRAIN_TIMEOUT_MS = 30_000;
const ASSIGN_WAIT_MS = 30_000;
const VEHICLES: Vehicle[] = ['moto', 'bike', 'car'];

// ---------------------------------------------------------------------------------------------------------------
// Guard: never the main database nor the test one.

const WORK_SUFFIX = /_(w1|w2|w3|bench)$/;

export function assertWorkDatabase(url: string): string {
  assertDatabaseName(url);
  const name = new URL(url).pathname.replace(/^\//, '');
  if (!WORK_SUFFIX.test(name)) {
    throw new Error(`Refusing to measure on database "${name}": only work databases ending in _w1, _w2, _w3 or _bench`);
  }
  return name;
}

// ---------------------------------------------------------------------------------------------------------------
// Options and statistics.

type Scenario = 'latency' | 'cuts' | 'assign';
interface Options { scenario: Scenario; drivers: number; seconds: number; apiUrl: string; cuts: number; orders: number; orderGapMs: number }

function intOption(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return n;
}

function parseOptions(): Options {
  const scenario = (process.env.MEASURE_SCENARIO || 'latency') as Scenario;
  if (!['latency', 'cuts', 'assign'].includes(scenario)) throw new Error('MEASURE_SCENARIO must be latency, cuts or assign');
  return {
    scenario,
    drivers: intOption('MEASURE_DRIVERS', 8, 1, 200),
    seconds: intOption('MEASURE_SECONDS', 180, 10, 3_600),
    apiUrl: (process.env.MEASURE_API_URL ?? `http://localhost:${process.env.PORT ?? 4100}`).replace(/\/$/, ''),
    cuts: intOption('MEASURE_CUTS', 5, 1, 50),
    orders: intOption('MEASURE_ORDERS', 30, 1, 500),
    orderGapMs: intOption('MEASURE_ORDER_GAP_MS', 1_000, 0, 60_000),
  };
}

interface Stats { n: number; min: number; p50: number; p95: number; p99: number; max: number; mean: number }

/** Nearest-rank percentiles, the same rule as the panel's chip (web/src/features/live/latency.ts). */
function stats(values: number[]): Stats | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const q = (p: number) => s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)]!;
  const r = (x: number) => Math.round(x * 10) / 10;
  return { n: s.length, min: r(s[0]!), p50: r(q(50)), p95: r(q(95)), p99: r(q(99)), max: r(s.at(-1)!), mean: r(s.reduce((a, b) => a + b, 0) / s.length) };
}

const fmt = (s: Stats | null) => (s ? `n=${s.n} p50=${s.p50} p95=${s.p95} p99=${s.p99} max=${s.max} (ms)` : 'no samples');
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const started = Date.now();
const log = (line: string) => console.log(`measure ${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s ${line}`);

// ---------------------------------------------------------------------------------------------------------------
// REST.

async function login(apiUrl: string, email: string, password: string): Promise<LoginResponse> {
  const res = await fetch(`${apiUrl}/api/v1/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`login ${email}: ${res.status} ${await res.text()}`);
  return (await res.json()) as LoginResponse;
}

async function call<T>(apiUrl: string, token: string, method: 'GET' | 'POST', path: string, body?: object): Promise<{ status: number; body: T }> {
  const res = await fetch(`${apiUrl}/api/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

// ---------------------------------------------------------------------------------------------------------------
// Drivers 9..N: created straight in the work database, on shift, near the depot.

async function ensureDrivers(db: Db, count: number, password: string): Promise<string[]> {
  const emails = Array.from({ length: count }, (_, i) => `driver${i + 1}@example.com`);
  const existing = new Set((await db.select({ email: users.email }).from(users).where(inArray(users.email, emails))).map((r) => r.email));
  const missing = emails.filter((e) => !existing.has(e));
  if (missing.length === 0) return emails;
  const hash = await hashPassword(password);
  const now = new Date();
  for (const email of missing) {
    const n = Number(email.match(/\d+/)![0]);
    const [u] = await db.insert(users).values({ email, passwordHash: hash, name: `Repartidor ${n}`, role: 'driver' }).returning();
    const angle = (n * 137.5 * Math.PI) / 180;
    const r = 0.004 + (n % 7) * 0.003; // about 0.4 to 2.2 km from the depot
    await db.insert(drivers).values({
      userId: u!.id, vehicle: VEHICLES[n % 3]!, onShift: true, status: 'available', lastSeenAt: now,
      lastLat: data.depot.lat + r * Math.sin(angle), lastLng: data.depot.lng + r * Math.cos(angle), lastRecordedAt: now,
    });
  }
  log(`created ${missing.length} drivers (${missing[0]} … ${missing.at(-1)}) in the work database; the next seed removes them`);
  return emails;
}

// ---------------------------------------------------------------------------------------------------------------
// One measured driver: the app's contract (outbox, state:sync on every connect, oldest first, delete on ack).

class MeasuredDriver {
  driverId = 0;
  vehicle: Vehicle = 'moto';
  startSeq: number | null = null;
  generated = 0;
  accepted = 0;
  duplicates = 0;
  reconnects = 0;
  maxBatch = 0;
  readonly ackLatency: number[] = [];
  /** Connect → ack of the first batch after a cut (the queued positions stored). */
  readonly recovery: number[] = [];
  private token = '';
  private socket: Client | null = null;
  private readonly outbox = new Outbox();
  private synced = false;
  private cut = false;
  private inflight = false;
  private connectedAt: number | null = null;
  private along: number;
  private direction = 1;

  constructor(readonly email: string, private readonly path: Path, offsetM: number, private readonly recording: () => boolean) {
    this.along = offsetM % Math.max(1, path.length);
  }

  async start(apiUrl: string, password: string): Promise<void> {
    const r = await login(apiUrl, this.email, password);
    if (!r.driver) throw new Error(`${this.email} is not a driver`);
    this.token = r.accessToken;
    this.driverId = r.driver.id;
    this.vehicle = r.driver.vehicle;
    const shift = await call(apiUrl, this.token, 'POST', '/me/shift', { onShift: true });
    if (shift.status >= 300) throw new Error(`${this.email} shift: ${shift.status}`);
    const socket: Client = io(apiUrl, { auth: { token: this.token }, transports: ['websocket'] });
    this.socket = socket;
    socket.on('connect', () => {
      this.connectedAt = performance.now();
      void this.sync();
    });
    socket.on('disconnect', () => {
      this.synced = false;
      if (!this.cut) this.reconnects++;
    });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.email}: no sync in 15 s`)), 15_000);
      const wait = setInterval(() => { if (this.synced) { clearTimeout(t); clearInterval(wait); resolve(); } }, 50);
    });
  }

  private async sync(): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    try {
      const a: Ack<SyncAnswer> = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck('state:sync', {});
      if (!a.ok || !('lastSeq' in a)) throw new Error(a.ok ? 'not a driver answer' : a.code);
      if (this.startSeq === null) this.startSeq = a.lastSeq;
      this.outbox.syncLastSeq(a.lastSeq);
      this.synced = true;
      void this.flush();
    } catch (err) {
      log(`${this.email} state:sync failed: ${String(err)}`);
    }
  }

  /** One reading per second along the route, back and forth, at the vehicle's average speed. */
  tick(): void {
    if (this.startSeq === null) return;
    const v = speedMpsOf(this.vehicle);
    let next = this.along + this.direction * v * (TICK_MS / 1000);
    if (next >= this.path.length || next <= 0) {
      this.direction *= -1;
      next = Math.min(Math.max(next, 0), this.path.length);
    }
    this.along = next;
    const p = pointAt(this.path, next);
    const h = headingAt(this.path, next);
    this.outbox.push({
      lat: Math.round(p.lat * 1e7) / 1e7, lng: Math.round(p.lng * 1e7) / 1e7,
      heading: h === null ? null : (this.direction > 0 ? h : (h + 180) % 360), speedMps: Math.round(v * 10) / 10, accuracyM: 5,
      recordedAt: new Date().toISOString(),
    });
    this.generated++;
    void this.flush();
  }

  private async flush(): Promise<void> {
    const socket = this.socket;
    if (this.inflight || this.cut || !this.synced || !socket?.connected || this.outbox.size === 0) return;
    this.inflight = true;
    const batch: Position[] = this.outbox.batch();
    const afterConnect = this.connectedAt;
    this.connectedAt = null;
    try {
      const a: Ack<PositionsAck> = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck('driver:positions', { positions: batch });
      const ackAt = Date.now();
      if (!a.ok) {
        log(`${this.email} driver:positions refused: ${a.code}`);
        return;
      }
      this.outbox.confirm(a.lastSeq);
      this.accepted += a.accepted;
      this.duplicates += a.duplicates;
      this.maxBatch = Math.max(this.maxBatch, batch.length);
      if (this.recording()) for (const p of batch) this.ackLatency.push(ackAt - Date.parse(p.recordedAt));
      if (afterConnect !== null && batch.length > 1) this.recovery.push(performance.now() - afterConnect);
    } catch {
      // no ack in time (or the socket went down): the batch stays queued and goes again
    } finally {
      this.inflight = false;
      if (this.outbox.size > 0 && !this.cut) setImmediate(() => void this.flush());
    }
  }

  /** Network cut: the socket goes down, readings keep queueing. */
  cutNetwork(): void {
    this.cut = true;
    this.socket?.disconnect();
  }

  restoreNetwork(): void {
    this.cut = false;
    this.socket?.connect();
  }

  get queued(): number {
    return this.outbox.size;
  }

  get lastGeneratedSeq(): number {
    return this.outbox.nextSeq - 1;
  }

  close(): void {
    this.socket?.close();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The panel's socket: a dispatcher in the `dispatch` room.

interface Panel {
  socket: Client;
  token: string;
  moved: number[];
  movedBackwards: number;
  orderUpdates: Array<{ at: number; order: Order }>;
  failed: Array<{ at: number; orderId: number; reason: string }>;
}

async function openPanel(apiUrl: string, password: string, recording: () => boolean): Promise<Panel> {
  const r = await login(apiUrl, 'dispatcher@example.com', password);
  const socket: Client = io(apiUrl, { auth: { token: r.accessToken }, transports: ['websocket'] });
  const panel: Panel = { socket, token: r.accessToken, moved: [], movedBackwards: 0, orderUpdates: [], failed: [] };
  const lastSeq = new Map<number, number>();
  socket.on('driver:moved', (p: DriverMoved) => {
    const now = Date.now();
    if (p.driverId != null) {
      if ((lastSeq.get(p.driverId) ?? 0) >= p.seq) panel.movedBackwards++;
      lastSeq.set(p.driverId, Math.max(p.seq, lastSeq.get(p.driverId) ?? 0));
    }
    if (recording()) panel.moved.push(now - Date.parse(p.recordedAt));
  });
  socket.on('order:updated', (order) => panel.orderUpdates.push({ at: performance.now(), order }));
  socket.on('assignment:failed', (p) => panel.failed.push({ at: performance.now(), orderId: p.orderId, reason: p.reason }));
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('panel socket did not connect in 10 s')), 10_000);
    socket.on('connect', () => {
      void socket.timeout(ACK_TIMEOUT_MS).emitWithAck('state:sync', {}).then(() => { clearTimeout(t); resolve(); }, reject);
    });
    socket.on('connect_error', (e) => { clearTimeout(t); reject(e); });
  });
  return panel;
}

// ---------------------------------------------------------------------------------------------------------------
// Database checks.

interface SeqCheck { driverId: number; generated: number; rows: number; distinct: number; minSeq: number | null; maxSeq: number | null; gaps: number; lost: number; duplicateRows: number }

async function checkSequences(db: Db, list: MeasuredDriver[]): Promise<SeqCheck[]> {
  const out: SeqCheck[] = [];
  for (const d of list) {
    const from = (d.startSeq ?? 0) + 1;
    const to = d.lastGeneratedSeq;
    const r = await db.execute<{ rows: string; distinct: string; min_seq: number | null; max_seq: number | null }>(sql`
      select count(*) as rows, count(distinct seq) as distinct, min(seq) as min_seq, max(seq) as max_seq
      from driver_locations where driver_id = ${d.driverId} and seq between ${from} and ${to}`);
    const row = r.rows[0]!;
    const rows = Number(row.rows);
    const distinct = Number(row.distinct);
    const span = row.min_seq != null && row.max_seq != null ? row.max_seq - row.min_seq + 1 : 0;
    out.push({
      driverId: d.driverId, generated: d.generated, rows, distinct, minSeq: row.min_seq, maxSeq: row.max_seq,
      gaps: span - distinct, lost: d.generated - distinct, duplicateRows: rows - distinct,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------

async function main() {
  const options = parseOptions();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set: run with --env-file=.env.w1 (or another work database)');
  const dbName = assertWorkDatabase(url);
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error('SEED_PASSWORD is not set: the measured drivers log in with the seed password');

  const { db, pool } = createDb(url);
  const [{ version }] = (await db.execute<{ version: string }>(sql`select version()`)).rows as [{ version: string }];
  log(`scenario ${options.scenario}, ${options.drivers} drivers, ${options.seconds} s, API ${options.apiUrl}, database ${dbName}`);
  log(`machine: ${cpus()[0]?.model.trim()} × ${cpus().length} logical, ${(totalmem() / 2 ** 30).toFixed(1)} GiB, ${osType()} ${osRelease()}, Node ${process.version}`);
  log(`database: ${version.split(',')[0]}`);

  const emails = await ensureDrivers(db, options.drivers, password);
  const routes = loadRoutes().features.map((f) => toPath(f.geometry.coordinates));

  let recording = false;
  const isRecording = () => recording;
  const panel = await openPanel(options.apiUrl, password, isRecording);
  const fleet = emails.map((e, i) => new MeasuredDriver(e, routes[i % routes.length]!, Math.floor(i / routes.length) * 400, isRecording));
  for (const d of fleet) await d.start(options.apiUrl, password);
  log(`${fleet.length} drivers on shift and synced; panel socket in dispatch`);

  const loopDelay = monitorEventLoopDelay({ resolution: 10 });
  const timer = setInterval(() => { for (const d of fleet) d.tick(); }, TICK_MS);
  await sleep(WARMUP_S * 1000);
  loopDelay.enable();
  recording = true;
  const t0 = Date.now();
  log(`warm-up done (${WARMUP_S} s); measuring`);

  const result: Record<string, unknown> = { scenario: options.scenario, drivers: options.drivers, database: dbName, node: process.version };

  if (options.scenario === 'latency' || options.scenario === 'cuts') {
    const cutLog: Array<{ startS: number; seconds: number; drivers: number[] }> = [];
    if (options.scenario === 'cuts') {
      const durations = [10, 20, 30, 15, 25];
      const span = (options.seconds - 20) / options.cuts;
      const perCut = Math.min(3, fleet.length);
      for (let k = 0; k < options.cuts; k++) {
        const startS = 10 + k * span;
        const seconds = Math.min(durations[k % durations.length]!, Math.floor(span * 0.8));
        const who = Array.from({ length: perCut }, (_, j) => fleet[(k * perCut + j) % fleet.length]!);
        setTimeout(() => {
          for (const d of who) d.cutNetwork();
          log(`cut ${k + 1}: drivers ${who.map((d) => d.driverId).join(', ')} offline for ${seconds} s`);
          setTimeout(() => {
            log(`cut ${k + 1} over: queued ${who.map((d) => `${d.driverId}:${d.queued}`).join(', ')}`);
            for (const d of who) d.restoreNetwork();
          }, seconds * 1000);
        }, startS * 1000);
        cutLog.push({ startS: Math.round(startS), seconds, drivers: who.map((d) => d.driverId) });
      }
      result.cuts = cutLog;
    }
    for (let s = 30; s < options.seconds; s += 30) {
      await sleep(Math.max(0, t0 + s * 1000 - Date.now()));
      log(`${s} s: panel samples ${panel.moved.length}, queued ${fleet.reduce((a, d) => a + d.queued, 0)}`);
    }
    await sleep(Math.max(0, t0 + options.seconds * 1000 - Date.now()));
    clearInterval(timer);
    recording = false;
    loopDelay.disable();
    const drainUntil = Date.now() + DRAIN_TIMEOUT_MS;
    while (fleet.some((d) => d.queued > 0) && Date.now() < drainUntil) await sleep(200);
    await sleep(500);

    const panelStats = stats(panel.moved);
    const ackStats = stats(fleet.flatMap((d) => d.ackLatency));
    log(`panel latency (recordedAt → driver:moved on the dispatch socket): ${fmt(panelStats)}`);
    log(`ack latency (recordedAt → ack of the batch): ${fmt(ackStats)}`);
    const seqs = await checkSequences(db, fleet);
    const totals = seqs.reduce((a, s) => ({
      generated: a.generated + s.generated, rows: a.rows + s.rows, distinct: a.distinct + s.distinct,
      lost: a.lost + s.lost, gaps: a.gaps + s.gaps, duplicateRows: a.duplicateRows + s.duplicateRows,
    }), { generated: 0, rows: 0, distinct: 0, lost: 0, gaps: 0, duplicateRows: 0 });
    for (const s of seqs) {
      log(`driver ${s.driverId}: generated ${s.generated}, rows ${s.rows}, distinct seq ${s.distinct}, seq ${s.minSeq}..${s.maxSeq}, gaps ${s.gaps}, lost ${s.lost}, duplicate rows ${s.duplicateRows}`);
    }
    log(`totals: ${JSON.stringify(totals)}; ack duplicates ${fleet.reduce((a, d) => a + d.duplicates, 0)}; unexpected reconnects ${fleet.reduce((a, d) => a + d.reconnects, 0)}; still queued ${fleet.reduce((a, d) => a + d.queued, 0)}; markers moved backwards ${panel.movedBackwards}`);
    const recovery = stats(fleet.flatMap((d) => d.recovery));
    if (options.scenario === 'cuts') log(`reconnect → queued batch stored: ${fmt(recovery)}; largest batch ${Math.max(...fleet.map((d) => d.maxBatch))}`);
    Object.assign(result, {
      seconds: options.seconds, panelLatencyMs: panelStats, ackLatencyMs: ackStats,
      sequences: options.scenario === 'cuts' ? seqs : undefined, totals,
      ackDuplicates: fleet.reduce((a, d) => a + d.duplicates, 0),
      unexpectedReconnects: fleet.reduce((a, d) => a + d.reconnects, 0),
      stillQueued: fleet.reduce((a, d) => a + d.queued, 0),
      markersMovedBackwards: panel.movedBackwards,
      recoveryMs: options.scenario === 'cuts' ? recovery : undefined,
      largestBatch: Math.max(...fleet.map((d) => d.maxBatch)),
    });
  } else {
    // assign: POST /orders (no assignment) + POST /orders/{id}/auto-assign, one every MEASURE_ORDER_GAP_MS, while every
    // driver moves.
    const pending = new Map<number, { code: string; at202: number }>();
    const createdIds: number[] = [];
    const statusErrors: string[] = [];
    const day = new Date();
    for (let i = 0; i < options.orders; i++) {
      const a = data.addresses[i % data.addresses.length]!;
      const windowStart = new Date(day.getTime() + 3_600_000).toISOString();
      const windowEnd = new Date(day.getTime() + 3 * 3_600_000).toISOString();
      const created = await call<Order>(options.apiUrl, panel.token, 'POST', '/orders', {
        recipientName: a.recipient, address: { street: a.street, number: a.number, area: a.area, lat: a.lat, lng: a.lng },
        windowStart, windowEnd, assignment: { mode: 'none' },
      });
      if (created.status !== 201) {
        statusErrors.push(`POST /orders ${created.status}`);
        continue;
      }
      createdIds.push(created.body.id);
      const r = await call<{ status: string }>(options.apiUrl, panel.token, 'POST', `/orders/${created.body.id}/auto-assign`);
      const at202 = performance.now();
      if (r.status !== 202) statusErrors.push(`auto-assign ${r.status}`);
      else pending.set(created.body.id, { code: created.body.code, at202 });
      await sleep(options.orderGapMs);
    }
    const waitUntil = Date.now() + ASSIGN_WAIT_MS;
    const settled = () => [...pending.keys()].every((id) =>
      panel.orderUpdates.some((u) => u.order.id === id && u.order.status === 'assigned') || panel.failed.some((f) => f.orderId === id));
    while (!settled() && Date.now() < waitUntil) await sleep(200);
    clearInterval(timer);
    recording = false;
    loopDelay.disable();

    const times: number[] = [];
    const byOrder: Array<number | null> = [];
    let assigned = 0;
    for (const [id, p] of pending) {
      const u = panel.orderUpdates.find((x) => x.order.id === id && x.order.status === 'assigned');
      byOrder.push(u ? Math.round(u.at - p.at202) : null);
      if (u) {
        assigned++;
        times.push(u.at - p.at202);
      }
    }
    const failedIds = [...new Set(panel.failed.map((f) => f.orderId))].filter((id) => pending.has(id));
    const failedEvents = createdIds.length
      ? await db.select({ orderId: orderEvents.orderId }).from(orderEvents)
        .where(sql`${orderEvents.type} = 'assignment_failed' and ${inArray(orderEvents.orderId, createdIds)}`)
      : [];
    const final = createdIds.length
      ? await db.select({ id: orders.id, status: orders.status }).from(orders).where(inArray(orders.id, createdIds))
      : [];
    const reasons: Record<string, number> = {};
    for (const id of failedIds.slice(0, 3)) {
      const c = await call<Array<{ eligible: boolean; reason: string | null }>>(options.apiUrl, panel.token, 'GET', `/orders/${id}/candidates`);
      for (const x of c.body) reasons[x.reason ?? 'eligible'] = (reasons[x.reason ?? 'eligible'] ?? 0) + 1;
    }
    const assignStats = stats(times);
    log(`auto-assign (202 → order:updated assigned on the dispatch socket): ${fmt(assignStats)}`);
    log(`per order, in creation order (ms; - = not assigned): ${byOrder.map((t) => t ?? '-').join(', ')}`);
    log(`orders ${createdIds.length}, assigned ${assigned}, assignment:failed ${failedIds.length} (events in the database ${failedEvents.length}), without an answer ${pending.size - assigned - failedIds.length}, errors ${statusErrors.join('; ') || 'none'}`);
    log(`final statuses: ${JSON.stringify(final.reduce<Record<string, number>>((a, o) => ({ ...a, [o.status]: (a[o.status] ?? 0) + 1 }), {}))}`);
    if (failedIds.length) log(`candidates of the first failed orders, by reason: ${JSON.stringify(reasons)}`);
    Object.assign(result, {
      orders: createdIds.length, assigned, assignmentFailed: failedIds.length, assignmentFailedEvents: failedEvents.length,
      orderGapMs: options.orderGapMs, noAnswer: pending.size - assigned - failedIds.length, errors: statusErrors, assignMs: assignStats, assignMsByOrder: byOrder, failedCandidateReasons: reasons,
    });
  }

  const ms = (n: number) => Math.round(n / 1e5) / 10;
  result.measurerEventLoopDelayMs = { p50: ms(loopDelay.percentile(50)), p99: ms(loopDelay.percentile(99)), max: ms(loopDelay.max) };
  log(`event loop delay of this process: ${JSON.stringify(result.measurerEventLoopDelayMs)}`);
  console.log(`RESULT ${JSON.stringify(result)}`);

  for (const d of fleet) d.close();
  panel.socket.close();
  await pool.end();
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error(`measure: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
