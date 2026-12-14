// Simulator pieces that need no network or database (docs/flows.md §8, ADR 0011): interpolation along a route,
// heading, advance by speed, projection, SIM_DROP parsing and the outbox that resends a cut in order.
import type { Position } from '@faro/contracts';
import { describe, expect, it } from 'vitest';
import { distanceM } from '../src/domain/geo.js';
import { ARRIVED_WITHIN_M, step } from '../src/simulator/mover.js';
import { DEFAULT_DROP_START_S, isDropping, parseDrops, parseOptions } from '../src/simulator/options.js';
import { Outbox } from '../src/simulator/outbox.js';
import { advance, bearing, headingAt, loadRoutes, pointAt, project, speedMpsOf, toPath } from '../src/simulator/routes.js';

// An L-shaped route in Buenos Aires: ~111 m north, then ~92 m east, with a repeated vertex at the corner.
const A: [number, number] = [-58.44, -34.6];
const B: [number, number] = [-58.44, -34.599];
const C: [number, number] = [-58.439, -34.599];
const path = toPath([A, B, B, C]);
const first = distanceM({ lng: A[0], lat: A[1] }, { lng: B[0], lat: B[1] });

describe('route geometry', () => {
  it('measures the path and keeps cumulative distances', () => {
    expect(path.cum).toHaveLength(4);
    expect(path.cum[1]).toBeCloseTo(first, 6);
    expect(path.cum[2]).toBe(path.cum[1]);
    expect(path.length).toBeGreaterThan(200);
    expect(path.length).toBeLessThan(210);
  });

  it('interpolates points by distance and clamps to the ends', () => {
    expect(pointAt(path, 0)).toEqual({ lat: A[1], lng: A[0] });
    const half = pointAt(path, first / 2);
    expect(half.lng).toBeCloseTo(A[0], 9);
    expect(half.lat).toBeCloseTo((A[1] + B[1]) / 2, 9);
    expect(pointAt(path, -10)).toEqual(pointAt(path, 0));
    const end = pointAt(path, path.length + 50);
    expect(end.lat).toBeCloseTo(C[1], 9);
    expect(end.lng).toBeCloseTo(C[0], 9);
  });

  it('computes bearings clockwise from north in [0, 360)', () => {
    const o = { lat: -34.6, lng: -58.44 };
    expect(bearing(o, { lat: -34.59, lng: -58.44 })).toBeCloseTo(0, 0);
    expect(bearing(o, { lat: -34.6, lng: -58.43 })).toBeCloseTo(90, 0);
    expect(bearing(o, { lat: -34.61, lng: -58.44 })).toBeCloseTo(180, 0);
    expect(bearing(o, { lat: -34.6, lng: -58.45 })).toBeCloseTo(270, 0);
    expect(bearing(o, { lat: -34.59, lng: -58.440001 })).toBeLessThan(360);
  });

  it('gives the heading of the segment ahead, skipping repeated vertices', () => {
    expect(headingAt(path, 10)).toBeCloseTo(0, 0);
    expect(headingAt(path, first)).toBeCloseTo(90, 0); // at the corner the next real segment counts
    expect(headingAt(path, path.length)).toBeCloseTo(90, 0);
    expect(headingAt(toPath([A]), 0)).toBeNull();
    expect(headingAt(toPath([A, A]), 0)).toBeNull();
  });

  it('projects a nearby position onto the distance along the path', () => {
    const beside = { lat: (A[1] + B[1]) / 2, lng: A[0] - 0.0002 }; // ~18 m west of the first leg
    expect(project(path, beside)).toBeCloseTo(first / 2, 0);
    expect(project(path, { lat: C[1], lng: C[0] + 0.001 })).toBeCloseTo(path.length, 6);
  });
});

describe('advance by speed', () => {
  it('moves speed × time and never past the end', () => {
    expect(advance(0, 10, 3, 100)).toBe(30);
    expect(advance(90, 10, 3, 100)).toBe(100);
    expect(advance(-5, 10, 1, 100)).toBe(10);
    expect(advance(20, -3, 1, 100)).toBe(20);
  });

  it('uses the same average speeds as the ETA', () => {
    expect(speedMpsOf('moto')).toBeCloseTo(25 / 3.6, 9);
    expect(speedMpsOf('bike')).toBeCloseTo(15 / 3.6, 9);
    expect(speedMpsOf('car')).toBeCloseTo(20 / 3.6, 9);
  });

  it('steps along the route and reports arrival near the end', () => {
    const s1 = step(path, 0, 10, 1);
    expect(s1.along).toBe(10);
    expect(s1.arrived).toBe(false);
    expect(s1.heading).toBeCloseTo(0, 0);
    const s2 = step(path, path.length - ARRIVED_WITHIN_M - 1, 10, 1);
    expect(s2.arrived).toBe(true);
    expect(s2.along).toBe(path.length);
  });
});

