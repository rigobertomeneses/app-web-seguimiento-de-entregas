// Rules of the deliveries screens without React: which action each state offers, how the list is split into the
// active order and the ones that follow, when a state change is allowed, and how the day is computed.
import { activeOrderStatuses, finalOrderStatuses, type Order, type OrderStatus } from '@faro/contracts';

/** Driver actions that move an order forward (docs/api.md § Endpoints). */
export type PrimaryAction = 'pickup' | 'start' | 'deliver';

/** The one main action of each state (flows §4): Retirar → Salir a entregar → Entregar con código. */
export function primaryActionFor(status: OrderStatus): PrimaryAction | null {
  switch (status) {
    case 'assigned':
      return 'pickup';
    case 'picked_up':
      return 'start';
    case 'in_transit':
      return 'deliver';
    default:
      return null;
  }
}

/** «No entregado» is open to the driver only once the parcel is in their hands (picked_up or in_transit). */
export function canFail(status: OrderStatus): boolean {
  return status === 'picked_up' || status === 'in_transit';
}

export const isActive = (o: Pick<Order, 'status'>) => activeOrderStatuses.includes(o.status);
export const isFinished = (o: Pick<Order, 'status'>) => o.status === 'delivered' || o.status === 'failed';

/** The further an order went, the more it is «the current one»: in_transit, then picked_up, then assigned. */
const progressRank: Partial<Record<OrderStatus, number>> = { in_transit: 0, picked_up: 1, assigned: 2 };

function byWindow(a: Order, b: Order): number {
  return a.windowStart.localeCompare(b.windowStart) || a.id - b.id;
}

/**
 * Splits the driver's orders into the active one (shown on top with its action) and the assigned ones that follow,
 * by time window. Finished, cancelled or unassigned orders are left out.
 */
export function splitDeliveries(orders: readonly Order[]): { active: Order | null; next: Order[] } {
  const open = orders.filter(isActive);
  if (!open.length) return { active: null, next: [] };
  const sorted = [...open].sort((a, b) => (progressRank[a.status] ?? 9) - (progressRank[b.status] ?? 9) || byWindow(a, b));
  const [active, ...rest] = sorted;
  return { active: active ?? null, next: rest.sort(byWindow) };
}

/** Delivered and not delivered orders, the most recent first (history tab). */
export function historyItems(orders: readonly Order[]): Order[] {
  return orders.filter(isFinished).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
}

/** Counts for the header: «3 entregas para hoy · 1 terminada». Cancelled orders do not count. */
export function dayCounts(orders: readonly Order[]): { total: number; finished: number } {
  const relevant = orders.filter((o) => o.status !== 'cancelled' && o.status !== 'created');
  return { total: relevant.length, finished: relevant.filter((o) => (finalOrderStatuses as readonly string[]).includes(o.status)).length };
}

/**
 * Merges what the day list loaded with what arrived live: a live order replaces the loaded one with the same id
 * when it is newer, and new ones are added.
 */
export function mergeOrders(loaded: readonly Order[], live: readonly Order[]): Order[] {
  const byId = new Map<number, Order>();
  for (const o of loaded) byId.set(o.id, o);
  for (const o of live) {
    const known = byId.get(o.id);
    if (!known || o.updatedAt >= known.updatedAt) byId.set(o.id, o);
  }
  return [...byId.values()];
}

export type ChangeBlock = 'offline' | 'syncing' | null;

/**
 * State changes need a connection (D-20): with the socket down the app does not try, and says why. Right after a
 * reconnection it waits for state:sync, so the action applies to the state the server has.
 */
export function stateChangeBlock(connection: { socket: string; synced: boolean }): ChangeBlock {
  if (connection.socket !== 'online') return 'offline';
  if (!connection.synced) return 'syncing';
  return null;
}

/** Minutes to the approximate ETA (ADR 0010): rounded, never seconds, at least 1 while it is in the future. */
export function etaMinutes(eta: Order['eta'], now: Date): number | null {
  if (!eta) return null;
  const ms = new Date(eta.at).getTime() - now.getTime();
  if (Number.isNaN(ms)) return null;
  return Math.max(1, Math.round(ms / 60_000));
}

/** Distance for a card: metres under 1 km, one decimal above («850 m», «1,2 km» with the locale's separator). */
export function formatDistance(metres: number, locale: string): string {
  if (metres < 1_000) return `${Math.round(metres / 10) * 10} m`;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(metres / 1_000)} km`;
}

/** Calendar day (YYYY-MM-DD) of an instant in a time zone: the `date` filter of GET /orders. */
export function localDay(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Initials for the driver's marker: «Diego Molina» → «DM». */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1] ?? '') : '';
  return (last ? `${first.charAt(0)}${last.charAt(0)}` : first.slice(0, 2)).toUpperCase();
}

/** Street and number, the way the mock-ups title a card: «Humboldt 1950». */
export const addressLine = (o: Pick<Order, 'address'>) => `${o.address.street} ${o.address.number}`;

/** Straight-line distance in metres (haversine), the same measure the API uses (ADR 0004). */
export function distanceMetres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
