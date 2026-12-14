// Fetch client for /api/v1. Errors carry the stable `code` of docs/api.md; the UI translates the code and never
// shows the server's `message`. A 401 on an authenticated call clears the session and sends the user to login.
import {
  finalOrderStatuses,
  LoginResponse,
  TrackingView,
  type ApiError,
  type Candidate,
  type CreateOrder,
  type Driver,
  type LoginRequest,
  type Order,
  type OrderDetail,
  type Page,
} from '@faro/contracts';
import { API_BASE } from './config';
import { clearSession, readSession } from './session';

/** The API reads `date` as a day in Buenos Aires, where the operation runs. */
function todayInBuenosAires(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
}

/** Codes produced by the client itself, next to the ErrorCode values of the contract. */
export type ClientErrorCode = 'network_error' | 'sync_timeout' | 'unexpected_response';

export class ApiFailure extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly fieldErrors?: Record<string, string[]>,
    public readonly details?: Record<string, unknown>,
  ) {
    super(code);
    this.name = 'ApiFailure';
  }
}

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

/** The authenticated shell registers how to go back to login. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  locale: string;
  /** Default true: send the Bearer token and treat 401 as an expired session. */
  auth?: boolean;
  signal?: AbortSignal;
}

export async function apiFetch<T>(path: string, opts: RequestOptions): Promise<T> {
  const auth = opts.auth ?? true;
  const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': opts.locale };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const session = readSession();
    if (session) headers.Authorization = `Bearer ${session.accessToken}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiFailure(0, 'network_error');
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new ApiFailure(res.status, 'unexpected_response');
    }
  }

  if (!res.ok) {
    const e = (data ?? {}) as Partial<ApiError>;
    const code = typeof e.code === 'string' ? e.code : res.status >= 500 ? 'internal_error' : 'unexpected_response';
    if (res.status === 401 && auth) {
      clearSession();
      onUnauthorized?.();
    }
    throw new ApiFailure(res.status, code, e.errors, e.details);
  }
  return data as T;
}

export const api = {
  login: async (body: LoginRequest, locale: string) => {
    const raw = await apiFetch<unknown>('/auth/login', { method: 'POST', body, locale, auth: false });
    // The panel needs the token and the user only; `driver` matters to the app.
    const parsed = LoginResponse.pick({ accessToken: true, expiresAt: true, user: true }).safeParse(raw);
    if (!parsed.success) throw new ApiFailure(200, 'unexpected_response');
    return parsed.data;
  },
  health: (locale: string, signal?: AbortSignal) =>
    apiFetch<{ status: string }>('/health', { locale, auth: false, signal }),
  drivers: (locale: string) => apiFetch<Driver[]>('/drivers', { locale }),
  /** POST /orders/{id}/auto-assign → 202 { status: "searching" }; the result arrives by socket. */
  autoAssign: (orderId: number, locale: string) =>
    apiFetch<{ status: 'searching' }>(`/orders/${orderId}/auto-assign`, { method: 'POST', locale }),
  assign: (orderId: number, driverId: number, locale: string) =>
    apiFetch<Order>(`/orders/${orderId}/assign`, { method: 'POST', body: { driverId }, locale }),
  /** POST /orders → 201 Order + trackingUrl: the only time the link is returned (only its hash is stored). */
  createOrder: (body: CreateOrder, locale: string) =>
    apiFetch<Order & { trackingUrl: string }>('/orders', { method: 'POST', body, locale }),
  orderDetail: (orderId: number, locale: string, signal?: AbortSignal) =>
    apiFetch<OrderDetail>(`/orders/${orderId}`, { locale, signal }),
  candidates: (orderId: number, locale: string, signal?: AbortSignal) =>
    apiFetch<Candidate[]>(`/orders/${orderId}/candidates`, { locale, signal }),
  /** Today's finished orders (Buenos Aires day): `state:sync` lists only open ones. */
  finishedToday: (locale: string) =>
    apiFetch<Page<Order>>(`/orders?status=${finalOrderStatuses.join(',')}&date=${todayInBuenosAires()}&pageSize=100`, { locale }),
  unassign: (orderId: number, locale: string) => apiFetch<Order>(`/orders/${orderId}/unassign`, { method: 'POST', body: {}, locale }),
  cancel: (orderId: number, reason: string, locale: string) =>
    apiFetch<Order>(`/orders/${orderId}/cancel`, { method: 'POST', body: { reason }, locale }),
  fail: (orderId: number, reason: string, locale: string) =>
    apiFetch<Order>(`/orders/${orderId}/fail`, { method: 'POST', body: { reason }, locale }),
  /** New link; the previous one stops working at once. */
  regenerateLink: (orderId: number, locale: string) =>
    apiFetch<{ trackingUrl: string }>(`/orders/${orderId}/tracking-link`, { method: 'POST', body: {}, locale }),
  /** Public tracking page: no session. Unknown, malformed and expired tokens all answer `tracking_not_found`. */
  tracking: async (token: string, locale: string, signal?: AbortSignal) => {
    const raw = await apiFetch<unknown>(`/tracking/${encodeURIComponent(token)}`, { locale, auth: false, signal });
    const parsed = TrackingView.safeParse(raw);
    if (!parsed.success) throw new ApiFailure(200, 'unexpected_response');
    return parsed.data;
  },
};
