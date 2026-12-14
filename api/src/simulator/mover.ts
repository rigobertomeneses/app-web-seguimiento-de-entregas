// Where a simulated driver is after each tick: distance along the route, the point there and the heading.
import type { LatLng } from '@faro/contracts';
import { advance, headingAt, pointAt, type Path } from './routes.js';

/** Within this distance of the end the driver is at the door. */
export const ARRIVED_WITHIN_M = 5;

export interface Step { point: LatLng; heading: number | null; along: number; arrived: boolean }

export function step(path: Path, along: number, speedMps: number, seconds: number): Step {
  const next = advance(along, speedMps, seconds, path.length);
  return { point: pointAt(path, next), heading: headingAt(path, next), along: next, arrived: path.length - next <= ARRIVED_WITHIN_M };
}
