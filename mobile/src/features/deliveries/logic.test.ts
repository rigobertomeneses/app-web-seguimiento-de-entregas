import { describe, expect, it } from '@jest/globals';
import type { Order, OrderStatus } from '@faro/contracts';
import {
  canFail, dayCounts, distanceMetres, etaMinutes, formatDistance, historyItems, initials, localDay, mergeOrders, primaryActionFor,
  splitDeliveries, stateChangeBlock,
} from './logic';

function order(id: number, status: OrderStatus, over: Partial<Order> = {}): Order {
  return {
    id,
    code: `JE-${1000 + id}`,
    status,
    recipientName: 'Daniel Correa',
    address: { street: 'Humboldt', number: '1950', area: 'Palermo', lat: -34.58, lng: -58.43 },
    windowStart: '2026-12-14T17:00:00Z',
    windowEnd: '2026-12-14T18:00:00Z',
    driverId: 1,
    eta: null,
    delayed: false,
    createdAt: '2026-12-14T12:00:00Z',
    updatedAt: '2026-12-14T12:00:00Z',
    ...over,
  };
}

describe('primaryActionFor', () => {
  it('offers one action per active state', () => {
    expect(primaryActionFor('assigned')).toBe('pickup');
    expect(primaryActionFor('picked_up')).toBe('start');
    expect(primaryActionFor('in_transit')).toBe('deliver');
  });

  it('offers nothing for other states', () => {
    for (const s of ['created', 'delivered', 'cancelled', 'failed'] as const) expect(primaryActionFor(s)).toBeNull();
  });

  it('lets the driver fail only with the parcel in hand', () => {
    expect(canFail('assigned')).toBe(false);
    expect(canFail('picked_up')).toBe(true);
    expect(canFail('in_transit')).toBe(true);
    expect(canFail('delivered')).toBe(false);
  });
});

describe('splitDeliveries', () => {
  it('puts the most advanced order on top and the assigned ones after it, by window', () => {
    const late = order(1, 'assigned', { windowStart: '2026-12-14T19:00:00Z' });
    const early = order(2, 'assigned', { windowStart: '2026-12-14T16:00:00Z' });
    const onTheWay = order(3, 'in_transit', { windowStart: '2026-12-14T18:00:00Z' });
    const { active, next } = splitDeliveries([late, early, onTheWay]);
    expect(active?.id).toBe(3);
    expect(next.map((o) => o.id)).toEqual([2, 1]);
  });

  it('prefers picked_up over assigned', () => {
    const { active } = splitDeliveries([order(1, 'assigned', { windowStart: '2026-12-14T10:00:00Z' }), order(2, 'picked_up')]);
    expect(active?.id).toBe(2);
  });

  it('leaves finished and cancelled orders out', () => {
    const { active, next } = splitDeliveries([order(1, 'delivered'), order(2, 'failed'), order(3, 'cancelled')]);
    expect(active).toBeNull();
    expect(next).toEqual([]);
  });

  it('breaks window ties by id', () => {
    const { active, next } = splitDeliveries([order(5, 'assigned'), order(4, 'assigned'), order(6, 'assigned')]);
    expect(active?.id).toBe(4);
    expect(next.map((o) => o.id)).toEqual([5, 6]);
  });
});

describe('history and counts', () => {
  it('lists delivered and failed, newest first', () => {
    const items = historyItems([
      order(1, 'delivered', { updatedAt: '2026-12-14T13:00:00Z' }),
      order(2, 'in_transit'),
      order(3, 'failed', { updatedAt: '2026-12-14T15:00:00Z' }),
      order(4, 'cancelled'),
    ]);
    expect(items.map((o) => o.id)).toEqual([3, 1]);
  });

  it('counts the day without cancelled orders', () => {
    expect(dayCounts([order(1, 'delivered'), order(2, 'failed'), order(3, 'assigned'), order(4, 'cancelled')])).toEqual({ total: 3, finished: 2 });
  });

  it('merges live orders over loaded ones when they are newer', () => {
    const loaded = [order(1, 'assigned', { updatedAt: '2026-12-14T12:00:00Z' }), order(2, 'delivered')];
    const live = [order(1, 'picked_up', { updatedAt: '2026-12-14T12:05:00Z' }), order(3, 'assigned')];
    const merged = mergeOrders(loaded, live);
    expect(merged.find((o) => o.id === 1)?.status).toBe('picked_up');
    expect(merged.map((o) => o.id).sort()).toEqual([1, 2, 3]);
  });

  it('keeps the loaded order when the live copy is older', () => {
    const merged = mergeOrders([order(1, 'delivered', { updatedAt: '2026-12-14T13:00:00Z' })], [order(1, 'in_transit', { updatedAt: '2026-12-14T12:00:00Z' })]);
    expect(merged[0]?.status).toBe('delivered');
  });
});

describe('stateChangeBlock', () => {
  it('blocks without a socket and while the sync is pending', () => {
    expect(stateChangeBlock({ socket: 'offline', synced: false })).toBe('offline');
    expect(stateChangeBlock({ socket: 'connecting', synced: false })).toBe('offline');
    expect(stateChangeBlock({ socket: 'online', synced: false })).toBe('syncing');
    expect(stateChangeBlock({ socket: 'online', synced: true })).toBeNull();
  });
});

describe('formatting', () => {
  it('rounds the ETA to whole minutes and never shows less than one', () => {
    const now = new Date('2026-12-14T17:00:00Z');
    expect(etaMinutes({ at: '2026-12-14T17:07:40Z', remainingM: 2000, approximate: true }, now)).toBe(8);
    expect(etaMinutes({ at: '2026-12-14T16:59:00Z', remainingM: 0, approximate: true }, now)).toBe(1);
    expect(etaMinutes(null, now)).toBeNull();
  });

  it('shows metres under a kilometre and one decimal above', () => {
    expect(formatDistance(846, 'es')).toBe('850 m');
    expect(formatDistance(1140, 'es')).toBe('1,1 km');
    expect(formatDistance(1140, 'en')).toBe('1.1 km');
  });

  it('computes the local day of an instant', () => {
    expect(localDay(new Date('2026-12-15T02:30:00Z'), 'America/Argentina/Buenos_Aires')).toBe('2026-12-14');
    expect(localDay(new Date('2026-12-15T03:30:00Z'), 'America/Argentina/Buenos_Aires')).toBe('2026-12-15');
  });

  it('builds initials for the marker', () => {
    expect(initials('Diego Molina')).toBe('DM');
    expect(initials('Diego Alberto Molina')).toBe('DM');
    expect(initials('Diego')).toBe('DI');
    expect(initials('  ')).toBe('');
  });
});

describe('distanceMetres', () => {
  it('is zero for the same point and about 1.1 km for one hundredth of a degree of latitude', () => {
    const a = { lat: -34.58, lng: -58.43 };
    expect(distanceMetres(a, a)).toBe(0);
    expect(Math.round(distanceMetres(a, { lat: -34.59, lng: -58.43 }))).toBe(1112);
  });
});
