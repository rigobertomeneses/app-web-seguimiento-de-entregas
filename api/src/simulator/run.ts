// `npm run simulate` (docs/flows.md §8, RQ-8, ADR 0011): the seed's drivers drive their orders along the precomputed
// routes, one position per second, through the same API the app uses.
//
// SIM_API_URL  API origin (default http://localhost:$PORT)      SIM_SPEED       speed multiplier (default 1)
// SIM_DROP     network cuts, `rep-3:20` or `rep-3:20@40`           SIM_DURATION_S  stop by itself after N seconds
// SIM_DRIVERS  only these driver keys, `rep-1,rep-4`              SIM_LATENCY_LOG CSV of seq and recordedAt per position
import { eq } from 'drizzle-orm';
import { createWriteStream } from 'node:fs';
import { createDb } from '../db/client.js';
import { orders } from '../db/schema.js';
import data from '../../seed/data/jacaranda.json' with { type: 'json' };
import { SimDriver, type SimShared } from './driver.js';
import { parseOptions } from './options.js';
import { loadRoutes, toPath } from './routes.js';

const TICK_MS = 1_000;
const STATUS_EVERY_S = 15;

async function main() {
  const options = parseOptions(process.env);
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error('SEED_PASSWORD is not set: the simulator logs in with the seed password');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const { db, pool } = createDb(url);
  const routes = loadRoutes().features.map((feature) => ({ feature, path: toPath(feature.geometry.coordinates) }));
  const latency = options.latencyLog ? createWriteStream(options.latencyLog, { flags: 'a' }) : null;
  latency?.write('driver,driverId,seq,recordedAt,sentAt,ackAt\n');
  const started = Date.now();
  const log = (line: string) => console.log(`sim ${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s ${line}`);

  const shared: SimShared = {
    options, routes, depot: data.depot, password, latency, log,
    deliveryCode: async (orderId) => {
      const [row] = await db.select({ code: orders.deliveryCode }).from(orders).where(eq(orders.id, orderId));
      return row?.code ?? null;
    },
  };

  const all: SimDriver[] = [];
  for (const d of data.drivers) {
    const driver = new SimDriver(d.key, d.email, shared);
    await driver.login();
    all.push(driver);
  }
  // By default the drivers the seed left on shift or with an order; the one off shift stays home.
  const active = all.filter((d) => (options.drivers ? options.drivers.includes(d.key) : d.onShift || d.activeOrderId != null));
  for (const d of all.filter((x) => !active.includes(x))) log(`${d.key} stays off shift`);
  for (const d of active) {
    await d.setShift(true);
    d.connect();
  }
  log(`${active.length} drivers on the road at ×${options.speed}${options.drops.size ? `, cuts: ${[...options.drops].map(([k, w]) => `${k} ${w.seconds}s@${w.startS}s`).join(', ')}` : ''}`);

  let lastStatus = 0;
  const timer = setInterval(() => {
    const elapsedS = (Date.now() - started) / 1000;
    for (const d of active) d.tick(elapsedS);
    if (elapsedS - lastStatus >= STATUS_EVERY_S) {
      lastStatus = elapsedS;
      log(active.map((d) => `${d.key}: ${d.orderLabel}, sent ${d.stats.sent}, queued ${d.queued}`).join(' | '));
    }
  }, TICK_MS);

  let stopping = false;
  const stop = async (why: string) => {
    if (stopping) process.exit(1); // a second Ctrl+C does not wait
    stopping = true;
    clearInterval(timer);
    log(`stopping (${why})`);
    await Promise.allSettled(active.map((d) => d.stop()));
    for (const d of active) {
      log(`${d.key}: sent ${d.stats.sent}, accepted ${d.stats.accepted}, duplicates ${d.stats.duplicates}, queued ${d.queued}, ${d.orderLabel}`);
    }
    await new Promise<void>((r) => (latency ? latency.end(() => r()) : r()));
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop('Ctrl+C'));
  process.on('SIGTERM', () => void stop('SIGTERM'));
  if (options.durationS) setTimeout(() => void stop(`${options.durationS} s elapsed`), options.durationS * 1000);
}

main().catch((err: unknown) => {
  console.error(`sim: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
