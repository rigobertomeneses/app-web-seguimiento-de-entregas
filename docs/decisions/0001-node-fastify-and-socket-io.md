# 0001. Node.js with Fastify and Socket.IO, authenticated at the handshake

- Status: accepted (implemented with Fastify 5.12 and Socket.IO 4.8; handshake, server-assigned rooms and resync on reconnection measured against the running API)
- Date: 2026-12-14

## Context

Faro follows deliveries for Jacarandá Envíos, a fictitious courier company. Three kinds of clients need the same
events within a second or two: the dispatcher's panel, the driver's app and the customer's public tracking page.
Positions arrive about once per second per driver, and order changes must reach every party that follows the order.
The API also has a REST surface (sessions, orders, drivers) that has to validate every input.

Each connection must only receive what its owner may see: a driver must not receive another driver's orders, and a
customer must not receive anything beyond their own order.

## Decision

- **Node.js with TypeScript, Fastify 5 for REST and Socket.IO 4 for real time**, both on the same HTTP server and
  port. Fastify validates requests and responses against schemas derived from the shared contract
  ([ADR 0005](0005-monorepo-with-shared-zod-contracts.md)).
- **Short-lived JWTs** for the panel (`dispatcher`) and the app (`driver`). The Socket.IO handshake receives the same
  token in `auth.token`; a middleware verifies it before the connection is accepted and rejects it otherwise.
- **The server, never the client, decides the rooms.** On every `connection` the server joins the socket to the rooms
  its token allows: `dispatch` for a dispatcher, `driver:{id}` for a driver, `order:{orderId}` for a public
  tracking token ([ADR 0009](0009-public-tracking-link-and-delivery-code.md)). Clients cannot ask to join a room by
  name.
- Events are emitted to rooms, with names and payloads defined in the contract ([api](../api.md)).

Measured in a throwaway spike (fastify 5.12.9, socket.io and socket.io-client 4.8.4, Node 26): a client with an
invalid token got `connect_error`; a valid one joined its room, received an event, reconnected by itself after a forced
transport close and received again.

## Consequences

- One language across API, panel, app and contract; the contract package is imported, not copied.
- Socket.IO adds reconnection with back-off, rooms and acknowledgements on top of WebSocket. Its long-polling
  fallback is **not** used: the three clients connect with `transports: ['websocket']`, so a network that blocks
  WebSocket gets no real time.
- An expiring token does not close an open socket by itself; the authentication middleware runs again on every
  reconnection, so clients refresh the token before reconnecting.
- **It does not guarantee** delivery of events emitted while a socket is disconnected: after a reconnection the socket
  has a new id and those events are gone. Recovery is a separate decision
  ([ADR 0007](0007-lossless-reconnection-with-sequence-numbers.md)).
- **It does not guarantee** horizontal scaling: rooms live in one process. More than one API instance would need a
  Socket.IO adapter, which the MVP does not include.
- **Measured** on one machine ([realtime](../realtime.md)): from a position to the dispatch socket, p50 12 ms and
  p95 17 ms with 8 drivers, p50 37 ms and p95 116 ms with 50, one position per second each. One process is enough
  at that scale; the figures do not include a real network or the browser's paint.

## Alternatives considered

- **Laravel with Reverb:** a solid option, but the requested stack was Node.js with Socket.IO.
- **Express:** simpler, but no schema validation or typed routes out of the box.
- **NestJS:** good structure, but more ceremony (modules, decorators, providers) than an MVP of this size needs.
- **Plain `ws`:** lighter, but rooms, reconnection and acknowledgements would have to be written by hand.
- **Cookie sessions for the socket:** the app is not a browser and the public page has no session; one token scheme
  for REST and socket is simpler to reason about.
