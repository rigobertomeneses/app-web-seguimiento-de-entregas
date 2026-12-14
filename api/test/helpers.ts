// Shared by every API test: an app on the test database, with jobs off and a controllable clock.
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { io as connect, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@faro/contracts';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Ctx } from '../src/context.js';
import { createDb } from '../src/db/client.js';
import { Bus } from '../src/realtime/bus.js';
import { seed } from '../seed/seed.js';

function env(): NodeJS.ProcessEnv {
  const vars: NodeJS.ProcessEnv = { ...process.env };
  try {
    for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (m && !vars[m[1]!]) vars[m[1]!] = m[2];
    }
  } catch {
    // ignore
  }
  return vars;
}

export interface TestApp {
  app: FastifyInstance;
  ctx: Ctx;
  url: string;
  setNow: (d: Date) => void;
  login: (email: string) => Promise<string>;
  socket: (auth: Record<string, string>) => Promise<Socket<ServerToClientEvents, ClientToServerEvents>>;
  close: () => Promise<void>;
  links: string[];
  password: string;
}

/** Fresh seed, app listening on a random port. Call close() in afterAll. */
export async function startTestApp(): Promise<TestApp> {
  const e = env();
  const testUrl = e.TEST_DATABASE_URL!;
  const password = 'test-' + Math.random().toString(36).slice(2, 10);
  const seeded = await seed(testUrl, password);
  const config = loadConfig({ ...e, DATABASE_URL: testUrl, JOBS_ENABLED: 'false' });
  const { db, pool } = createDb(testUrl);
  let now: Date | null = null;
  const ctx: Ctx = { config, db, bus: new Bus(null), boss: null, now: () => now ?? new Date() };
  const app = await buildApp(ctx);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  const sockets: Socket[] = [];
  return {
    app, ctx, url, links: seeded.links, password,
    setNow: (d) => { now = d; },
    login: async (email) => {
      const r = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
      return (r.json() as { accessToken: string }).accessToken;
    },
    socket: (auth) => new Promise((resolve, reject) => {
      const s = connect(url, { auth, transports: ['websocket'], reconnection: false });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    }),
    close: async () => {
      for (const s of sockets) s.close();
      await app.close();
      await pool.end();
    },
  };
}
