// Development data: the fictitious company «Jacarandá Envíos». Wipes and refills the database in DATABASE_URL, which
// must be a seguimiento_entregas* database (the guard in config.ts refuses any other name).
// `seed()` alone gives the base data the API tests rely on (every driver off shift, twelve `created` orders);
// `{ demo: true }`, the default of the command line, adds the demo day of demo.ts on top (`--base` leaves it out).
import { Vehicle } from '@faro/contracts';
import { sql } from 'drizzle-orm';
import { hashPassword } from '../src/auth/passwords.js';
import { createDb } from '../src/db/client.js';
import { drivers, orderEvents, orders, users } from '../src/db/schema.js';
import { randomBytes } from 'node:crypto';
import { issueToken } from '../src/tracking/tokens.js';
import { seedDemoDay, type DemoIds } from './demo.js';
import data from './data/jacaranda.json' with { type: 'json' };

/** Every seed user gets SEED_PASSWORD (written by `npm run db:init`); without it, a random one that is printed once. */
export function seedPassword(env: NodeJS.ProcessEnv = process.env): { password: string; generated: boolean } {
  const p = env.SEED_PASSWORD;
  return p && p.length >= 8 ? { password: p, generated: false } : { password: randomBytes(9).toString('base64url'), generated: true };
}

export async function seed(url: string, password: string, now = new Date(), opts: { demo?: boolean } = {}) {
  const { db, pool } = createDb(url);
  try {
    await db.execute(sql`truncate notifications, tracking_tokens, driver_locations, order_events, orders, drivers, users restart identity cascade`);
    const hash = await hashPassword(password);
    const [, dispatcher] = await db.insert(users).values([
      { email: 'admin@example.com', passwordHash: hash, name: 'Lucía Ferraro', role: 'admin' },
      { email: 'dispatcher@example.com', passwordHash: hash, name: 'Martín Acosta', role: 'dispatcher' },
    ]).returning();
    const ids: DemoIds = { dispatcherUserId: dispatcher!.id, drivers: new Map() };
    for (const d of data.drivers) {
      const [u] = await db.insert(users).values({ email: d.email, passwordHash: hash, name: d.name, role: 'driver' }).returning();
      const [row] = await db.insert(drivers).values({ userId: u!.id, vehicle: d.vehicle }).returning();
      ids.drivers.set(d.key, { driverId: row!.id, userId: u!.id, vehicle: Vehicle.parse(d.vehicle) });
    }
    const day = new Date(now);
    day.setUTCHours(12, 0, 0, 0); // 09:00 in Buenos Aires (UTC-3)
    const links: string[] = [];
    for (const [i, a] of data.addresses.slice(0, 12).entries()) {
      const windowStart = new Date(day.getTime() + Math.floor(i / 3) * 2 * 3_600_000);
      const windowEnd = new Date(windowStart.getTime() + 2 * 3_600_000);
      const [o] = await db.insert(orders).values({
        code: `JE-${1040 + i}`, recipientName: a.recipient, street: a.street, number: a.number, area: a.area, lat: a.lat,
        lng: a.lng, notes: 'notes' in a ? a.notes : null, windowStart, windowEnd,
        deliveryCode: String(1000 + ((i * 7919) % 9000)),
      }).returning();
      await db.insert(orderEvents).values({ orderId: o!.id, type: 'created', toStatus: 'created', actorType: 'system' });
      links.push(`${o!.code} ${await issueToken(db, o!.id)}`);
    }
    if (opts.demo) links.unshift(...(await seedDemoDay(db, ids, now)));
    return { users: 2 + data.drivers.length, orders: links.length, links };
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('seed/seed.ts')) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const { password, generated } = seedPassword();
  const r = await seed(url, password, new Date(), { demo: !process.argv.includes('--base') });
  if (generated) console.log(`seed: no SEED_PASSWORD in api/.env; every demo user got this password: ${password}`);
  console.log(`seed: ${r.users} users, ${r.orders} orders. Tracking tokens (open /es/seguimiento/<token>):`);
  for (const l of r.links) console.log(`  ${l}`);
}
