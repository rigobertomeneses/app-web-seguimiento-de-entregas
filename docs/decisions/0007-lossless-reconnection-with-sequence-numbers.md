# 0007. Lossless reconnection: numbered positions, idempotent upload, current state on reconnect

- Status: accepted (implemented; a network cut of about 34 s on an Android emulator left `seq` 1–148 with no gaps or duplicates, and the simulator showed the same with a 20 s cut)
- Date: 2026-12-14

## Context

Drivers lose signal in tunnels, garages and dead zones. When that happens, the route the customer and the dispatcher
see should not have holes, and positions should not be counted twice when they come back. Clients that were
disconnected (panel, app or public page) also miss events.

Observed in a throwaway spike (socket.io 4.8.4): after a reconnection the socket has a **new id**, the authentication
middleware runs again, **room membership is not kept** (the server must join the socket again on every `connection`),
and **events emitted during the outage are lost**.

## Decision

- **The app numbers every position** with a per-driver sequence number (`seq`, increasing, kept across app restarts)
  and its capture time.
- **Without a connection, positions are queued** in AsyncStorage. When the connection returns, the app sends them **in
  batches, in `seq` order**, and removes each batch only after the API acknowledges it.
- **The API accepts each position once:** a unique constraint on driver and `seq` turns a repeated batch into a no-op
  (`ON CONFLICT DO NOTHING`), and the acknowledgement reports which numbers were stored.
- **Only positions work offline.** Status changes and the delivery with code require a connection; without one the app
  shows the error and lets the driver retry. Queuing status changes would create conflicts that surface minutes later.
- **On every reconnection each client asks for the current state** with `state:sync` ([API](../api.md#real-time-socketio-4)) and then applies live events. The server
  joins the socket to its rooms again on every `connection` ([ADR 0001](0001-node-fastify-and-socket-io.md)). The panel
  and the tracking page draw positions in `seq` order, not in arrival order ([flows](../flows.md)).

## Consequences

- A 30-second outage should leave the route complete and without duplicates once the batch arrives; this is the
  acceptance test of the requirement.
- Late positions complete the drawn route but do not move the current marker backwards: the marker follows the
  highest `seq`.
- **It does not guarantee** positions that were never captured: if the app was closed, there is nothing to send.
- **It does not guarantee** replay of other events: a client that missed an `order:updated` gets the current
  state, not the history of what happened while it was away.
- **It does not guarantee** unlimited storage: a very long outage could fill the local queue, so the queue is capped
  and the oldest positions are dropped with a warning.
- **Not verified yet:** the outage test on the emulator with the real app.

## Alternatives considered

- **Trusting the connection:** simplest, and the route would have gaps every time a driver loses signal.
- **Socket.IO `connectionStateRecovery`:** replays missed events for short outages, but only within a time window and
  within one process, and it does not cover positions captured while offline; asking for the current state is simpler
  and always correct.
- **Queuing status changes offline too:** possible with versions and `409` on return, but a delivery marked offline
  and rejected later is confusing for the driver and the customer.
- **Deduplicating by capture time:** two positions can share a timestamp, and the phone's clock can jump.
