// Shared contract between the API, the dispatch panel, the tracking page and the driver app.
// docs/api.md is the reference: change it first, then this file, then the code.
import { z } from 'zod';

export const roles = ['admin', 'dispatcher', 'driver'] as const;
export const Role = z.enum(roles);
export type Role = z.infer<typeof Role>;

export const orderStatuses = ['created', 'assigned', 'picked_up', 'in_transit', 'delivered', 'cancelled', 'failed'] as const;
export const OrderStatus = z.enum(orderStatuses);
export type OrderStatus = z.infer<typeof OrderStatus>;
export const activeOrderStatuses: readonly OrderStatus[] = ['assigned', 'picked_up', 'in_transit'];
export const finalOrderStatuses: readonly OrderStatus[] = ['delivered', 'cancelled', 'failed'];

export const DriverStatus = z.enum(['offline', 'available', 'busy']);
export type DriverStatus = z.infer<typeof DriverStatus>;
export const Vehicle = z.enum(['moto', 'bike', 'car']);
export type Vehicle = z.infer<typeof Vehicle>;

export const errorCodes = [
  'bad_request', 'unauthenticated', 'invalid_credentials', 'forbidden', 'not_found', 'tracking_not_found',
  'invalid_transition', 'driver_not_available', 'driver_off_shift', 'delivery_code_locked', 'validation_failed',
  'invalid_delivery_code', 'rate_limited', 'internal_error', 'service_unavailable',
] as const;
export type ErrorCode = (typeof errorCodes)[number];
export interface ApiError {
  message: string;
  code: ErrorCode;
  errors?: Record<string, string[]>;
  details?: Record<string, unknown>;
}

const Lat = z.number().min(-90).max(90);
const Lng = z.number().min(-180).max(180);
export const LatLng = z.object({ lat: Lat, lng: Lng });
export type LatLng = z.infer<typeof LatLng>;
const IsoDate = z.iso.datetime({ offset: true });

export const User = z.object({ id: z.number().int(), email: z.string(), name: z.string(), role: Role });
export type User = z.infer<typeof User>;

export const LoginRequest = z.object({ email: z.email().max(200), password: z.string().min(1).max(200) });
export type LoginRequest = z.infer<typeof LoginRequest>;

export const DriverPosition = LatLng.extend({ heading: z.number().nullable(), recordedAt: z.string() });
export const Driver = z.object({
  id: z.number().int(),
  name: z.string(),
  vehicle: Vehicle,
  onShift: z.boolean(),
  status: DriverStatus,
  lastSeenAt: z.string().nullable(),
  position: DriverPosition.nullable(),
  activeOrderId: z.number().int().nullable(),
});
export type Driver = z.infer<typeof Driver>;

export const LoginResponse = z.object({ accessToken: z.string(), expiresAt: z.string(), user: User, driver: Driver.nullable() });
export type LoginResponse = z.infer<typeof LoginResponse>;

export const Address = z.object({
  street: z.string().trim().min(1).max(120),
  number: z.string().trim().min(1).max(10),
  area: z.string().trim().min(1).max(60),
  lat: Lat,
  lng: Lng,
  notes: z.string().trim().max(200).optional(),
});
export type Address = z.infer<typeof Address>;

export const Assignment = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('none') }),
  z.object({ mode: z.literal('manual'), driverId: z.number().int().positive() }),
  z.object({ mode: z.literal('auto') }),
]);

export const CreateOrder = z
  .object({
    recipientName: z.string().trim().min(1).max(80),
    address: Address,
    windowStart: IsoDate,
    windowEnd: IsoDate,
    assignment: Assignment.default({ mode: 'none' }),
  })
  .refine((o) => new Date(o.windowEnd) > new Date(o.windowStart), { path: ['windowEnd'], message: 'window_end_before_start' });
export type CreateOrder = z.infer<typeof CreateOrder>;

