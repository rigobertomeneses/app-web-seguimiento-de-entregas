// Local PostgreSQL cluster for development (ADR 0004, docs/development.md).
// `init` creates a cluster in .pgdata/ that listens only on localhost:5440, with a random password written to
// api/.env; `start`, `stop` and `status` wrap pg_ctl. Any other server works too: set DATABASE_URL in api/.env.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dataDir = join(root, '.pgdata');
const envFile = join(root, 'api', '.env');
const port = Number(process.env.PGPORT_LOCAL ?? 5440);
const user = 'seguimiento_entregas';
const databases = ['seguimiento_entregas', 'seguimiento_entregas_test', 'seguimiento_entregas_w1', 'seguimiento_entregas_w2', 'seguimiento_entregas_w3'];
const exe = process.platform === 'win32' ? '.exe' : '';

function findBin() {
  const candidates = [];
  if (process.env.PG_BIN) candidates.push(process.env.PG_BIN);
  for (const dir of (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':')) candidates.push(dir);
  const programFiles = process.env.ProgramFiles;
  if (programFiles && existsSync(join(programFiles, 'PostgreSQL'))) {
    for (const v of readdirSync(join(programFiles, 'PostgreSQL')).sort().reverse()) candidates.push(join(programFiles, 'PostgreSQL', v, 'bin'));
  }
  for (const dir of ['/usr/lib/postgresql/16/bin', '/opt/homebrew/opt/postgresql@16/bin', '/usr/local/opt/postgresql@16/bin']) candidates.push(dir);
  const found = candidates.find((d) => d && existsSync(join(d, `initdb${exe}`)));
  if (!found) fail('initdb was not found. Install PostgreSQL 16 or set PG_BIN to its bin folder.');
  return found;
}

function fail(message) {
  console.error(`db: ${message}`);
  process.exit(1);
}

function run(bin, cmd, args, env = {}) {
  // pg_ctl start leaves the server running: it must not inherit this process's stdout, or a pipe never closes.
  const stdio = cmd === 'pg_ctl' ? ['ignore', 'ignore', 'inherit'] : 'inherit';
  const r = spawnSync(join(bin, cmd + exe), args, { stdio, env: { ...process.env, ...env } });
  if (r.status !== 0) fail(`${cmd} exited with ${r.status}`);
}

function passwordFromEnv() {
  if (!existsSync(envFile)) return null;
  const line = readFileSync(envFile, 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL='));
  const m = line?.match(/^DATABASE_URL=postgres:\/\/[^:]+:([^@]+)@/);
  return m ? decodeURIComponent(m[1]) : null;
}

const bin = findBin();
const action = process.argv[2];

if (action === 'init') {
  if (existsSync(dataDir)) fail('.pgdata already exists. Use `npm run db:start`, or delete .pgdata to start over.');
  const password = randomBytes(18).toString('base64url');
  const tmp = mkdtempSync(join(tmpdir(), 'pg-'));
  const pwfile = join(tmp, 'pw');
  writeFileSync(pwfile, password + '\n', { mode: 0o600 });
  try {
    run(bin, 'initdb', ['-D', dataDir, '-U', user, `--pwfile=${pwfile}`, '--auth=scram-sha-256', '-E', 'UTF8', '--locale=C']);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  appendFileSync(join(dataDir, 'postgresql.conf'), `\nport = ${port}\nlisten_addresses = 'localhost'\n`);
  run(bin, 'pg_ctl', ['-D', dataDir, '-l', join(dataDir, 'server.log'), '-w', 'start']);
  for (const db of databases) run(bin, 'createdb', ['-h', 'localhost', '-p', String(port), '-U', user, db], { PGPASSWORD: password });
  mkdirSync(join(root, 'api'), { recursive: true });
  const url = (db) => `postgres://${user}:${encodeURIComponent(password)}@localhost:${port}/${db}`;
  const existing = existsSync(envFile) ? readFileSync(envFile, 'utf8').split('\n').filter((l) => !/^(DATABASE_URL|TEST_DATABASE_URL)=/.test(l)).join('\n').trim() : '';
  const jwt = /^JWT_SECRET=/m.test(existing) ? '' : `JWT_SECRET=${randomBytes(32).toString('base64url')}`;
  const seedPw = /^SEED_PASSWORD=/m.test(existing) ? '' : `SEED_PASSWORD=${randomBytes(9).toString('base64url')}`;
  writeFileSync(envFile, [existing, jwt, seedPw, `DATABASE_URL=${url('seguimiento_entregas')}`, `TEST_DATABASE_URL=${url('seguimiento_entregas_test')}`].filter(Boolean).join('\n') + '\n');
  console.log(`db: cluster ready on localhost:${port}; databases ${databases.join(', ')}; DATABASE_URL, JWT_SECRET and SEED_PASSWORD written to api/.env`);
} else if (action === 'start') {
  if (!existsSync(dataDir)) fail('no .pgdata yet. Run `npm run db:init` first.');
  run(bin, 'pg_ctl', ['-D', dataDir, '-l', join(dataDir, 'server.log'), '-w', 'start']);
} else if (action === 'stop') {
  run(bin, 'pg_ctl', ['-D', dataDir, '-w', 'stop']);
} else if (action === 'status') {
  spawnSync(join(bin, 'pg_ctl' + exe), ['-D', dataDir, 'status'], { stdio: 'inherit' });
  if (passwordFromEnv()) console.log('db: api/.env has DATABASE_URL');
} else {
  fail('usage: node scripts/db.mjs init|start|stop|status');
}
