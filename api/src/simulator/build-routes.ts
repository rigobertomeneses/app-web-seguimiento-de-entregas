// Precomputes the simulator's street routes once with the public OSRM server (ADR 0011) and writes them to
// api/data/routes/routes.json. Run by hand: `npx tsx src/simulator/build-routes.ts [--force]` from api/.
// One request per leg with a pause between them, so a full run stays well inside OSRM's usage policy.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import data from '../../seed/data/jacaranda.json' with { type: 'json' };
import { ROUTES_ATTRIBUTION, type RouteFeature, type RouteCollection } from './routes.js';

const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving';
const PAUSE_MS = 1_100;
const USER_AGENT = 'faro-route-builder/0.1 (portfolio demo; one-off precomputation)';
export const ROUTES_FILE = fileURLToPath(new URL('../../data/routes/routes.json', import.meta.url));

/**
 * The legs of the demo day: every driver leaves the depot for their first order; four of them then go on from that
 * address to the next one (the origin–destination pairs planned in F0).
 */
export const legs: ReadonlyArray<{ driverKey: string; fromKey: string; toKey: string }> = [
  { driverKey: 'rep-1', fromKey: 'depot', toKey: 'dir-035' },
  { driverKey: 'rep-2', fromKey: 'depot', toKey: 'dir-040' },
  { driverKey: 'rep-3', fromKey: 'depot', toKey: 'dir-018' },
  { driverKey: 'rep-4', fromKey: 'depot', toKey: 'dir-017' },
  { driverKey: 'rep-5', fromKey: 'depot', toKey: 'dir-008' },
  { driverKey: 'rep-5', fromKey: 'dir-008', toKey: 'dir-033' },
  { driverKey: 'rep-6', fromKey: 'depot', toKey: 'dir-026' },
  { driverKey: 'rep-6', fromKey: 'dir-026', toKey: 'dir-016' },
  { driverKey: 'rep-7', fromKey: 'depot', toKey: 'dir-010' },
  { driverKey: 'rep-7', fromKey: 'dir-010', toKey: 'dir-038' },
  { driverKey: 'rep-8', fromKey: 'depot', toKey: 'dir-024' },
  { driverKey: 'rep-8', fromKey: 'dir-024', toKey: 'dir-019' },
];

function place(key: string): { lat: number; lng: number } {
  if (key === 'depot') return data.depot;
  const a = data.addresses.find((x) => x.key === key);
  if (!a) throw new Error(`unknown address ${key}`);
  return a;
}

interface OsrmAnswer {
  code: string;
  message?: string;
  routes?: Array<{ distance: number; duration: number; geometry: { type: 'LineString'; coordinates: [number, number][] } }>;
}

async function fetchLeg(from: { lat: number; lng: number }, to: { lat: number; lng: number }) {
  const url = `${OSRM_URL}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`OSRM answered HTTP ${res.status}`);
  const body = (await res.json()) as OsrmAnswer;
  const route = body.routes?.[0];
  if (body.code !== 'Ok' || !route) throw new Error(`OSRM answered ${body.code}${body.message ? `: ${body.message}` : ''}`);
  return route;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

async function main() {
  if (existsSync(ROUTES_FILE) && !process.argv.includes('--force')) {
    console.log(`build-routes: ${ROUTES_FILE} already exists; pass --force to query OSRM again`);
    return;
  }
  const features: RouteFeature[] = [];
  for (const [i, leg] of legs.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_MS));
    const route = await fetchLeg(place(leg.fromKey), place(leg.toKey));
    features.push({
      type: 'Feature',
      properties: {
        id: `${leg.driverKey}:${leg.fromKey}>${leg.toKey}`,
        driverKey: leg.driverKey,
        fromKey: leg.fromKey,
        orderAddressKey: leg.toKey,
        distanceM: Math.round(route.distance),
        durationS: Math.round(route.duration),
      },
      geometry: { type: 'LineString', coordinates: route.geometry.coordinates.map(([lng, lat]) => [round6(lng), round6(lat)]) },
    });
    console.log(`build-routes: ${leg.driverKey} ${leg.fromKey} → ${leg.toKey}: ${Math.round(route.distance)} m, ${route.geometry.coordinates.length} points`);
  }
  const collection: RouteCollection = {
    type: 'FeatureCollection',
    attribution: ROUTES_ATTRIBUTION,
    generatedAt: new Date().toISOString(),
    profile: 'driving (OSRM public demo server, car profile for every vehicle)',
    features,
  };
  mkdirSync(dirname(ROUTES_FILE), { recursive: true });
  writeFileSync(ROUTES_FILE, `${JSON.stringify(collection, null, 1)}\n`);
  console.log(`build-routes: ${features.length} routes written with ${legs.length} requests`);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('simulator/build-routes.ts')) {
  main().catch((err: unknown) => {
    // Nothing is written on failure: half a set of routes would leave some drivers without one.
    console.error(`build-routes: stopped, no file written: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
