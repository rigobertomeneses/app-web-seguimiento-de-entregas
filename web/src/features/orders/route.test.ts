import { describe, expect, it } from 'vitest';
import { driver } from '../live/fixtures';
import { availableActions } from './actions';
import { distanceM, eligibleFirst, formatDistance, localCandidates } from './candidates';
import { appendRoute, buildRouteLines, type RoutePoint } from './route';

const p = (lat: number, lng: number, s: number): RoutePoint => ({ lat, lng, recordedAt: `2026-12-14T17:00:${String(s).padStart(2, '0')}Z` });
const destination = { lat: -34.585, lng: -58.433 };

describe('route: travelled and pending', () => {
  const route = [p(-34.6, -58.44, 1), p(-34.595, -58.437, 5), p(-34.595, -58.437, 6), p(-34.59, -58.435, 9)];

  it('in transit: solid route of the positions received, dashed from the last one to the destination', () => {
    const r = buildRouteLines({ route, live: null, destination, status: 'in_transit' });
    expect(r.done).toEqual([
      [-58.44, -34.6],
      [-58.437, -34.595],
      [-58.435, -34.59],
    ]);
    expect(r.pending).toEqual([
      [-58.435, -34.59],
      [-58.433, -34.585],
    ]);
    expect(r.current).toEqual(route[3]);
  });

  it('a newer live position extends the route and moves the start of the pending leg', () => {
    const r = buildRouteLines({ route, live: p(-34.588, -58.434, 12), destination, status: 'picked_up' });
    expect(r.done.at(-1)).toEqual([-58.434, -34.588]);
    expect(r.pending[0]).toEqual([-58.434, -34.588]);
  });

  it('an older live position does not draw the line backwards', () => {
    const r = buildRouteLines({ route, live: p(-34.7, -58.5, 2), destination, status: 'in_transit' });
    expect(r.done.at(-1)).toEqual([-58.435, -34.59]);
  });

  it('nothing pending once finished, before pickup, or without any position', () => {
    for (const status of ['delivered', 'failed', 'cancelled', 'assigned', 'created'] as const) {
      expect(buildRouteLines({ route, live: null, destination, status }).pending).toEqual([]);
    }
    expect(buildRouteLines({ route: [], live: null, destination, status: 'in_transit' })).toEqual({ done: [], pending: [], current: null });
  });

  it('appendRoute keeps order and returns the same array when nothing is new', () => {
    expect(appendRoute(route, [p(0, 0, 3)])).toBe(route);
    expect(appendRoute(route, [p(1, 1, 10), p(2, 2, 10), p(3, 3, 11)]).slice(-2)).toEqual([p(1, 1, 10), p(3, 3, 11)]);
    expect(appendRoute([], [p(1, 1, 1)])).toEqual([p(1, 1, 1)]);
  });
});

describe('candidates of a new order (same rule as the API)', () => {
  const now = Date.parse('2026-12-14T17:00:30Z');
  const near = driver({ id: 2, name: 'Sofía Quiroga', position: { lat: -34.586, lng: -58.433, heading: null, recordedAt: '2026-12-14T17:00:20Z' }, lastSeenAt: '2026-12-14T17:00:20Z' });
  const far = driver({ id: 1, lastSeenAt: '2026-12-14T17:00:20Z' });
  const busy = driver({ id: 3, status: 'busy', activeOrderId: 43, lastSeenAt: '2026-12-14T17:00:20Z' });
  const silent = driver({ id: 4, lastSeenAt: '2026-12-14T16:59:00Z' });
  const offShift = driver({ id: 5, onShift: false, status: 'offline' });
  const noPos = driver({ id: 6, position: null, lastSeenAt: '2026-12-14T17:00:20Z' });

  it('nearest first, with eligibility and the reason', () => {
    const c = localCandidates([far, busy, silent, offShift, noPos, near], destination, now);
    expect(c[0]).toMatchObject({ driver: { id: 2 }, eligible: true, reason: null });
    expect(c.at(-1)).toMatchObject({ driver: { id: 6 }, distanceM: null, eligible: false, reason: 'no_position' });
    const reasons = Object.fromEntries(c.map((x) => [x.driver.id, x.reason]));
    expect(reasons).toEqual({ 1: null, 2: null, 3: 'busy', 4: 'offline', 5: 'off_shift', 6: 'no_position' });
  });

  it('shows eligible drivers first, keeping the distance order inside each group', () => {
    const c = eligibleFirst(localCandidates([far, busy, silent, offShift, noPos, near], destination, now));
    expect(c.map((x) => x.driver.id)).toEqual([2, 1, 3, 4, 5, 6]);
  });

  it('distance in a straight line, formatted per locale', () => {
    expect(Math.round(distanceM({ lat: -34.6, lng: -58.43 }, { lat: -34.59, lng: -58.43 }))).toBe(1112);
    expect(formatDistance(1112, 'es')).toBe('1,1 km');
    expect(formatDistance(1112, 'en')).toBe('1.1 km');
    expect(formatDistance(846, 'es')).toBe('850 m');
  });
});

describe('actions by state', () => {
  it('offers only what the transition table allows a dispatcher', () => {
    expect(availableActions('created')).toEqual(['autoAssign', 'chooseDriver', 'cancel', 'regenerateLink']);
    expect(availableActions('assigned')).toEqual(['unassign', 'cancel', 'regenerateLink']);
    expect(availableActions('in_transit')).toEqual(['fail', 'regenerateLink']);
    expect(availableActions('delivered')).toEqual([]);
  });
});
