# 0009. Customers follow a public link with an unguessable token; the delivery code is shown there

- Status: accepted (implemented; only the SHA-256 of the token is stored, and the public page was checked in every state and with an invalid link)
- Date: 2026-12-14

## Context

Faro has three actors: the dispatcher (panel, role `dispatcher`), the driver (app, role `driver`) and the customer,
who receives the order and should not need an account. The customer wants to see where the order is and when it will
arrive. The driver needs proof that the order reached the right person; products in this field use a short code the
customer tells the driver at the door.

## Decision

- **Each order gets a tracking token**, random and long enough not to be guessed (at least 128 bits). The public link
  contains it; there is no list of orders and no search on the public side.
- **The tracking page** shows the status, the estimated time ([ADR 0010](0010-eta-as-an-approximation.md)), the
  destination and, only during `picked_up` and `in_transit`, the driver's position and first name. Its socket joins
  only `order:{orderId}` and is read-only ([ADR 0001](0001-node-fastify-and-socket-io.md)).
- **The delivery code is shown on the tracking page.** The driver types it in the app to mark the order `delivered`;
  a wrong code is rejected and counted, and the panel is told without the code.
- The page stops showing the driver's position once the order is delivered, cancelled or failed.
- Notifications to the customer (SMS, email) are only written to a log in the MVP.

## Consequences

- The customer needs nothing but the link.
- **It does not guarantee** that only the customer sees the code: **whoever has the link has the code.** The link is
  the secret. This is a documented limit of the MVP.
- **It does not guarantee** that a leaked link stops working at once: the token stays valid while the order is active
  and for a short time after.
- Data of other orders, and driver data outside the delivery, never travel to the page; this is enforced by the
  contract's response shapes and covered by tests, not by hiding fields in the client.
- The public route takes no login, so it and the code attempts need rate limits.

## Alternatives considered

- **Customer accounts:** stronger, but a login for a single delivery is friction the product does not need.
- **Sequential or short ids in the link:** guessable; anyone could follow other orders.
- **Sending the code through another channel (SMS, email):** separates link and code, but needs a real messaging
  provider; out of the MVP.
- **No code, the driver just taps «Entregado»:** no proof of delivery at all.
