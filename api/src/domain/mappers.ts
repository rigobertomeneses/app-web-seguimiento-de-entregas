// Row → contract shapes. Shared by every module so the API never answers two shapes for one thing.
import type { Driver, Order, OrderEvent, OrderStatus } from '@faro/contracts';
import type { drivers, orderEvents, orders, users } from '../db/schema.js';

type DriverRow = typeof drivers.$inferSelect;
type OrderRow = typeof orders.$inferSelect;
type UserRow = typeof users.$inferSelect;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toDriver(d: DriverRow, u: Pick<UserRow, 'name'>, activeOrderId: number | null): Driver {
  return {
    id: d.id,
    name: u.name,
    vehicle: d.vehicle as Driver['vehicle'],
    onShift: d.onShift,
    status: d.status as Driver['status'],
    lastSeenAt: iso(d.lastSeenAt),
    position: d.lastLat != null && d.lastLng != null
      ? { lat: d.lastLat, lng: d.lastLng, heading: d.lastHeading, recordedAt: iso(d.lastRecordedAt) ?? '' }
      : null,
    activeOrderId,
  };
}

export function toOrder(o: OrderRow, extra: { eta?: Order['eta']; now?: Date } = {}): Order {
  const now = extra.now ?? new Date();
  const open = !['delivered', 'cancelled', 'failed'].includes(o.status);
  return {
    id: o.id,
    code: o.code,
    status: o.status as OrderStatus,
    recipientName: o.recipientName,
    address: { street: o.street, number: o.number, area: o.area, lat: o.lat, lng: o.lng, ...(o.notes ? { notes: o.notes } : {}) },
    windowStart: o.windowStart.toISOString(),
    windowEnd: o.windowEnd.toISOString(),
    driverId: o.driverId,
    eta: extra.eta ?? null,
    delayed: open && (extra.eta ? new Date(extra.eta.at) > o.windowEnd : now > o.windowEnd),
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  };
}

export function toOrderEvent(e: typeof orderEvents.$inferSelect, actorName: string | null): OrderEvent {
  return {
    at: e.createdAt.toISOString(),
    from: e.fromStatus as OrderStatus | null,
    to: e.toStatus as OrderStatus | null,
    type: e.type,
    actor: e.actorType as OrderEvent['actor'],
    actorName,
    note: e.note,
  };
}

/** «Daniela Martínez» → «Daniela M.»: the tracking page never shows a full name. */
export function shortName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]}.` : (first ?? '');
}
