// The demo day on top of the base seed: every driver has done or is doing something by the time the seed runs, so the
// panel opens on a believable picture (RQ-8). The legs follow the precomputed routes (ADR 0011); timestamps are built
// forward from each driver's start of shift and then shifted so that each driver's present lands on `now`.
import { POSITION_INTERVAL_MS, type OrderStatus, type Vehicle } from '@faro/contracts';
import { eq } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import { driverLocations, drivers, orderEvents, orders, trackingTokens } from '../src/db/schema.js';
import { TRACKING_TTL_AFTER_FINAL_MS } from '../src/orders/states.js';
import { headingAt, loadRoutes, pointAt, speedMpsOf, toPath, type Path, type RouteCollection } from '../src/simulator/routes.js';
import { issueToken } from '../src/tracking/tokens.js';
import data from './data/jacaranda.json' with { type: 'json' };

const MIN = 60_000;
const HOUR = 60 * MIN;
export const FAILURE_REASON = 'No había nadie en el domicilio';
/** Demo orders were created before the base ones, so their codes come first: JE-1028 … JE-1039. */
export const FIRST_DEMO_CODE = 1028;

type Outcome = 'delivered' | 'failed' | 'assigned' | 'picked_up' | 'in_transit';
interface LegPlan { from: string; to: string; outcome: Outcome; /** share of the route already driven (in_transit) */ at?: number }
interface DriverPlan { key: string; legs: LegPlan[]; endsShift?: boolean }

/**
 * Two assigned, one picked up at the depot, four on the way, four delivered, one failed with a reason and one driver
 * off shift. The four second legs are the origin–destination pairs planned in F0.
 */
export const demoPlan: DriverPlan[] = [
  { key: 'rep-1', legs: [{ from: 'depot', to: 'dir-035', outcome: 'assigned' }] },
  { key: 'rep-2', legs: [{ from: 'depot', to: 'dir-040', outcome: 'delivered' }], endsShift: true },
  { key: 'rep-3', legs: [{ from: 'depot', to: 'dir-018', outcome: 'picked_up' }] },
  { key: 'rep-4', legs: [{ from: 'depot', to: 'dir-017', outcome: 'in_transit', at: 0.35 }] },
  { key: 'rep-5', legs: [{ from: 'depot', to: 'dir-008', outcome: 'delivered' }, { from: 'dir-008', to: 'dir-033', outcome: 'in_transit', at: 0.15 }] },
  { key: 'rep-6', legs: [{ from: 'depot', to: 'dir-026', outcome: 'delivered' }, { from: 'dir-026', to: 'dir-016', outcome: 'in_transit', at: 0.5 }] },
  { key: 'rep-7', legs: [{ from: 'depot', to: 'dir-010', outcome: 'failed' }, { from: 'dir-010', to: 'dir-038', outcome: 'in_transit', at: 0.3 }] },
  { key: 'rep-8', legs: [{ from: 'depot', to: 'dir-024', outcome: 'delivered' }, { from: 'dir-024', to: 'dir-019', outcome: 'assigned' }] },
];

interface Ev { status: OrderStatus; at: number; actor: 'dispatcher' | 'driver'; note?: string }
interface PlannedOrder { addressKey: string; events: Ev[]; positions: Array<{ t: number; along: number }>; path: Path }
interface Timeline { orders: PlannedOrder[]; present: number; shiftEnd: number | null }

/** Relative times (ms from the start of shift) of one driver's day. Pure: test/simulator.test.ts could cover it. */
export function planTimeline(plan: DriverPlan, vehicle: Vehicle, routes: RouteCollection): Timeline {
  const speed = speedMpsOf(vehicle);
  let t = 0;
  let present = 0;
  const out: PlannedOrder[] = [];
  for (const leg of plan.legs) {
    const feature = routes.features.find((f) => f.properties.driverKey === plan.key && f.properties.fromKey === leg.from && f.properties.orderAddressKey === leg.to);
    if (!feature) throw new Error(`no route ${plan.key} ${leg.from} → ${leg.to} in routes.json`);
    const path = toPath(feature.geometry.coordinates);
    const events: Ev[] = [{ status: 'assigned', at: t, actor: 'dispatcher' }];
    const positions: PlannedOrder['positions'] = [];
    out.push({ addressKey: leg.to, events, positions, path });
    present = t + MIN;
    if (leg.outcome === 'assigned') break;
    const pickedUp = t + 3 * MIN;
    events.push({ status: 'picked_up', at: pickedUp, actor: 'driver' });
    present = pickedUp + 30_000;
    if (leg.outcome === 'picked_up') break;
    const departure = pickedUp + MIN;
    events.push({ status: 'in_transit', at: departure, actor: 'driver' });
    const share = leg.outcome === 'in_transit' ? (leg.at ?? 0.5) : 1;
    const driveMs = ((path.length * share) / speed) * 1000;
    for (let dt = 0; dt < driveMs; dt += POSITION_INTERVAL_MS) positions.push({ t: departure + dt, along: (speed * dt) / 1000 });
    positions.push({ t: departure + driveMs, along: path.length * share });
    present = departure + driveMs;
    if (leg.outcome === 'in_transit') break;
    const done = departure + driveMs + 2 * MIN;
    events.push({ status: leg.outcome, at: done, actor: 'driver', ...(leg.outcome === 'failed' ? { note: FAILURE_REASON } : {}) });
    t = done + 2 * MIN;
    present = t;
  }
  const shiftEnd = plan.endsShift ? present + 5 * MIN : null;
  return { orders: out, present: shiftEnd != null ? shiftEnd + 40 * MIN : present, shiftEnd };
}

