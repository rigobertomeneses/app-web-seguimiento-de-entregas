import { z } from 'zod';

const Env = z.object({
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  JWT_ACCESS_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(60),
  PORT: z.coerce.number().int().default(4100),
  HOST: z.string().default('127.0.0.1'),
  WEB_ORIGINS: z.string().default('http://localhost:3100'),
  TRACKING_BASE_URL: z.string().url().default('http://localhost:3100/es/seguimiento'),
  COMPANY_NAME: z.string().default('Jacarandá Envíos'),
  JOBS_ENABLED: z.enum(['true', 'false']).default('true'),
});
export type Config = z.infer<typeof Env> & { webOrigins: string[] };

/** The API only talks to databases named seguimiento_entregas*: the server may host other projects (ADR 0004). */
export function assertDatabaseName(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, '');
  if (!/^seguimiento_entregas(_[a-z0-9]+)?$/.test(name)) {
    throw new Error(`Refusing to use database "${name}": only seguimiento_entregas* databases are allowed`);
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.parse(env);
  assertDatabaseName(parsed.DATABASE_URL);
  return { ...parsed, webOrigins: parsed.WEB_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) };
}
