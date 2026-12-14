// Simulator settings from the environment. Pure, so the parsing is testable without a server.

export interface DropWindow { startS: number; seconds: number }
export interface SimOptions {
  apiUrl: string;
  /** Multiplies the vehicle's average speed (1 = real time). */
  speed: number;
  /** Network cuts per driver key (SIM_DROP). */
  drops: Map<string, DropWindow>;
  latencyLog: string | null;
  /** Stop by itself after this many seconds (null: until Ctrl+C). */
  durationS: number | null;
  /** Only these driver keys; null: every driver on shift or with an active order. */
  drivers: string[] | null;
}

/** A cut starts this long after the simulator starts unless SIM_DROP says otherwise (`key:seconds@start`). */
export const DEFAULT_DROP_START_S = 15;

/** `rep-3:20,rep-5:30@40` → rep-3 offline from 15 s to 35 s, rep-5 from 40 s to 70 s. */
export function parseDrops(value: string | undefined): Map<string, DropWindow> {
  const out = new Map<string, DropWindow>();
  for (const part of (value ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^([\w-]+):(\d+(?:\.\d+)?)(?:@(\d+(?:\.\d+)?))?$/);
    if (!m) throw new Error(`SIM_DROP: "${part}" is not driverKey:seconds[@start]`);
    out.set(m[1]!, { seconds: Number(m[2]), startS: m[3] === undefined ? DEFAULT_DROP_START_S : Number(m[3]) });
  }
  return out;
}

export const isDropping = (w: DropWindow | undefined, elapsedS: number) =>
  w != null && elapsedS >= w.startS && elapsedS < w.startS + w.seconds;

function positiveNumber(name: string, value: string | undefined, fallback: number | null): number | null {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number`);
  return n;
}

export function parseOptions(env: NodeJS.ProcessEnv): SimOptions {
  return {
    apiUrl: (env.SIM_API_URL ?? `http://localhost:${env.PORT ?? 4100}`).replace(/\/$/, ''),
    speed: positiveNumber('SIM_SPEED', env.SIM_SPEED, 1)!,
    drops: parseDrops(env.SIM_DROP),
    latencyLog: env.SIM_LATENCY_LOG || null,
    durationS: positiveNumber('SIM_DURATION_S', env.SIM_DURATION_S, null),
    drivers: env.SIM_DRIVERS ? env.SIM_DRIVERS.split(',').map((s) => s.trim()).filter(Boolean) : null,
  };
}
