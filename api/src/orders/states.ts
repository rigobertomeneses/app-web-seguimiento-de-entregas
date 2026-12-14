// The order state machine of docs/database.md § Order states, in one place (ADR 0008). Every status change goes
// through service.ts, which reads this table; nothing else writes orders.status.
import type { OrderStatus } from '@faro/contracts';

export type ActorType = 'dispatcher' | 'driver' | 'system';
export type OrderAction = 'assign' | 'unassign' | 'cancel' | 'pickup' | 'start' | 'deliver' | 'fail';
export type TimestampColumn = 'assignedAt' | 'pickedUpAt' | 'inTransitAt' | 'deliveredAt' | 'cancelledAt' | 'failedAt';

export interface Transition {
  from: readonly OrderStatus[];
  to: OrderStatus;
  actors: readonly ActorType[];
  /** order_events.type written by the transition */
  event: string;
  /** What happens to the order's driver: taken (available → busy), released (busy → available) or untouched. */
  driver: 'take' | 'release' | 'none';
}

export const transitions: Record<OrderAction, Transition> = {
  assign: { from: ['created'], to: 'assigned', actors: ['dispatcher', 'system'], event: 'assigned', driver: 'take' },
  unassign: { from: ['assigned'], to: 'created', actors: ['dispatcher'], event: 'unassigned', driver: 'release' },
  cancel: { from: ['created', 'assigned'], to: 'cancelled', actors: ['dispatcher'], event: 'cancelled', driver: 'release' },
  pickup: { from: ['assigned'], to: 'picked_up', actors: ['driver'], event: 'picked_up', driver: 'none' },
  start: { from: ['picked_up'], to: 'in_transit', actors: ['driver'], event: 'in_transit', driver: 'none' },
  deliver: { from: ['in_transit'], to: 'delivered', actors: ['driver'], event: 'delivered', driver: 'release' },
  fail: { from: ['picked_up', 'in_transit'], to: 'failed', actors: ['driver', 'dispatcher'], event: 'failed', driver: 'release' },
};

/** The timestamp column set when an order reaches a status (`created` uses created_at). */
export const timestampOf: Partial<Record<OrderStatus, TimestampColumn>> = {
  assigned: 'assignedAt',
  picked_up: 'pickedUpAt',
  in_transit: 'inTransitAt',
  delivered: 'deliveredAt',
  cancelled: 'cancelledAt',
  failed: 'failedAt',
};

export const isActive = (s: string) => s === 'assigned' || s === 'picked_up' || s === 'in_transit';
export const isFinal = (s: string) => s === 'delivered' || s === 'cancelled' || s === 'failed';
/** Statuses in which the driver is on the way: position, ETA and map are shown. */
export const isMoving = (s: string) => s === 'picked_up' || s === 'in_transit';

/** The tracking link keeps working this long after the order reaches a final state (docs/database.md). */
export const TRACKING_TTL_AFTER_FINAL_MS = 24 * 3_600_000;
