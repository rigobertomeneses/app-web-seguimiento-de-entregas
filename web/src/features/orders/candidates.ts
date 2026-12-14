// Drivers for an order that does not exist yet (new order form): the same rule the API applies in
// GET /orders/{id}/candidates and in the assignment (docs/flows.md § 2), computed from the live state. The API checks
// again when the order is created: an unavailable driver answers 409 `driver_not_available` and no order is left.
import { OFFLINE_AFTER_MS, type Candidate, type Driver, type LatLng } from '@faro/contracts';

const EARTH_RADIUS_M = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Straight-line distance in metres (haversine), as the API measures it (ADR 0004). */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type CandidateReason = NonNullable<Candidate['reason']>;

/** Why a driver cannot take an order now, or null (same order of checks as the API). */
export function unavailableReason(d: Driver, now: number): CandidateReason | null {
  if (!d.onShift) return 'off_shift';
  const seen = d.lastSeenAt ? Date.parse(d.lastSeenAt) : NaN;
  if (d.status === 'offline' || Number.isNaN(seen) || now - seen > OFFLINE_AFTER_MS) return 'offline';
  if (d.status === 'busy' || d.activeOrderId != null) return 'busy';
  if (!d.position) return 'no_position';
  return null;
}

/** Every driver with distance to `destination`, nearest first, unknown positions last; ties by id. */
export function localCandidates(drivers: Driver[], destination: LatLng, now: number): Candidate[] {
  return drivers
    .map((driver) => {
      const reason = unavailableReason(driver, now);
      return {
        driver,
        distanceM: driver.position ? Math.round(distanceM(driver.position, destination)) : null,
        eligible: reason === null,
        reason,
      };
    })
    .sort((a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity) || a.driver.id - b.driver.id);
}

/** Display order of the sketch: eligible drivers first, each group nearest first (stable for equal distances). */
export function eligibleFirst(candidates: Candidate[]): Candidate[] {
  return candidates
    .map((c, i) => ({ c, i }))
    .sort((a, b) => Number(b.c.eligible) - Number(a.c.eligible) || a.i - b.i)
    .map(({ c }) => c);
}

/** «850 m» under a kilometre, «1,2 km» above (locale decimal separator). */
export function formatDistance(m: number, locale: string): string {
  if (m < 1_000) return `${Math.round(m / 10) * 10} m`;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(m / 1_000)} km`;
}
