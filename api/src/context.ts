import type { PgBoss } from 'pg-boss';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import type { Bus } from './realtime/bus.js';

/** What every module receives. Built once in app.ts; tests build their own with a test database. */
export interface Ctx {
  config: Config;
  db: Db;
  bus: Bus;
  /** null when JOBS_ENABLED=false (some tests) */
  boss: PgBoss | null;
  now: () => Date;
}