export const Eta = z.object({ at: z.string(), remainingM: z.number(), approximate: z.literal(true) });
export const Order = z.object({
  id: z.number().int(),
  code: z.string(),
  status: OrderStatus,
  recipientName: z.string(),
  address: Address,
  windowStart: z.string(),
  windowEnd: z.string(),
  driverId: z.number().int().nullable(),
  eta: Eta.nullable(),
  delayed: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Order = z.infer<typeof Order>;

export const EventActor = z.enum(['dispatcher', 'driver', 'system']);
export const OrderEvent = z.object({
  at: z.string(),
  from: OrderStatus.nullable(),
  to: OrderStatus.nullable(),
  type: z.string(),
  actor: EventActor,
  actorName: z.string().nullable(),
  note: z.string().nullable(),
});
export type OrderEvent = z.infer<typeof OrderEvent>;

export const OrderDetail = z.object({
  order: Order,
  driver: Driver.nullable(),
  timeline: z.array(OrderEvent),
  route: z.array(LatLng.extend({ recordedAt: z.string() })),
});
export type OrderDetail = z.infer<typeof OrderDetail>;

export const Candidate = z.object({
  driver: Driver,
  distanceM: z.number().nullable(),
  eligible: z.boolean(),
  reason: z.enum(['off_shift', 'offline', 'busy', 'no_position']).nullable(),
});
export type Candidate = z.infer<typeof Candidate>;

export const ListOrdersQuery = z.object({
  status: z.string().optional().transform((s) => (s ? s.split(',').filter(Boolean) : undefined)).pipe(z.array(OrderStatus).optional()),
  date: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export interface Page<T> { items: T[]; page: number; pageSize: number; total: number }

export const AssignRequest = z.object({ driverId: z.number().int().positive() });
export const ReasonRequest = z.object({ reason: z.string().trim().min(1).max(200) });
export const DeliverRequest = z.object({ code: z.string().regex(/^\d{4}$/) });
export const ShiftRequest = z.object({ onShift: z.boolean() });

export const Position = z.object({
  seq: z.number().int().min(1),
  lat: Lat,
  lng: Lng,
  heading: z.number().min(0).max(360).nullable(),
  speedMps: z.number().min(0).nullable(),
  accuracyM: z.number().min(0).nullable(),
  recordedAt: IsoDate,
});
export type Position = z.infer<typeof Position>;
export const MAX_POSITIONS_PER_BATCH = 500;
export const PositionsBatch = z.object({ positions: z.array(Position).min(1).max(MAX_POSITIONS_PER_BATCH) });
export type PositionsBatch = z.infer<typeof PositionsBatch>;
export interface PositionsAck { accepted: number; duplicates: number; lastSeq: number }

export const TrackingView = z.object({
  company: z.string(),
  orderCode: z.string(),
  status: OrderStatus,
  windowStart: z.string(),
  windowEnd: z.string(),
  eta: z.object({ at: z.string(), approximate: z.literal(true) }).nullable(),
  steps: z.array(z.object({ status: OrderStatus, at: z.string().nullable() })),
  driver: z.object({ shortName: z.string(), vehicle: Vehicle }).nullable(),
  position: DriverPosition.nullable(),
  destination: LatLng.extend({ label: z.string() }),
  deliveryCode: z.string().nullable(),
  deliveredAt: z.string().nullable(),
});
export type TrackingView = z.infer<typeof TrackingView>;

/** Socket.IO events (docs/api.md § Real time). */
export interface DriverMoved {
  driverId?: number;
  lat: number;
  lng: number;
  heading: number | null;
  speedMps: number | null;
  recordedAt: string;
  receivedAt: string;
  seq: number;
}
export type Ack<T extends object = object> = ({ ok: true } & T) | { ok: false; code: ErrorCode };

export interface ServerToClientEvents {
  'driver:moved': (p: DriverMoved) => void;
  'driver:status': (p: { driverId: number; status: DriverStatus; lastSeenAt: string | null }) => void;
  'order:updated': (o: Order) => void;
  'order:assigned': (o: Order) => void;
  'order:unassigned': (o: Order) => void;
  'tracking:updated': (t: TrackingView) => void;
  'assignment:failed': (p: { orderId: number; reason: 'no_driver_available' }) => void;
}
export type SyncAnswer =
  | { drivers: Driver[]; orders: Order[] }
  | { driver: Driver; orders: Order[]; lastSeq: number }
  | { tracking: TrackingView };
export interface ClientToServerEvents {
  'state:sync': (p: Record<string, never>, ack: (a: Ack<SyncAnswer>) => void) => void;
  'driver:positions': (p: PositionsBatch, ack: (a: Ack<PositionsAck>) => void) => void;
  'order:watch': (p: { orderId: number }, ack: (a: Ack) => void) => void;
  'order:unwatch': (p: { orderId: number }, ack: (a: Ack) => void) => void;
}

export const SyncRequest = z.object({}).optional();
export const OrderWatchRequest = z.object({ orderId: z.number().int().positive() });

export const rooms = {
  dispatch: 'dispatch',
  driver: (id: number) => `driver:${id}`,
  order: (id: number) => `order:${id}`,
} as const;

/** Business constants shared by API, panel and app. */
export const OFFLINE_AFTER_MS = 60_000;
export const POSITION_INTERVAL_MS = 3_000;
export const MAX_DELIVERY_ATTEMPTS = 3;
export const OUTBOX_LIMIT = 2_000;
