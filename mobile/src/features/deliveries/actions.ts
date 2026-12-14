// Calls of the deliveries screens. Every state change goes to the API (the only source of truth): the answer replaces
// the order in Redux at once, and the same order arrives again by `order:updated`, which is harmless.
import type { Order, OrderDetail } from '@faro/contracts';
import { api } from '../../core/api/endpoints';
import { AppFailure, toFailure } from '../../core/api/errors';
import { displayTimeZone } from '../../core/i18n';
import { actions, store } from '../../core/store';
import { localDay, stateChangeBlock, type PrimaryAction } from './logic';

let dayRequest = 0;

/** Today's orders of the driver (any state): header counts, the history tab and finished orders. */
export async function loadDay(): Promise<void> {
  if (store.getState().session.status !== 'signedIn') return;
  const request = ++dayRequest;
  const date = localDay(new Date(), displayTimeZone());
  store.dispatch(actions.day.loading());
  try {
    const page = await api.listOrders({ date });
    if (request === dayRequest) store.dispatch(actions.day.loaded({ date, orders: page.items }));
  } catch (err) {
    if (request === dayRequest) store.dispatch(actions.day.failed(toFailure(err).code));
  }
}

export async function loadOrderDetail(id: number): Promise<OrderDetail> {
  const detail = await api.orderDetail(id);
  store.dispatch(actions.driver.orderChanged(detail.order));
  return detail;
}

/** D-20: without a synced socket the app does not try a state change. */
function ensureConnected(): void {
  if (stateChangeBlock(store.getState().connection)) throw new AppFailure('offline');
}

async function applied(run: () => Promise<Order>): Promise<Order> {
  ensureConnected();
  try {
    const order = await run();
    store.dispatch(actions.driver.orderChanged(order));
    void loadDay();
    return order;
  } catch (err) {
    const failure = toFailure(err);
    // The order moved on elsewhere (dispatch failed or reassigned it): show what the server has.
    if (failure.code === 'invalid_transition' || failure.code === 'forbidden' || failure.code === 'not_found') void loadDay();
    throw failure;
  }
}

export function advanceOrder(id: number, action: Exclude<PrimaryAction, 'deliver'>): Promise<Order> {
  return applied(() => (action === 'pickup' ? api.pickup(id) : api.start(id)));
}

export function deliverOrder(id: number, code: string): Promise<Order> {
  return applied(() => api.deliver(id, code));
}

export function failOrder(id: number, reason: string): Promise<Order> {
  return applied(() => api.fail(id, reason));
}
