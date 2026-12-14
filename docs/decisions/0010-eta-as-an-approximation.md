# 0010. The estimated time of arrival is an approximation, and says so

- Status: proposed (not implemented yet)
- Date: 2026-12-14

## Context

The customer and the dispatcher want an estimated time of arrival (ETA). An accurate ETA needs a routing engine with
live traffic, which the project does not have: routes along streets exist only for the simulator
([ADR 0011](0011-simulator-routes-precomputed-with-osrm.md)).

## Decision

- **ETA = remaining distance ÷ average speed.** The remaining distance is measured along the order's route when there
  is one, and otherwise as the straight line multiplied by a configurable detour factor. The average speed is a
  configuration value.
- **The ETA is recalculated** on status changes and, while the driver moves, at most every few seconds, and is emitted
  as `order.eta_updated` with a flag that marks it as **approximate** ([api](../api.md)).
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
