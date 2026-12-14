// Live dispatch state: pure reducer, no React, no socket. The hook feeds it with socket events.
// Rules (docs/flows.md § 5, ADR 0007):
// - every `state:sync` answer REPLACES drivers and orders (events sent while disconnected are lost);
// - a `driver:moved` with a seq not newer than the last one applied never moves the marker back;
// - while disconnected the last known data stays, marked stale (drawn gray), until the next sync.
import { finalOrderStatuses, type Driver, type DriverMoved, type DriverStatus, type Order } from '@faro/contracts';

export type Connection = 'connecting' | 'syncing' | 'live' | 'reconnecting';

export interface LiveDriver extends Driver {
  /** Last `driver:moved` seq applied; null right after a sync (the sync answer carries no seq). */
  lastSeq: number | null;
}

export interface LiveState {
  connection: Connection;
  /** Reconnection attempt reported by the socket manager (0 when connected). */
  attempt: number;
  /** True while the data on screen may be outdated: disconnected, or connected but not synced yet. */
  stale: boolean;
  /** At least one sync answer has arrived since the panel opened. */
  loaded: boolean;
  /** Code of the last failed sync (contract ErrorCode or a client code such as `sync_timeout`). */
  syncError: string | null;
  drivers: Record<number, LiveDriver>;
  orders: Record<number, Order>;
  /** Orders whose automatic assignment found nobody (`assignment:failed`), until they change. */
  assignmentFailed: Record<number, true>;
  /** Orders with an automatic assignment requested and no answer yet. */
  searching: Record<number, true>;
}

export type LiveAction =
  | { type: 'connecting' }
  | { type: 'connected' }
  | { type: 'disconnected' }
  | { type: 'reconnect_attempt'; attempt: number }
  | { type: 'sync'; drivers: Driver[]; orders: Order[] }
  | { type: 'sync_failed'; code: string }
  | { type: 'driver_moved'; payload: DriverMoved }
  | { type: 'driver_status'; payload: { driverId: number; status: DriverStatus; lastSeenAt: string | null } }
  | { type: 'order_updated'; order: Order }
  | { type: 'finished_loaded'; orders: Order[] }
  | { type: 'assignment_failed'; orderId: number }
  | { type: 'auto_assign_requested'; orderId: number }
  | { type: 'auto_assign_rejected'; orderId: number };

export const initialLiveState: LiveState = {
  connection: 'connecting',
  attempt: 0,
  stale: true,
  loaded: false,
  syncError: null,
  drivers: {},
  orders: {},
  assignmentFailed: {},
  searching: {},
};

function without<T>(rec: Record<number, T>, id: number): Record<number, T> {
  if (!(id in rec)) return rec;
  const next = { ...rec };
  delete next[id];
  return next;
}

function isFinal(order: Order): boolean {
  return finalOrderStatuses.includes(order.status);
}

export function liveReducer(state: LiveState, action: LiveAction): LiveState {
  switch (action.type) {
    case 'connecting':
      return { ...state, connection: 'connecting', stale: true };

    case 'connected':
      // Connected but not synced: keep the old data stale until the sync answer replaces it.
      return { ...state, connection: 'syncing', attempt: 0, stale: true };

    case 'disconnected':
      return { ...state, connection: 'reconnecting', stale: true };

    case 'reconnect_attempt':
      return { ...state, connection: 'reconnecting', attempt: action.attempt, stale: true };

    case 'sync': {
      const drivers: Record<number, LiveDriver> = {};
      for (const d of action.drivers) drivers[d.id] = { ...d, lastSeq: null };
      const orders: Record<number, Order> = {};
      for (const o of action.orders) orders[o.id] = o;
      // Orders that finished during this session are not in the sync answer (it lists open orders):
      // keep the finished ones we already know so «Terminados» does not empty itself on every reconnection.
      for (const o of Object.values(state.orders)) if (isFinal(o) && !orders[o.id]) orders[o.id] = o;
      const assignmentFailed: Record<number, true> = {};
      for (const id of Object.keys(state.assignmentFailed).map(Number)) {
        if (orders[id]?.status === 'created') assignmentFailed[id] = true;
      }
      return {
        ...state,
        connection: 'live',
        attempt: 0,
        stale: false,
        loaded: true,
        syncError: null,
        drivers,
        orders,
        assignmentFailed,
        searching: {},
      };
    }

    case 'sync_failed':
      return { ...state, syncError: action.code, stale: true };

    case 'driver_moved': {
      const p = action.payload;
      if (p.driverId === undefined) return state;
      const d = state.drivers[p.driverId];
      if (!d) return state; // unknown driver: the next sync brings it
      if (d.lastSeq !== null && p.seq <= d.lastSeq) return state;
      if (d.lastSeq === null && d.position && Date.parse(p.recordedAt) < Date.parse(d.position.recordedAt)) return state;
      const moved: LiveDriver = {
        ...d,
        lastSeq: p.seq,
        position: { lat: p.lat, lng: p.lng, heading: p.heading, recordedAt: p.recordedAt },
        lastSeenAt: p.receivedAt,
      };
      return { ...state, drivers: { ...state.drivers, [d.id]: moved } };
    }

    case 'driver_status': {
      const p = action.payload;
      const d = state.drivers[p.driverId];
      if (!d) return state;
      return {
        ...state,
        drivers: { ...state.drivers, [d.id]: { ...d, status: p.status, lastSeenAt: p.lastSeenAt ?? d.lastSeenAt } },
      };
    }

    case 'finished_loaded': {
      // Today's finished orders, fetched after each sync; a newer copy already in the state wins.
      const orders = { ...state.orders };
      for (const o of action.orders) {
        const prev = orders[o.id];
        if (!prev || Date.parse(prev.updatedAt) <= Date.parse(o.updatedAt)) orders[o.id] = o;
      }
      return { ...state, orders };
    }

    case 'order_updated': {
      const o = action.order;
      const prev = state.orders[o.id];
      // Out-of-order delivery of two updates of the same order: keep the newest.
      if (prev && Date.parse(prev.updatedAt) > Date.parse(o.updatedAt)) return state;
      let drivers = state.drivers;
      // Keep the drivers' active order in step with the order (driver:status arrives separately).
      if (prev?.driverId && prev.driverId !== o.driverId) {
        const old = drivers[prev.driverId];
        if (old?.activeOrderId === o.id) drivers = { ...drivers, [old.id]: { ...old, activeOrderId: null } };
      }
      if (o.driverId) {
        const cur = drivers[o.driverId];
        if (cur) {
          const activeOrderId = isFinal(o) ? (cur.activeOrderId === o.id ? null : cur.activeOrderId) : o.id;
          if (activeOrderId !== cur.activeOrderId) drivers = { ...drivers, [cur.id]: { ...cur, activeOrderId } };
        }
      }
      return {
        ...state,
        orders: { ...state.orders, [o.id]: o },
        drivers,
        assignmentFailed: o.status === 'created' ? state.assignmentFailed : without(state.assignmentFailed, o.id),
        searching: o.status === 'created' ? state.searching : without(state.searching, o.id),
      };
    }

    case 'assignment_failed':
      return {
        ...state,
        assignmentFailed: { ...state.assignmentFailed, [action.orderId]: true },
        searching: without(state.searching, action.orderId),
      };

    case 'auto_assign_requested':
      return {
        ...state,
        searching: { ...state.searching, [action.orderId]: true },
        assignmentFailed: without(state.assignmentFailed, action.orderId),
      };

    case 'auto_assign_rejected':
      return { ...state, searching: without(state.searching, action.orderId) };
  }
}