describe('precomputed routes', () => {
  it('has a route for every driver, with attribution and the length OSRM reported', () => {
    const routes = loadRoutes();
    expect(routes.attribution).toMatch(/OpenStreetMap/);
    expect(routes.attribution).toMatch(/ODbL|Open Database License/);
    expect(new Set(routes.features.map((f) => f.properties.driverKey)).size).toBe(8);
    for (const f of routes.features) {
      const p = toPath(f.geometry.coordinates);
      expect(Math.abs(p.length - f.properties.distanceM)).toBeLessThan(f.properties.distanceM * 0.02);
    }
  });
});

describe('SIM_DROP and options', () => {
  it('parses cuts with and without a start', () => {
    const d = parseDrops('rep-3:20, rep-5:30@40');
    expect(d.get('rep-3')).toEqual({ seconds: 20, startS: DEFAULT_DROP_START_S });
    expect(d.get('rep-5')).toEqual({ seconds: 30, startS: 40 });
    expect(parseDrops(undefined).size).toBe(0);
    expect(() => parseDrops('rep-3')).toThrow(/SIM_DROP/);
  });

  it('knows when a driver is cut off', () => {
    const w = { startS: 15, seconds: 20 };
    expect(isDropping(w, 14.9)).toBe(false);
    expect(isDropping(w, 15)).toBe(true);
    expect(isDropping(w, 34.9)).toBe(true);
    expect(isDropping(w, 35)).toBe(false);
    expect(isDropping(undefined, 20)).toBe(false);
  });

  it('reads the environment with defaults', () => {
    const o = parseOptions({ PORT: '4101' });
    expect(o).toMatchObject({ apiUrl: 'http://localhost:4101', speed: 1, latencyLog: null, durationS: null, drivers: null });
    expect(parseOptions({ SIM_API_URL: 'http://x:1/', SIM_SPEED: '10', SIM_DRIVERS: 'rep-1,rep-2' }))
      .toMatchObject({ apiUrl: 'http://x:1', speed: 10, drivers: ['rep-1', 'rep-2'] });
    expect(() => parseOptions({ SIM_SPEED: '0' })).toThrow(/SIM_SPEED/);
  });
});

describe('outbox during a cut', () => {
  const reading = (i: number): Omit<Position, 'seq'> => ({
    lat: -34.6, lng: -58.44 + i * 1e-5, heading: 90, speedMps: 5, accuracyM: 5, recordedAt: new Date(1_000 * i).toISOString(),
  });

  it('numbers after the server lastSeq and never reuses a seq', () => {
    const box = new Outbox();
    box.syncLastSeq(40);
    expect(box.push(reading(1)).seq).toBe(41);
    box.syncLastSeq(10); // an older answer does not move it back
    expect(box.push(reading(2)).seq).toBe(42);
  });

  it('keeps what was not confirmed and resends it in order, without gaps', () => {
    const box = new Outbox(40);
    for (let i = 0; i < 25; i++) box.push(reading(i)); // 41..65 queued while the network is down
    expect(box.size).toBe(25);
    const first = box.batch(10);
    expect(first.map((p) => p.seq)).toEqual([41, 42, 43, 44, 45, 46, 47, 48, 49, 50]);
    expect(box.confirm(50)).toBe(10);
    const rest = box.batch();
    expect(rest[0]!.seq).toBe(51);
    expect(rest.at(-1)!.seq).toBe(65);
    expect(rest.every((p, i) => i === 0 || p.seq === rest[i - 1]!.seq + 1)).toBe(true);
    expect(box.confirm(65)).toBe(15);
    expect(box.size).toBe(0);
  });

  it('keeps a batch whose ack never came and sends it again', () => {
    const box = new Outbox();
    box.push(reading(1));
    box.push(reading(2));
    const sent = box.batch();
    // no confirm: the ack timed out
    box.push(reading(3));
    expect(box.batch().map((p) => p.seq)).toEqual([...sent.map((p) => p.seq), 3]);
  });

  it('caps a batch at the contract maximum', () => {
    const box = new Outbox();
    for (let i = 0; i < 600; i++) box.push(reading(i));
    expect(box.batch()).toHaveLength(500);
  });
});
