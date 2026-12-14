// Route of an order on the map: what was travelled (positions received) and the pending leg to the destination.
// The detail loads `route` once (GET /orders/{id}); live positions (`driver:moved`) are appended until the next reload.
import type { LatLng, OrderStatus } from '@faro/contracts';

export interface RoutePoint extends LatLng {
  recordedAt: string;
}

/** [lng, lat], the order MapLibre uses. */
export type Coord = [number, number];

export interface RouteLines {
  /** Positions received, oldest first: drawn solid. */
  done: Coord[];
  /** From the last known position to the destination, while the parcel is on its way: drawn dashed. */
  pending: Coord[];
  /** Last known position, or null. */
  current: RoutePoint | null;
}

/** Statuses in which the parcel is on its way (map, position and ETA apply). */
export function isMoving(status: OrderStatus): boolean {
  return status === 'picked_up' || status === 'in_transit';
}

/**
 * Appends live points to the loaded route: only points newer than the last one kept, so a late or repeated position
 * never draws the line backwards. Returns the same array when nothing changes.
 */
export function appendRoute(route: RoutePoint[], points: RoutePoint[]): RoutePoint[] {
  const added: RoutePoint[] = [];
  let last = route.at(-1);
  for (const p of points) {
    if (last && Date.parse(p.recordedAt) <= Date.parse(last.recordedAt)) continue;
    added.push(p);
    last = p;
  }
  return added.length === 0 ? route : [...route, ...added];
}

const same = (a: Coord, b: Coord) => a[0] === b[0] && a[1] === b[1];

/**
 * Splits the route for the map. `live` is the driver's current position (newer than the route's last point, or not:
 * either way the newest wins). The pending leg exists only while the parcel is on its way and a position is known;
 * once delivered, cancelled or failed there is nothing pending.
 */
export function buildRouteLines(input: {
  route: RoutePoint[];
  live: RoutePoint | null;
  destination: LatLng;
  status: OrderStatus;
}): RouteLines {
  const points = input.live ? appendRoute(input.route, [input.live]) : input.route;
  const done: Coord[] = [];
  for (const p of points) {
    const c: Coord = [p.lng, p.lat];
    const prev = done.at(-1);
    if (!prev || !same(prev, c)) done.push(c);
  }
  const current = points.at(-1) ?? null;
  const pending: Coord[] =
    current && isMoving(input.status) ? [[current.lng, current.lat], [input.destination.lng, input.destination.lat]] : [];
  return { done, pending, current };
}
