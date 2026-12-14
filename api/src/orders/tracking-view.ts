// Builds the TrackingView of docs/api.md: what the public page may see, by state (docs/flows.md § 7, ADR 0009).
// Driver only from assigned to in_transit, position only while picked up or in transit, no code once finished.
import type { OrderStatus, TrackingView, Vehicle } from '@faro/contracts';
import type { Ctx } from '../context.js';
import { shortName } from '../domain/mappers.js';
import { isActive, isMoving } from './states.js';
import { driverRows, etaFor, loadOrderRow, type OrderRow } from './views.js';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function steps(o: OrderRow): TrackingView['steps'] {
  const last: OrderStatus = o.status === 'cancelled' || o.status === 'failed' ? o.status : 'delivered';
  const at: Record<OrderStatus, Date | null> = {
    created: o.createdAt, assigned: o.assignedAt, picked_up: o.pickedUpAt, in_transit: o.inTransitAt,
    delivered: o.deliveredAt, cancelled: o.cancelledAt, failed: o.failedAt,
  };
  return (['created', 'assigned', 'picked_up', 'in_transit', last] as const).map((s) => ({ status: s, at: iso(at[s]) }));
}

export async function buildTrackingView(ctx: Ctx, orderId: number): Promise<TrackingView | null> {
  const o = await loadOrderRow(ctx.db, orderId);
  if (!o) return null;
  const [row] = o.driverId && isActive(o.status) ? await driverRows(ctx.db, [o.driverId]) : [];
  const d = row?.drivers;
  const moving = isMoving(o.status);
  const eta = etaFor(o, d, ctx.now());
  return {
    company: ctx.config.COMPANY_NAME,
    orderCode: o.code,
    status: o.status as OrderStatus,
    windowStart: o.windowStart.toISOString(),
    windowEnd: o.windowEnd.toISOString(),
    eta: eta ? { at: eta.at, approximate: true } : null,
    steps: steps(o),
    driver: row ? { shortName: shortName(row.users.name), vehicle: row.drivers.vehicle as Vehicle } : null,
    position: moving && d && d.lastLat != null && d.lastLng != null
      ? { lat: d.lastLat, lng: d.lastLng, heading: d.lastHeading, recordedAt: iso(d.lastRecordedAt) ?? '' }
      : null,
    destination: { lat: o.lat, lng: o.lng, label: `${o.street} ${o.number}` },
    // The code is only useful at the door: shown while the parcel is on its way (docs/flows.md §7).
    deliveryCode: moving ? o.deliveryCode : null,
    deliveredAt: iso(o.deliveredAt),
  };
}
