// Schema owned by the orchestrator (ADR 0005). Agents never edit it: they ask for a change.
// docs/database.md explains each table and the rules the code adds.
import { sql } from 'drizzle-orm';
import {
  bigserial, boolean, check, doublePrecision, index, integer, jsonb, pgTable, serial, smallint, text, timestamp,
  uniqueIndex, varchar,
} from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: varchar('email', { length: 200 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: varchar('name', { length: 80 }).notNull(),
  role: varchar('role', { length: 20 }).notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [check('users_role_check', sql`${t.role} in ('admin','dispatcher','driver')`)]);

export const drivers = pgTable('drivers', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().unique().references(() => users.id),
  vehicle: varchar('vehicle', { length: 10 }).notNull(),
  onShift: boolean('on_shift').notNull().default(false),
  status: varchar('status', { length: 10 }).notNull().default('offline'),
  lastSeenAt: ts('last_seen_at'),
  lastLat: doublePrecision('last_lat'),
  lastLng: doublePrecision('last_lng'),
  lastHeading: doublePrecision('last_heading'),
  lastRecordedAt: ts('last_recorded_at'),
  lastSeq: integer('last_seq').notNull().default(0),
  lastBroadcastSeq: integer('last_broadcast_seq').notNull().default(0),
}, (t) => [
  check('drivers_status_check', sql`${t.status} in ('offline','available','busy')`),
  check('drivers_vehicle_check', sql`${t.vehicle} in ('moto','bike','car')`),
]);

export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  code: varchar('code', { length: 20 }).notNull().unique(),
  status: varchar('status', { length: 12 }).notNull().default('created'),
  recipientName: varchar('recipient_name', { length: 80 }).notNull(),
  street: varchar('street', { length: 120 }).notNull(),
  number: varchar('number', { length: 10 }).notNull(),
  area: varchar('area', { length: 60 }).notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  notes: varchar('notes', { length: 200 }),
  windowStart: ts('window_start').notNull(),
  windowEnd: ts('window_end').notNull(),
  driverId: integer('driver_id').references(() => drivers.id),
  deliveryCode: varchar('delivery_code', { length: 4 }).notNull(),
  deliveryAttempts: smallint('delivery_attempts').notNull().default(0),
  createdBy: integer('created_by').references(() => users.id),
  assignedAt: ts('assigned_at'),
  pickedUpAt: ts('picked_up_at'),
  inTransitAt: ts('in_transit_at'),
  deliveredAt: ts('delivered_at'),
  cancelledAt: ts('cancelled_at'),
  failedAt: ts('failed_at'),
  failureReason: varchar('failure_reason', { length: 200 }),
  version: integer('version').notNull().default(1),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
}, (t) => [
  check('orders_status_check', sql`${t.status} in ('created','assigned','picked_up','in_transit','delivered','cancelled','failed')`),
  check('orders_driver_when_active', sql`${t.status} not in ('assigned','picked_up','in_transit') or ${t.driverId} is not null`),
  index('orders_status_window_idx').on(t.status, t.windowStart),
  // One active order per driver (ADR 0008): the database holds it even if two assignments race.
  uniqueIndex('orders_one_active_per_driver').on(t.driverId).where(sql`${t.status} in ('assigned','picked_up','in_transit')`),
]);

export const orderEvents = pgTable('order_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  orderId: integer('order_id').notNull().references(() => orders.id),
  type: varchar('type', { length: 30 }).notNull(),
  fromStatus: varchar('from_status', { length: 12 }),
  toStatus: varchar('to_status', { length: 12 }),
  actorType: varchar('actor_type', { length: 12 }).notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id),
  note: varchar('note', { length: 200 }),
  createdAt: ts('created_at').notNull().defaultNow(),
}, (t) => [index('order_events_order_idx').on(t.orderId, t.createdAt)]);

export const driverLocations = pgTable('driver_locations', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  driverId: integer('driver_id').notNull().references(() => drivers.id),
  seq: integer('seq').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  heading: doublePrecision('heading'),
  speedMps: doublePrecision('speed_mps'),
  accuracyM: doublePrecision('accuracy_m'),
  recordedAt: ts('recorded_at').notNull(),
  receivedAt: ts('received_at').notNull().defaultNow(),
  orderId: integer('order_id').references(() => orders.id),
}, (t) => [
  // A resent batch is harmless: ON CONFLICT (driver_id, seq) DO NOTHING (ADR 0007).
  uniqueIndex('driver_locations_driver_seq').on(t.driverId, t.seq),
  index('driver_locations_order_idx').on(t.orderId, t.recordedAt),
  index('driver_locations_driver_recent_idx').on(t.driverId, t.recordedAt.desc()),
]);

export const trackingTokens = pgTable('tracking_tokens', {
  orderId: integer('order_id').primaryKey().references(() => orders.id),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: ts('expires_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').notNull().references(() => orders.id),
  channel: varchar('channel', { length: 10 }).notNull().default('email'),
  toAddress: varchar('to_address', { length: 200 }).notNull(),
  template: varchar('template', { length: 40 }).notNull(),
  payload: jsonb('payload').notNull().default({}),
  createdAt: ts('created_at').notNull().defaultNow(),
});
