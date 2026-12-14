// REST calls of the driver app (docs/api.md § Endpoints). Bodies are typed by @faro/contracts.
import type { Driver, LoginRequest, LoginResponse, Order, OrderDetail, OrderStatus, Page, Position, PositionsAck, PositionsBatch, User } from '@faro/contracts';
import { http } from './client';
import { toFailure } from './errors';

async function call<T>(run: () => Promise<{ data: T }>): Promise<T> {
  try {
    return (await run()).data;
  } catch (err) {
    throw toFailure(err);
  }
}

export const api = {
  login: (body: LoginRequest) => call(() => http.post<LoginResponse>('/auth/login', body)),
  me: () => call(() => http.get<{ user: User; driver: Driver | null }>('/auth/me')),
  setShift: (onShift: boolean) => call(() => http.post<Driver>('/me/shift', { onShift })),
  postPositions: (positions: Position[]) =>
    call(() => http.post<PositionsAck>('/me/positions', { positions } satisfies PositionsBatch)),
  /** A driver only gets own orders. `date` filters by the day of the window start (YYYY-MM-DD). */
  listOrders: (query: { date?: string; status?: OrderStatus[]; pageSize?: number }) =>
    call(() => http.get<Page<Order>>('/orders', {
      params: { date: query.date, status: query.status?.join(','), pageSize: query.pageSize ?? 100 },
    })),
  orderDetail: (id: number) => call(() => http.get<OrderDetail>(`/orders/${id}`)),
  pickup: (id: number) => call(() => http.post<Order>(`/orders/${id}/pickup`, {})),
  start: (id: number) => call(() => http.post<Order>(`/orders/${id}/start`, {})),
  deliver: (id: number, code: string) => call(() => http.post<Order>(`/orders/${id}/deliver`, { code })),
  fail: (id: number, reason: string) => call(() => http.post<Order>(`/orders/${id}/fail`, { reason })),
};
