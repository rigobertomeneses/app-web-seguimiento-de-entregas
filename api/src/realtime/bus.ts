// The only way modules emit to clients. Rooms and event names come from @faro/contracts (docs/api.md § Real time).
// Emitting after the transaction commits is the caller's job: a rolled-back change must never reach a client.
import { rooms, type ClientToServerEvents, type DriverMoved, type DriverStatus, type Order, type ServerToClientEvents, type TrackingView } from '@faro/contracts';
import type { Server } from 'socket.io';

export type Io = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export interface SocketData {
  kind: 'staff' | 'driver' | 'tracking';
  userId: number | null;
  driverId: number | null;
  orderId: number | null;
}

export class Bus {
  constructor(private io: Io | null) {}
  attach(io: Io) { this.io = io; }

  orderUpdated(order: Order) {
    this.io?.to(rooms.dispatch).emit('order:updated', order);
    if (order.driverId) this.io?.to(rooms.driver(order.driverId)).emit('order:updated', order);
  }
  orderAssigned(order: Order) {
    if (order.driverId) this.io?.to(rooms.driver(order.driverId)).emit('order:assigned', order);
  }
  orderUnassigned(order: Order, driverId: number) {
    this.io?.to(rooms.driver(driverId)).emit('order:unassigned', order);
  }
  trackingUpdated(orderId: number, view: TrackingView) {
    this.io?.to(rooms.order(orderId)).emit('tracking:updated', view);
  }
  driverMoved(p: DriverMoved & { driverId: number }, activeOrderId: number | null) {
    this.io?.to(rooms.dispatch).emit('driver:moved', p);
    if (activeOrderId) {
      const { driverId: _omit, ...publicPosition } = p;
      this.io?.to(rooms.order(activeOrderId)).except(rooms.dispatch).emit('driver:moved', publicPosition);
    }
  }
  driverStatus(driverId: number, status: DriverStatus, lastSeenAt: Date | null) {
    this.io?.to(rooms.dispatch).emit('driver:status', { driverId, status, lastSeenAt: lastSeenAt?.toISOString() ?? null });
  }
  assignmentFailed(orderId: number) {
    this.io?.to(rooms.dispatch).emit('assignment:failed', { orderId, reason: 'no_driver_available' });
  }
}
