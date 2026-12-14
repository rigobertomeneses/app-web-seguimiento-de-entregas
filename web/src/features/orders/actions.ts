// What a dispatcher may do with an order in each state (docs/database.md § Order states). The API enforces it;
// the panel only offers what the transition table allows, and handles the 409 when the state moved meanwhile.
import type { OrderStatus } from '@faro/contracts';

export type OrderAction = 'autoAssign' | 'chooseDriver' | 'unassign' | 'cancel' | 'fail' | 'regenerateLink';

export function availableActions(status: OrderStatus): OrderAction[] {
  switch (status) {
    case 'created':
      return ['autoAssign', 'chooseDriver', 'cancel', 'regenerateLink'];
    case 'assigned':
      return ['unassign', 'cancel', 'regenerateLink'];
    case 'picked_up':
    case 'in_transit':
      return ['fail', 'regenerateLink'];
    default:
      // Delivered, cancelled or failed: nothing left to do (the link keeps working 24 h after the end).
      return [];
  }
}

/** Codes that mean «the order changed under you»: show the message and reload the detail. */
export function isConflict(status: number): boolean {
  return status === 409;
}
