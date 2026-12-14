'use client';
// Order screens opened by the dispatch screen: the detail (sketch faro-panel-4) and the new order form (faro-panel-3).
// They live in `@/features/orders/**`; the props below are the contract between both features.
import type { Order } from '@faro/contracts';
import { NewOrderDrawer } from '../orders/NewOrderDrawer';
import { OrderDetailView } from '../orders/OrderDetailView';
import type { LiveState } from '../live/state';

export interface OrderDetailSlotProps {
  /** Order clicked in the list or on the map. */
  orderId: number;
  /** `assign`: opened from «Elegir», so the detail starts on the candidates list (GET /orders/{id}/candidates). */
  intent: 'view' | 'assign';
  /** Live drivers and orders, already kept up to date by the socket. */
  live: LiveState;
  onClose: () => void;
}

export function OrderDetailSlot(props: OrderDetailSlotProps) {
  return <OrderDetailView {...props} />;
}

export interface NewOrderSlotProps {
  open: boolean;
  live: LiveState;
  onClose: () => void;
  /** Called with the created order; the screen selects it on the map. `order:updated` keeps it current. */
  onCreated: (order: Order) => void;
}

export function NewOrderSlot(props: NewOrderSlotProps) {
  return <NewOrderDrawer {...props} />;
}
