import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { assertDatabaseName } from '../config.js';
import * as schema from './schema.js';

export type Db = ReturnType<typeof createDb>['db'];

export function createDb(url: string) {
  assertDatabaseName(url);
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  return { pool, db: drizzle(pool, { schema }) };
}
