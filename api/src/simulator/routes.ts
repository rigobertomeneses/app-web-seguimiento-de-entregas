// The precomputed routes (api/data/routes/routes.json, ADR 0011) and the geometry the simulator and the demo seed
// need on them: points along a polyline by distance, heading, projection of a position and advance by speed.
// Pure functions, no network: test/simulator.test.ts covers them.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { LatLng, Vehicle } from '@faro/contracts';
import { distanceM } from '../domain/geo.js';
import { AVERAGE_SPEED_KMH } from '../orders/eta.js';

export const ROUTES_ATTRIBUTION =
  'Route data © OpenStreetMap contributors, available under the Open Database License (ODbL) — openstreetmap.org/copyright. Routes calculated with OSRM (project-osrm.org).';

export interface RouteProperties {
  id: string;
  driverKey: string;
  fromKey: string;
  orderAddressKey: string;
  distanceM: number;
  durationS: number;
}
export interface RouteFeature {
  type: 'Feature';
  properties: RouteProperties;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
}
export interface RouteCollection {
  type: 'FeatureCollection';
  attribution: string;
  generatedAt: string;
  profile: string;
  features: RouteFeature[];
}

export const DEFAULT_ROUTES_FILE = fileURLToPath(new URL('../../data/routes/routes.json', import.meta.url));

export function loadRoutes(file = DEFAULT_ROUTES_FILE): RouteCollection {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`no routes at ${file}: run src/simulator/build-routes.ts once (it queries OSRM)`);
  }
  const parsed = JSON.parse(raw) as RouteCollection;
  if (parsed.type !== 'FeatureCollection' || !Array.isArray(parsed.features)) throw new Error(`${file} is not a FeatureCollection`);
  return parsed;
}

/** A polyline with the distance from its start to each vertex. */
export interface Path {
  points: LatLng[];
  /** cum[i] = metres from points[0] to points[i] */
  cum: number[];
  length: number;
}

export function toPath(coordinates: ReadonlyArray<readonly [number, number]>): Path {
  if (coordinates.length === 0) throw new Error('empty route');
  const points = coordinates.map(([lng, lat]) => ({ lat, lng }));
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1]! + distanceM(points[i - 1]!, points[i]!));
  return { points, cum, length: cum.at(-1)! };
}

/** Index i of the segment [i, i+1] that contains distance d (the last one when d is at the end). */
function segmentAt(path: Path, d: number): number {
  let lo = 0;
  let hi = path.points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path.cum[mid]! <= d) lo = mid;
    else hi = mid;
  }
  return lo;
}

const clamp = (d: number, path: Path) => Math.min(Math.max(d, 0), path.length);

/** The point `d` metres along the path, interpolated between vertices; clamped to the ends. */
export function pointAt(path: Path, d: number): LatLng {
  if (path.points.length === 1) return path.points[0]!;
  const x = clamp(d, path);
  const i = segmentAt(path, x);
  const a = path.points[i]!;
  const b = path.points[i + 1] ?? a;
  const span = path.cum[i + 1]! - path.cum[i]!;
  const t = span > 0 ? (x - path.cum[i]!) / span : 0;
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

/** Initial bearing from a to b in degrees, 0 = north, clockwise, in [0, 360). */
export function bearing(a: LatLng, b: LatLng): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return Math.round(((deg + 360) % 360) * 10) / 10 % 360;
}

/**
 * Heading of travel at distance d: the bearing of the segment ahead. Zero-length segments (repeated vertices) are
 * skipped; at the very end the last real segment counts. null for a path without any length.
 */
export function headingAt(path: Path, d: number): number | null {
  if (path.length === 0) return null;
  const x = clamp(d, path);
  const n = path.points.length;
  let i = x >= path.length ? n - 2 : segmentAt(path, x);
  while (i < n - 1 && path.cum[i + 1]! - path.cum[i]! === 0) i++;
  if (i >= n - 1) {
    i = n - 2;
    while (i > 0 && path.cum[i + 1]! - path.cum[i]! === 0) i--;
  }
  return bearing(path.points[i]!, path.points[i + 1]!);
}

/** Distance along the path of the point nearest to p (local flat projection, fine at city scale). */
export function project(path: Path, p: LatLng): number {
  const k = Math.cos((p.lat * Math.PI) / 180);
  let best = { dist2: Infinity, along: 0 };
  for (let i = 0; i < path.points.length - 1; i++) {
    const a = path.points[i]!;
    const b = path.points[i + 1]!;
    const bx = (b.lng - a.lng) * k;
    const by = b.lat - a.lat;
    const px = (p.lng - a.lng) * k;
    const py = p.lat - a.lat;
    const len2 = bx * bx + by * by;
    const t = len2 > 0 ? Math.min(1, Math.max(0, (px * bx + py * by) / len2)) : 0;
    const dx = px - t * bx;
    const dy = py - t * by;
    const dist2 = dx * dx + dy * dy;
    if (dist2 < best.dist2) best = { dist2, along: path.cum[i]! + t * (path.cum[i + 1]! - path.cum[i]!) };
  }
  return best.along;
}

/** Average city speed of the vehicle in m/s, the same figure the ETA uses (ADR 0010). */
export const speedMpsOf = (vehicle: Vehicle) => AVERAGE_SPEED_KMH[vehicle] / 3.6;

/** New distance along a path of `length` after `seconds` at `speedMps`, never past the end. */
export function advance(along: number, speedMps: number, seconds: number, length: number): number {
  return Math.min(length, Math.max(0, along) + Math.max(0, speedMps) * Math.max(0, seconds));
}
