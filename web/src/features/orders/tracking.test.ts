import type { OrderStatus, TrackingView } from '@faro/contracts';
import { describe, expect, it } from 'vitest';
import { moved } from '../live/fixtures';
import { applyMoved, applyView, etaMinutes, loadFromError, stepsFromStatus, stepsFromTracking, trackingLayout } from './tracking';

function view(over: Partial<TrackingView> = {}): TrackingView {
  return {
    company: 'Jacarandá Envíos',
    orderCode: 'JE-1042',
    status: 'in_transit',
    windowStart: '2026-12-14T17:30:00Z',
    windowEnd: '2026-12-14T19:00:00Z',
    eta: { at: '2026-12-14T17:35:00Z', approximate: true },
    steps: [
      { status: 'created', at: '2026-12-14T16:41:00Z' },
      { status: 'assigned', at: '2026-12-14T16:42:00Z' },
      { status: 'picked_up', at: '2026-12-14T16:58:00Z' },
      { status: 'in_transit', at: '2026-12-14T17:01:00Z' },
      { status: 'delivered', at: null },
    ],
    driver: { shortName: 'Diego M.', vehicle: 'moto' },
    position: { lat: -34.589, lng: -58.43, heading: 45, recordedAt: '2026-12-14T17:00:00Z' },
    destination: { lat: -34.585, lng: -58.433, label: 'Humboldt 1950' },
    deliveryCode: '4817',
    deliveredAt: null,
    ...over,
  };
}

const ready = (over: Partial<TrackingView> = {}) => trackingLayout({ kind: 'ready', view: view(over) });

describe('trackingLayout: what the public page shows by state', () => {
  it('before pickup: state and window, no map, no position, no code, no driver card', () => {
    for (const status of ['created', 'assigned'] as OrderStatus[]) {
      const l = ready({ status, position: null, deliveryCode: null, eta: null });
      expect(l).toMatchObject({ phase: 'waiting', hero: status, map: false, position: false, deliveryCode: false, driver: false, window: true, progress: true });
    }
  });

  it('picked up and in transit: map, position, ETA, driver and the delivery code', () => {
    for (const status of ['picked_up', 'in_transit'] as OrderStatus[]) {
      expect(ready({ status })).toMatchObject({
        phase: 'moving', hero: null, map: true, position: true, deliveryCode: true, eta: true, driver: true, window: false,
      });
    }
  });

  it('on the way without a known position still shows the map, without the marker', () => {
    expect(ready({ position: null })).toMatchObject({ map: true, position: false, deliveryCode: true });
  });

  it('final states never show position, code, driver or map, even if the data arrived', () => {
    for (const status of ['delivered', 'cancelled', 'failed'] as OrderStatus[]) {
      const l = ready({ status });
      expect(l).toMatchObject({ phase: 'final', hero: status, map: false, position: false, deliveryCode: false, driver: false, eta: false, stepTimes: true });
    }
  });

  it('an invalid, unknown or expired link gets one neutral answer; other errors can be retried', () => {
    expect(loadFromError('tracking_not_found')).toEqual({ kind: 'invalid' });
    expect(trackingLayout(loadFromError('tracking_not_found'))).toMatchObject({ phase: 'invalid', hero: 'invalid', map: false, deliveryCode: false });
    expect(loadFromError('rate_limited')).toEqual({ kind: 'error', code: 'rate_limited' });
    expect(trackingLayout({ kind: 'error', code: 'network_error' }).phase).toBe('error');
    expect(trackingLayout({ kind: 'loading' })).toMatchObject({ phase: 'loading', map: false, deliveryCode: false });
  });
});

describe('live updates of the public view', () => {
  it('driver:moved moves the marker forward only, and only while on the way', () => {
    const v = view();
    const next = applyMoved(v, moved({ driverId: undefined, lat: -34.588, recordedAt: '2026-12-14T17:00:05Z' }));
    expect(next.position).toMatchObject({ lat: -34.588, recordedAt: '2026-12-14T17:00:05Z' });
    expect(applyMoved(next, moved({ recordedAt: '2026-12-14T17:00:01Z' }))).toBe(next);
    const assigned = view({ status: 'assigned', position: null });
    expect(applyMoved(assigned, moved())).toBe(assigned);
    const delivered = view({ status: 'delivered', position: null });
    expect(applyMoved(delivered, moved())).toBe(delivered);
  });

  it('a server view replaces ours but keeps a newer live position', () => {
    const live = view({ position: { lat: 1, lng: 1, heading: null, recordedAt: '2026-12-14T17:00:09Z' } });
    const server = view({ position: { lat: 2, lng: 2, heading: null, recordedAt: '2026-12-14T17:00:03Z' } });
    expect(applyView(live, server).position?.lat).toBe(1);
    const delivered = view({ status: 'delivered', position: null, deliveryCode: null });
    expect(applyView(live, delivered)).toBe(delivered);
  });

  it('ETA in rounded minutes, never below one', () => {
    const now = Date.parse('2026-12-14T17:29:20Z');
    expect(etaMinutes('2026-12-14T17:35:00Z', now)).toBe(6);
    expect(etaMinutes('2026-12-14T17:29:30Z', now)).toBe(1);
    expect(etaMinutes('2026-12-14T17:20:00Z', now)).toBe(1);
  });
});

describe('progress steps', () => {
  it('from a status: reached steps done', () => {
    expect(stepsFromStatus('picked_up').map((s) => s.done)).toEqual([true, true, true, false, false]);
    expect(stepsFromStatus('delivered').every((s) => s.done)).toBe(true);
  });

  it('a cancelled order shows its last step as the bad one', () => {
    const steps = stepsFromStatus('cancelled', { created: true, assigned: true });
    expect(steps.at(-1)).toEqual({ status: 'cancelled', done: true, bad: true });
    expect(steps.map((s) => s.done)).toEqual([true, true, false, false, true]);
  });

  it('from a tracking view: done when the step has a time', () => {
    expect(stepsFromTracking(view()).map((s) => s.done)).toEqual([true, true, true, true, false]);
    const failed = stepsFromTracking(view({ steps: [...view().steps.slice(0, 4), { status: 'failed', at: '2026-12-14T17:20:00Z' }] }));
    expect(failed.at(-1)).toEqual({ status: 'failed', done: true, bad: true });
  });
});
