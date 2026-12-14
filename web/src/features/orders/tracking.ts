// Public tracking page logic, without React: what each state shows (docs/flows.md § 7, ADR 0009) and how socket
// events change the view. The API already leaves out what a state must not show; the page checks again, so a field
// that arrives where it should not (position or code after delivery) is still never drawn.
import type { DriverMoved, OrderStatus, TrackingView } from '@faro/contracts';
import { isMoving } from './route';

export type TrackingPhase = 'loading' | 'invalid' | 'error' | 'waiting' | 'moving' | 'final';

export interface TrackingLayout {
  phase: TrackingPhase;
  /** Hero shown instead of the map (before pickup and after the end). */
  hero: OrderStatus | 'invalid' | 'error' | null;
  map: boolean;
  position: boolean;
  deliveryCode: boolean;
  eta: boolean;
  driver: boolean;
  /** Card with the time window and the destination label. */
  window: boolean;
  /** Card with the times of each step (final states). */
  stepTimes: boolean;
  progress: boolean;
}

const NOTHING: Omit<TrackingLayout, 'phase' | 'hero'> = {
  map: false,
  position: false,
  deliveryCode: false,
  eta: false,
  driver: false,
  window: false,
  stepTimes: false,
  progress: false,
};

export type TrackingLoad =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'error'; code: string }
  | { kind: 'ready'; view: TrackingView };

/** Sections of the page for the current load state. Invalid, unknown and expired links all look the same. */
export function trackingLayout(load: TrackingLoad): TrackingLayout {
  if (load.kind === 'loading') return { ...NOTHING, phase: 'loading', hero: null };
  if (load.kind === 'invalid') return { ...NOTHING, phase: 'invalid', hero: 'invalid' };
  if (load.kind === 'error') return { ...NOTHING, phase: 'error', hero: 'error' };

  const v = load.view;
  switch (v.status) {
    case 'created':
    case 'assigned':
      return { ...NOTHING, phase: 'waiting', hero: v.status, window: true, progress: true };
    case 'picked_up':
    case 'in_transit':
      return {
        ...NOTHING,
        phase: 'moving',
        hero: null,
        map: true,
        position: v.position !== null,
        deliveryCode: v.deliveryCode !== null,
        eta: true,
        driver: v.driver !== null,
        progress: true,
      };
    case 'delivered':
    case 'cancelled':
    case 'failed':
      return { ...NOTHING, phase: 'final', hero: v.status, stepTimes: true, progress: v.status !== 'delivered' };
  }
}

/** A failed request: only `tracking_not_found` means the link itself is bad; anything else can be retried. */
export function loadFromError(code: string): TrackingLoad {
  return code === 'tracking_not_found' ? { kind: 'invalid' } : { kind: 'error', code };
}

/**
 * `driver:moved` on the order's room (sent without `driverId`). It only moves the marker while the parcel is on its
 * way, and never backwards: a position older than the one on screen is ignored.
 */
export function applyMoved(view: TrackingView, p: DriverMoved): TrackingView {
  if (!isMoving(view.status)) return view;
  if (view.position && Date.parse(p.recordedAt) <= Date.parse(view.position.recordedAt)) return view;
  return { ...view, position: { lat: p.lat, lng: p.lng, heading: p.heading, recordedAt: p.recordedAt } };
}

/**
 * A new view from the server (`tracking:updated` or `state:sync`). The server's view replaces ours, but keeps a newer
 * position we already drew from `driver:moved` while the order is still on its way.
 */
export function applyView(prev: TrackingView | null, next: TrackingView): TrackingView {
  if (!prev?.position || !next.position || !isMoving(next.status)) return next;
  return Date.parse(prev.position.recordedAt) > Date.parse(next.position.recordedAt) ? { ...next, position: prev.position } : next;
}

/** Whole minutes until the ETA, rounded, at least 1 (ADR 0010: «aprox.», never seconds). */
export function etaMinutes(at: string, now: number): number {
  return Math.max(1, Math.round((Date.parse(at) - now) / 60_000));
}

export interface ProgressStep {
  status: OrderStatus;
  done: boolean;
  /** The last step of a cancelled or failed order. */
  bad: boolean;
}

const PATH: OrderStatus[] = ['created', 'assigned', 'picked_up', 'in_transit', 'delivered'];

/** Five steps from a status (panel detail): reached steps are done; cancelled or failed replace the last one. */
export function stepsFromStatus(status: OrderStatus, reached: Partial<Record<OrderStatus, boolean>> = {}): ProgressStep[] {
  const bad = status === 'cancelled' || status === 'failed';
  const index = bad ? -1 : PATH.indexOf(status);
  return PATH.map((s, i) => {
    if (i === PATH.length - 1 && bad) return { status, done: true, bad: true };
    return { status: s, done: bad ? !!reached[s] : i <= index, bad: false };
  });
}

/** The five steps of a TrackingView: done when the server gave the step a time. */
export function stepsFromTracking(view: Pick<TrackingView, 'steps'>): ProgressStep[] {
  return view.steps.map((s) => ({
    status: s.status,
    done: s.at !== null,
    bad: (s.status === 'cancelled' || s.status === 'failed') && s.at !== null,
  }));
}
