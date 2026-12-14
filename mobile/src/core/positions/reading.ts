// Turns a fix from expo-location into a reading the contract accepts (Position without seq). Platforms report
// «unknown» heading or speed as -1 or null; the contract wants null, and 6 decimals for coordinates.
import { Position } from '@faro/contracts';
import type { Reading } from './outbox';

export interface Fix {
  coords: {
    latitude: number;
    longitude: number;
    heading?: number | null;
    speed?: number | null;
    accuracy?: number | null;
  };
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const orNull = (n: number | null | undefined, ok: (v: number) => boolean) => (typeof n === 'number' && Number.isFinite(n) && ok(n) ? n : null);

/** Returns null when the fix cannot become a valid position (it is then skipped, never queued). */
export function toReading(fix: Fix, recordedAt: Date): Reading | null {
  const reading: Reading = {
    lat: round6(fix.coords.latitude),
    lng: round6(fix.coords.longitude),
    heading: orNull(fix.coords.heading, (v) => v >= 0 && v <= 360),
    speedMps: orNull(fix.coords.speed, (v) => v >= 0),
    accuracyM: orNull(fix.coords.accuracy, (v) => v >= 0),
    recordedAt: recordedAt.toISOString(),
  };
  return Position.omit({ seq: true }).safeParse(reading).success ? reading : null;
}
