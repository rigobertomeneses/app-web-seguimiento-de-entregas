'use client';
// Extension points for T10. The dispatch screen already opens these; T10 replaces each body with the real
// component from `@/features/orders/**` (keeping the props), e.g.:
//   export { OrderDetailDrawer as OrderDetailSlot } from '@/features/orders/OrderDetailDrawer';
// Until then they render nothing, and the dispatch screen works without them.
import type { Order } from '@faro/contracts';
import type { LiveState } from '../live/state';

export interface OrderDetailSlotProps {
  /** Order clicked in the list or on the map. */
  orderId: number;
  /** `assign`: opened from «Elegir», so the detail should start on the candidates list (GET /orders/{id}/candidates). */
  intent: 'view' | 'assign';
  /** Live drivers and orders, already kept up to date by the socket. */
  live: LiveState;
  onClose: () => void;
}

export function OrderDetailSlot(_props: OrderDetailSlotProps) {
  return null;
}

export interface NewOrderSlotProps {
  open: boolean;
  live: LiveState;
  onClose: () => void;
  /** Called with the created order; the screen selects it on the map. `order:updated` keeps it current. */
  onCreated: (order: Order) => void;
}

export function NewOrderSlot(_props: NewOrderSlotProps) {
  return null;
}