const floorHour = (ms: number) => Math.floor(ms / HOUR) * HOUR;

export interface DemoIds { dispatcherUserId: number; drivers: Map<string, { driverId: number; userId: number; vehicle: Vehicle }> }

/** Inserts the demo orders, their timelines, positions and links, and leaves each driver as the plan ends. */
export async function seedDemoDay(db: Db, ids: DemoIds, now: Date, routes = loadRoutes()): Promise<string[]> {
  const nowMs = now.getTime();
  const plans = demoPlan.map((p) => {
    const who = ids.drivers.get(p.key);
    if (!who) throw new Error(`driver ${p.key} is not in the seed`);
    const timeline = planTimeline(p, who.vehicle, routes);
    return { who, timeline, offset: nowMs - timeline.present };
  });
  const earliest = Math.min(...plans.map((p) => p.offset));
  const createdAt = new Date(floorHour(earliest) - 30 * MIN);
  const links: string[] = [];
  let n = 0;

  for (const { who, timeline, offset } of plans) {
    let seq = 0;
    let last: { lat: number; lng: number; heading: number | null; at: number } | null = null;
    let activeOrderId: number | null = null;

    for (const o of timeline.orders) {
      const address = data.addresses.find((a) => a.key === o.addressKey)!;
      const at = (ev: Ev) => new Date(ev.at + offset);
      const final = o.events.find((e) => e.status === 'delivered' || e.status === 'failed');
      const current = o.events.at(-1)!;
      const stamp = (s: OrderStatus) => { const e = o.events.find((x) => x.status === s); return e ? at(e) : null; };
      const windowStart = final ? floorHour(final.at + offset) - HOUR : floorHour(nowMs) - HOUR;
      const [row] = await db.insert(orders).values({
        code: `JE-${FIRST_DEMO_CODE + n}`, status: current.status, recipientName: address.recipient, street: address.street,
        number: address.number, area: address.area, lat: address.lat, lng: address.lng,
        notes: 'notes' in address ? address.notes : null,
        windowStart: new Date(windowStart), windowEnd: new Date(windowStart + 2 * HOUR),
        driverId: who.driverId, deliveryCode: String(1000 + (((100 + n) * 7919) % 9000)),
        createdBy: ids.dispatcherUserId, assignedAt: stamp('assigned'), pickedUpAt: stamp('picked_up'),
        inTransitAt: stamp('in_transit'), deliveredAt: stamp('delivered'), failedAt: stamp('failed'),
        failureReason: final?.note ?? null, version: 1 + o.events.length, createdAt, updatedAt: at(current),
      }).returning();
      n++;
      const orderId = row!.id;
      await db.insert(orderEvents).values([
        { orderId, type: 'created', toStatus: 'created', actorType: 'dispatcher', actorUserId: ids.dispatcherUserId, createdAt },
        ...o.events.map((e, i) => ({
          orderId, type: e.status, fromStatus: i === 0 ? 'created' : o.events[i - 1]!.status, toStatus: e.status,
          actorType: e.actor, actorUserId: e.actor === 'driver' ? who.userId : ids.dispatcherUserId, note: e.note ?? null, createdAt: at(e),
        })),
      ]);
      links.push(`${row!.code} ${await issueToken(db, orderId)}`);
      if (final) {
        await db.update(trackingTokens).set({ expiresAt: new Date(final.at + offset + TRACKING_TTL_AFTER_FINAL_MS) })
          .where(eq(trackingTokens.orderId, orderId));
      } else {
        activeOrderId = orderId;
      }

      const onBoard = current.status === 'picked_up' || current.status === 'in_transit' || final != null;
      const rows = o.positions.map((p) => {
        const point = pointAt(o.path, p.along);
        return {
          driverId: who.driverId, seq: ++seq, lat: point.lat, lng: point.lng, heading: headingAt(o.path, p.along),
          speedMps: Math.round(speedMpsOf(who.vehicle) * 10) / 10, accuracyM: 5, recordedAt: new Date(p.t + offset),
          receivedAt: new Date(p.t + offset + 150), orderId: onBoard ? orderId : null,
        };
      });
      // A driver waiting at the start of a leg (assigned or just picked up) still reported where they stand.
      if (rows.length === 0) {
        const p = o.path.points[0]!;
        const t = nowMs - 20_000;
        rows.push({ driverId: who.driverId, seq: ++seq, lat: p.lat, lng: p.lng, heading: null, speedMps: 0, accuracyM: 5,
          recordedAt: new Date(t), receivedAt: new Date(t + 150), orderId: onBoard ? orderId : null });
      }
      for (let i = 0; i < rows.length; i += 500) await db.insert(driverLocations).values(rows.slice(i, i + 500));
      const end = rows.at(-1)!;
      last = { lat: end.lat, lng: end.lng, heading: end.heading, at: end.recordedAt.getTime() };
    }

    const offShift = timeline.shiftEnd != null;
    await db.update(drivers).set({
      onShift: !offShift,
      status: offShift ? 'offline' : activeOrderId ? 'busy' : 'available',
      lastSeenAt: offShift ? new Date(timeline.shiftEnd! + offset) : now,
      lastLat: last?.lat ?? null, lastLng: last?.lng ?? null, lastHeading: last?.heading ?? null,
      lastRecordedAt: last ? new Date(last.at) : null, lastSeq: seq, lastBroadcastSeq: seq,
    }).where(eq(drivers.id, who.driverId));
  }
  return links;
}
