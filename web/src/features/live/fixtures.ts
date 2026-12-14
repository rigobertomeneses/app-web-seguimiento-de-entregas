// Test data builders (fictitious drivers and orders).
import type { Driver, DriverMoved, Order } from '@faro/contracts';

export function driver(over: Partial<Driver> = {}): Driver {
  return {
    id: 1,
    name: 'Diego Molina',
    vehicle: 'moto',
    onShift: true,
    status: 'available',
    lastSeenAt: '2026-12-14T17:00:00Z',
    position: { lat: -34.588, lng: -58.429, heading: 90, recordedAt: '2026-12-14T17:00:00Z' },
    activeOrderId: null,
    ...over,
  };
}

export function order(over: Partial<Order> = {}): Order {
  return {
    id: 10,
    code: 'JE-1042',
    status: 'created',
    recipientName: 'Daniel Correa',
    address: { street: 'Humboldt', number: '1950', area: 'Palermo', lat: -34.585, lng: -58.433 },
    windowStart: '2026-12-14T17:00:00Z',
    windowEnd: '2026-12-14T19:00:00Z',
    driverId: null,
    eta: null,
    delayed: false,
    createdAt: '2026-12-14T16:00:00Z',
    updatedAt: '2026-12-14T16:00:00Z',
    ...over,
  };
}

export function moved(over: Partial<DriverMoved> = {}): DriverMoved {
  return {
    driverId: 1,
    lat: -34.589,
    lng: -58.43,
    heading: 45,
    speedMps: 6,
    recordedAt: '2026-12-14T17:00:05Z',
    receivedAt: '2026-12-14T17:00:05.180Z',
    seq: 41,
    ...over,
  };
}
