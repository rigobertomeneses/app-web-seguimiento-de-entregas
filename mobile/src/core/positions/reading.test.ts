import { describe, expect, it } from '@jest/globals';
import { toReading } from './reading';

const at = new Date('2026-12-14T17:12:00.000Z');

describe('toReading', () => {
  it('rounds coordinates to 6 decimals and keeps valid values', () => {
    const r = toReading({ coords: { latitude: -34.5924541234, longitude: -58.4389279876, heading: 45, speed: 3.2, accuracy: 4 } }, at);
    expect(r).toEqual({ lat: -34.592454, lng: -58.438928, heading: 45, speedMps: 3.2, accuracyM: 4, recordedAt: '2026-12-14T17:12:00.000Z' });
  });

  it('turns unknown heading and speed into null', () => {
    const r = toReading({ coords: { latitude: -34.59, longitude: -58.43, heading: -1, speed: -1, accuracy: null } }, at);
    expect(r).toMatchObject({ heading: null, speedMps: null, accuracyM: null });
  });

  it('skips a fix outside the valid range', () => {
    expect(toReading({ coords: { latitude: 200, longitude: -58.43 } }, at)).toBeNull();
  });
});
