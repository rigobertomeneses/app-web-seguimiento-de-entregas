import { PgBoss } from 'pg-boss';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import type { Ctx } from './context.js';
import { createDb } from './db/client.js';
import { startJobs } from './jobs/index.js';
import { Bus } from './realtime/bus.js';

const config = loadConfig();
const { db, pool } = createDb(config.DATABASE_URL);
const boss = config.JOBS_ENABLED === 'true' ? new PgBoss(config.DATABASE_URL) : null;
const ctx: Ctx = { config, db, bus: new Bus(null), boss, now: () => new Date() };

if (boss) {
  boss.on('error', (err) => console.error('pg-boss', err));
  await boss.start();
  await startJobs(ctx);
}
const app = await buildApp(ctx, { logger: true });
await app.listen({ port: config.PORT, host: config.HOST });

const shutdown = async () => {
  await app.close();
  await boss?.stop();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
