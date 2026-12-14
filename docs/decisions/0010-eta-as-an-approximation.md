# 0010. The estimated time of arrival is an approximation, and says so

- Status: accepted (implemented in the API, the panel and the app, always labelled «aprox.»)
- Date: 2026-12-14

## Context

The customer and the dispatcher want an estimated time of arrival (ETA). An accurate ETA needs a routing engine with
live traffic, which the project does not have: routes along streets exist only for the simulator
([ADR 0011](0011-simulator-routes-precomputed-with-osrm.md)).

## Decision

- **ETA = straight-line distance from the driver to the destination × 1.3 (detour factor) ÷ the vehicle's average
  speed** (moto 25 km/h, bike 15, car 20). Real drivers have no precomputed route, so the straight line is the only
  distance available; the factor and the speeds are constants in `api/src/orders/eta.ts`.
- **Only while the parcel is on its way** (`picked_up`, `in_transit`) and the driver's position is known; otherwise
  `eta` is `null`.
- **No event of its own:** the ETA travels inside `Order` and `TrackingView`, computed when they are read, so every
  `order:updated`, `tracking:updated` and `state:sync` carries the current value with `approximate: true`
  ([api](../api.md)).
- **Every screen labels it as an estimate** («aprox.») and shows rounded minutes, never seconds.

## Consequences

- No external service is called to compute it.
- **It does not guarantee** accuracy: traffic, traffic lights, parking and waiting at the door are not modelled.
- **It does not guarantee** a steady countdown: a detour or a stop can make the ETA grow.
- The formula and its parameters are documented, so a reader knows exactly what the number means.

## Alternatives considered

- **A paid routing or traffic API:** better numbers, but a key, billing and a call on every update.
- **A self-hosted routing engine:** accurate along streets, but a large service to run for a demo.
- **No ETA:** honest but less useful; the customer's main question is «when».
