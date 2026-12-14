// Estimated time of arrival (ADR 0010): an approximation without a routing engine or traffic. Straight-line distance
// to the destination × a detour factor, divided by an average city speed for the vehicle.
import type { LatLng, Order, Vehicle } from '@faro/contracts';
import { distanceM } from '../domain/geo.js';
import { isMoving } from './states.js';

/** Streets are longer than the straight line; 1.3 is a common rule of thumb for a city grid. */
export const DETOUR_FACTOR = 1.3;
/** Average speeds in the city, including stops (km/h). */
export const AVERAGE_SPEED_KMH: Record<Vehicle, number> = { moto: 25, bike: 15, car: 20 };

export interface EtaInput {
  status: string;
  destination: LatLng;
  position: LatLng | null;
  vehicle: Vehicle | null;
  now: Date;
}

/** null unless the order is picked up or in transit and the driver's position is known. */
export function estimateEta(i: EtaInput): Order['eta'] {
  if (!isMoving(i.status) || !i.position || !i.vehicle) return null;
  const remainingM = Math.round(distanceM(i.position, i.destination) * DETOUR_FACTOR);
  const speedMps = AVERAGE_SPEED_KMH[i.vehicle] / 3.6;
  const at = new Date(i.now.getTime() + Math.round((remainingM / speedMps) * 1000));
  return { at: at.toISOString(), remainingM, approximate: true };
}
