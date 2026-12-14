import { describe, expect, it } from 'vitest';
import { driver, moved, order } from './fixtures';
import { initialLiveState, liveReducer, type LiveAction, type LiveState } from './state';

const run = (actions: LiveAction[], from: LiveState = initialLiveState) => actions.reduce(liveReducer, from);
const synced = (drivers = [driver()], orders = [order()]) => run([{ type: 'connected' }, { type: 'sync', drivers, orders }]);

describe('state:sync', () => {
  it('replaces drivers and orders and goes live', () => {
    const s = synced();
    expect(s.connection).toBe('live');
    expect(s.loaded).toBe(true);
    expect(s.stale).toBe(false);
    expect(Object.keys(s.drivers)).toEqual(['1']);
    expect(s.orders[10]?.code).toBe('JE-1042');
  });

  it('drops what the new answer no longer has (events lost while disconnected)', () => {
    const before = synced([driver(), driver({ id: 2, name: 'Sofía Quiroga' })], [order(), order({ id: 11, code: 'JE-1043' })]);
    const after = run([{ type: 'disconnected' }, { type: 'connected' }, { type: 'sync', drivers: [driver({ id: 2, name: 'Sofía Quiroga' })], orders: [order({ id: 11, code: 'JE-1043', status: 'assigned' })] }], before);
    expect(Object.keys(after.drivers)).toEqual(['2']);
    expect(Object.keys(after.orders)).toEqual(['11']);
    expect(after.orders[11]?.status).toBe('assigned');
  });

  it('keeps finished orders already known, so «Terminados» survives a reconnection', () => {
    const s = run([{ type: 'order_updated', order: order({ status: 'delivered', updatedAt: '2026-12-14T17:30:00Z' }) }], synced());
    const after = run([{ type: 'sync', drivers: [driver()], orders: [] }], s);
    expect(after.orders[10]?.status).toBe('delivered');
  });

  it('resets the driver seq: the sync answer carries none', () => {
    const s = run([{ type: 'driver_moved', payload: moved({ seq: 50 }) }], synced());
    expect(s.drivers[1]?.lastSeq).toBe(50);
    const after = run([{ type: 'sync', drivers: [driver()], orders: [] }], s);
    expect(after.drivers[1]?.lastSeq).toBeNull();
  });

  it('clears a previous sync error', () => {
    const s = run([{ type: 'connected' }, { type: 'sync_failed', code: 'sync_timeout' }]);
    expect(s.syncError).toBe('sync_timeout');
    expect(s.loaded).toBe(false);
    expect(run([{ type: 'sync', drivers: [], orders: [] }], s).syncError).toBeNull();
  });
});

describe('driver:moved', () => {
  it('moves the driver and records the seq', () => {
    const s = run([{ type: 'driver_moved', payload: moved({ seq: 41, lat: -34.6, lng: -58.41, heading: 180 }) }], synced());
    expect(s.drivers[1]?.position).toMatchObject({ lat: -34.6, lng: -58.41, heading: 180 });
    expect(s.drivers[1]?.lastSeq).toBe(41);
  });

  it('never goes back with a lower or repeated seq', () => {
    const s = run(
      [
        { type: 'driver_moved', payload: moved({ seq: 50, lat: -34.61 }) },
        { type: 'driver_moved', payload: moved({ seq: 45, lat: -34.5 }) },
        { type: 'driver_moved', payload: moved({ seq: 50, lat: -34.4 }) },
      ],
      synced(),
    );
    expect(s.drivers[1]?.lastSeq).toBe(50);
    expect(s.drivers[1]?.position?.lat).toBe(-34.61);
  });

  it('right after a sync, ignores a position older than the synced one', () => {
    const s = run([{ type: 'driver_moved', payload: moved({ seq: 3, recordedAt: '2026-12-14T16:59:00Z', lat: -34.7 }) }], synced());
    expect(s.drivers[1]?.position?.lat).toBe(-34.588);
    expect(s.drivers[1]?.lastSeq).toBeNull();
  });

  it('ignores unknown drivers and tracking-style payloads without driverId', () => {
    const base = synced();
    expect(run([{ type: 'driver_moved', payload: moved({ driverId: 99 }) }], base)).toBe(base);
    expect(run([{ type: 'driver_moved', payload: moved({ driverId: undefined }) }], base)).toBe(base);
  });
});

