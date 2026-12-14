// Derived views of the live state, without React: tabs, groups, indicators and the look of each driver.
import { finalOrderStatuses, type Order } from '@faro/contracts';
import type { LiveDriver, LiveState } from './state';

/** What a driver looks like on the map and in the list: one color, one icon and one label each. */
export type DriverLook = 'free' | 'assigned' | 'picked_up' | 'in_transit' | 'offline' | 'off_shift';

export const LOOK_COLORS: Record<DriverLook, string> = {
  free: '#0F1A17',
  assigned: '#2F6FDE',
  picked_up: '#7A58C8',
  in_transit: '#0FA46C',
  offline: '#9AA5A1',
  off_shift: '#9AA5A1',
};

export function driverLook(d: LiveDriver, orders: Record<number, Order>): DriverLook {
  if (!d.onShift) return 'off_shift';
  if (d.status === 'offline') return 'offline';
  if (d.status === 'available') return 'free';
  const order = d.activeOrderId ? orders[d.activeOrderId] : undefined;
  if (order?.status === 'picked_up') return 'picked_up';
  if (order?.status === 'in_transit') return 'in_transit';
  return 'assigned';
}

export type OrdersTab = 'active' | 'unassigned' | 'in_transit' | 'done';

export function isFinal(o: Order): boolean {
  return finalOrderStatuses.includes(o.status);
}

export function inTab(o: Order, tab: OrdersTab): boolean {
  switch (tab) {
    case 'active':
      return !isFinal(o);
    case 'unassigned':
      return o.status === 'created';
    case 'in_transit':
      return o.status === 'picked_up' || o.status === 'in_transit';
    case 'done':
      return isFinal(o);
  }
}

const byCode = (a: Order, b: Order) => a.code.localeCompare(b.code, 'en', { numeric: true });
/** Delayed first, then the earliest window end, then the code. */
const byUrgency = (a: Order, b: Order) =>
  Number(b.delayed) - Number(a.delayed) || Date.parse(a.windowEnd) - Date.parse(b.windowEnd) || byCode(a, b);

export function matchesQuery(o: Order, q: string, drivers: Record<number, LiveDriver>): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const driver = o.driverId ? drivers[o.driverId]?.name ?? '' : '';
  return [o.code, o.recipientName, o.address.street, o.address.area, driver].some((v) => v.toLowerCase().includes(s));
}

export interface OrderGroups {
  unassigned: Order[];
  ongoing: Order[];
  done: Order[];
}

export function groupOrders(state: Pick<LiveState, 'orders' | 'drivers'>, tab: OrdersTab, query = ''): OrderGroups {
  const list = Object.values(state.orders).filter((o) => inTab(o, tab) && matchesQuery(o, query, state.drivers));
  return {
    unassigned: list.filter((o) => o.status === 'created').sort(byUrgency),
    ongoing: list.filter((o) => !isFinal(o) && o.status !== 'created').sort(byUrgency),
    done: list.filter(isFinal).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  };
}

export interface Indicators {
  total: number;
  active: number;
  unassigned: number;
  inTransit: number;
  done: number;
  delayed: number;
  drivers: number;
  freeDrivers: number;
  noSignal: number;
}

export function indicators(state: Pick<LiveState, 'orders' | 'drivers'>): Indicators {
  const orders = Object.values(state.orders);
  const drivers = Object.values(state.drivers);
  return {
    total: orders.length,
    active: orders.filter((o) => inTab(o, 'active')).length,
    unassigned: orders.filter((o) => inTab(o, 'unassigned')).length,
    inTransit: orders.filter((o) => inTab(o, 'in_transit')).length,
    done: orders.filter(isFinal).length,
    delayed: orders.filter((o) => o.delayed && !isFinal(o)).length,
    drivers: drivers.length,
    freeDrivers: drivers.filter((d) => d.onShift && d.status === 'available').length,
    noSignal: drivers.filter((d) => d.onShift && d.status === 'offline').length,
  };
}

const LOOK_ORDER: Record<DriverLook, number> = { free: 0, assigned: 1, picked_up: 2, in_transit: 3, offline: 4, off_shift: 5 };

/** Free drivers first (they are the ones a dispatcher looks for), then by state and name. */
export function sortedDrivers(state: Pick<LiveState, 'orders' | 'drivers'>, query = ''): LiveDriver[] {
  const s = query.trim().toLowerCase();
  return Object.values(state.drivers)
    .filter((d) => !s || d.name.toLowerCase().includes(s))
    .sort(
      (a, b) =>
        LOOK_ORDER[driverLook(a, state.orders)] - LOOK_ORDER[driverLook(b, state.orders)] || a.name.localeCompare(b.name),
    );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** Whole seconds since an ISO date, never negative; null without a date. */
export function secondsSince(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.round((now - t) / 1000));
}
