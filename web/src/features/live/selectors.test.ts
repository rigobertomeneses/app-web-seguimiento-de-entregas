import { describe, expect, it } from 'vitest';
import { driver, order } from './fixtures';
import { percentile, LatencyWindow } from './latency';
import { driverLook, groupOrders, indicators, initials, secondsSince, sortedDrivers } from './selectors';
import type { LiveDriver } from './state';

const live = (d: LiveDriver[], o = [order()]) => ({
  drivers: Object.fromEntries(d.map((x) => [x.id, x])),
  orders: Object.fromEntries(o.map((x) => [x.id, x])),
});
const ld = (over: Partial<LiveDriver> = {}): LiveDriver => ({ ...driver(), lastSeq: null, ...over });

describe('driverLook', () => {
  it('maps status and active order to one look', () => {
    const orders = { 10: order({ status: 'picked_up', driverId: 1 }) };
    expect(driverLook(ld(), {})).toBe('free');
    expect(driverLook(ld({ status: 'offline' }), {})).toBe('offline');
    expect(driverLook(ld({ onShift: false, status: 'offline' }), {})).toBe('off_shift');
    expect(driverLook(ld({ status: 'busy', activeOrderId: 10 }), orders)).toBe('picked_up');
    expect(driverLook(ld({ status: 'busy', activeOrderId: null }), {})).toBe('assigned');
  });
});

describe('groups and indicators', () => {
  const orders = [
    order({ id: 1, code: 'JE-1047', status: 'created' }),
    order({ id: 2, code: 'JE-1045', status: 'in_transit', delayed: true, driverId: 1 }),
    order({ id: 3, code: 'JE-1044', status: 'assigned', driverId: 2 }),
    order({ id: 4, code: 'JE-1040', status: 'delivered', delayed: true }),
  ];
  const state = live([ld({ id: 1, status: 'busy' }), ld({ id: 2, status: 'busy' }), ld({ id: 3 }), ld({ id: 4, status: 'offline' })], orders);

  it('counts the indicators of the top bar', () => {
    expect(indicators(state)).toMatchObject({
      total: 4, active: 3, unassigned: 1, inTransit: 1, done: 1, delayed: 1, drivers: 4, freeDrivers: 1, noSignal: 1,
    });
  });

  it('groups by tab with delayed first', () => {
    const g = groupOrders(state, 'active');
    expect(g.unassigned.map((o) => o.code)).toEqual(['JE-1047']);
    expect(g.ongoing.map((o) => o.code)).toEqual(['JE-1045', 'JE-1044']);
    expect(g.done).toEqual([]);
    expect(groupOrders(state, 'done').done.map((o) => o.code)).toEqual(['JE-1040']);
  });

  it('filters by code, recipient, area or driver name', () => {
    expect(groupOrders(state, 'active', 'je-1044').ongoing).toHaveLength(1);
    expect(groupOrders(state, 'active', 'palermo').unassigned).toHaveLength(1);
    expect(groupOrders(state, 'active', 'nadie').ongoing).toHaveLength(0);
  });

  it('lists free drivers first', () => {
    expect(sortedDrivers(state).map((d) => d.id)[0]).toBe(3);
  });
});

describe('helpers', () => {
  it('initials', () => {
    expect(initials('Florencia Ríos')).toBe('FR');
    expect(initials('Ana María Paz')).toBe('AP');
    expect(initials('Lucía')).toBe('L');
  });

  it('secondsSince', () => {
    expect(secondsSince('2026-12-14T17:00:00Z', Date.parse('2026-12-14T17:00:04.4Z'))).toBe(4);
    expect(secondsSince(null, 0)).toBeNull();
    expect(secondsSince('2026-12-14T17:00:10Z', Date.parse('2026-12-14T17:00:00Z'))).toBe(0);
  });

  it('p95 over a rolling window', () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([100, 200, 300, 400], 95)).toBe(400);
    const w = new LatencyWindow(3);
    [-5, 100, 200, 300, 400].forEach((ms) => w.add(ms));
    expect(w.count).toBe(3);
    expect(w.p95()).toBe(400);
  });
});