describe('disconnection', () => {
  it('marks the data stale and keeps the last known positions', () => {
    const s = run([{ type: 'driver_moved', payload: moved({ seq: 42, lat: -34.59 }) }, { type: 'disconnected' }], synced());
    expect(s.connection).toBe('reconnecting');
    expect(s.stale).toBe(true);
    expect(s.loaded).toBe(true);
    expect(s.drivers[1]?.position?.lat).toBe(-34.59);
  });

  it('counts reconnection attempts and stays stale until the next sync', () => {
    const s = run([{ type: 'disconnected' }, { type: 'reconnect_attempt', attempt: 3 }], synced());
    expect(s.attempt).toBe(3);
    const reconnected = run([{ type: 'connected' }], s);
    expect(reconnected.connection).toBe('syncing');
    expect(reconnected.stale).toBe(true);
    expect(reconnected.attempt).toBe(0);
    expect(run([{ type: 'sync', drivers: [driver()], orders: [] }], reconnected).stale).toBe(false);
  });
});

describe('driver:status and order:updated', () => {
  it('updates the driver status and last seen', () => {
    const s = run([{ type: 'driver_status', payload: { driverId: 1, status: 'offline', lastSeenAt: '2026-12-14T17:01:00Z' } }], synced());
    expect(s.drivers[1]).toMatchObject({ status: 'offline', lastSeenAt: '2026-12-14T17:01:00Z' });
  });

  it('upserts the order and links it to its driver', () => {
    const o = order({ status: 'assigned', driverId: 1, updatedAt: '2026-12-14T17:05:00Z' });
    const s = run([{ type: 'order_updated', order: o }], synced());
    expect(s.orders[10]?.status).toBe('assigned');
    expect(s.drivers[1]?.activeOrderId).toBe(10);
  });

  it('frees the driver when the order finishes', () => {
    const assigned = run([{ type: 'order_updated', order: order({ status: 'in_transit', driverId: 1, updatedAt: '2026-12-14T17:05:00Z' }) }], synced());
    const done = run([{ type: 'order_updated', order: order({ status: 'delivered', driverId: 1, updatedAt: '2026-12-14T17:20:00Z' }) }], assigned);
    expect(done.drivers[1]?.activeOrderId).toBeNull();
  });

  it('ignores an update older than the one it has', () => {
    const s = run([{ type: 'order_updated', order: order({ status: 'in_transit', updatedAt: '2026-12-14T17:10:00Z' }) }], synced());
    const late = run([{ type: 'order_updated', order: order({ status: 'assigned', updatedAt: '2026-12-14T17:05:00Z' }) }], s);
    expect(late.orders[10]?.status).toBe('in_transit');
  });
});

describe('automatic assignment', () => {
  it('tracks searching, failure and success', () => {
    let s = run([{ type: 'auto_assign_requested', orderId: 10 }], synced());
    expect(s.searching[10]).toBe(true);
    s = run([{ type: 'assignment_failed', orderId: 10 }], s);
    expect(s.searching[10]).toBeUndefined();
    expect(s.assignmentFailed[10]).toBe(true);
    s = run([{ type: 'order_updated', order: order({ status: 'assigned', driverId: 1, updatedAt: '2026-12-14T17:05:00Z' }) }], s);
    expect(s.assignmentFailed[10]).toBeUndefined();
  });
});

describe('finished_loaded', () => {
  it('adds the day\'s finished orders and keeps a newer copy already in the state', () => {
    const base = { id: 1, status: 'delivered', updatedAt: '2026-12-14T10:00:00Z' } as never;
    const newer = { id: 1, status: 'delivered', updatedAt: '2026-12-14T11:00:00Z' } as never;
    const other = { id: 2, status: 'failed', updatedAt: '2026-12-14T09:00:00Z' } as never;
    const withNewer = liveReducer(initialLiveState, { type: 'order_updated', order: newer });
    const next = liveReducer(withNewer, { type: 'finished_loaded', orders: [base, other] });
    expect(next.orders[1]).toBe(newer);
    expect(next.orders[2]).toBe(other);
  });
});
