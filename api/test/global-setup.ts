import { readFileSync } from 'node:fs';
import { runMigrations } from '../src/db/migrate.js';

/** Loads api/.env when present, then migrates the test database once. */
export default async function setup() {
  try {
    for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2];
    }
  } catch {
    // no .env: the variables come from the environment
  }
  if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is not set');
  await runMigrations(process.env.TEST_DATABASE_URL);
}
