# Documentation

What each document covers and who it is for. The project overview and how to try it are in the
[README](../README.md); guidance for Claude Code is in [CLAUDE.md](../CLAUDE.md).

| Document | What it covers | Read it if you |
|---|---|---|
| [architecture.md](architecture.md) | The pieces (panel, tracking page, driver app, API, Socket.IO, pg-boss, PostgreSQL, simulator), the path of a position end to end, rooms, what is guaranteed, what is not and the known limits | Want to understand or change the code |
| [api.md](api.md) | The contract: REST endpoints, roles, shapes, error codes, Socket.IO events, rooms and acknowledgements | Build a client, or change an endpoint or an event (this file changes first) |
| [database.md](database.md) | Tables, relations, indexes, the order state machine and the development seed data | Touch the data model, a migration, a query or a state transition |
| [flows.md](flows.md) | Step by step: sign-in, creating and assigning an order, shift and positions, delivery with code, reconnection, a driver without signal, the public link and the simulator | Want to know what happens, in order, in each path a person takes |
| [realtime.md](realtime.md) | Measured latency from a position to the panel's socket (8 and 50 drivers), loss and duplicates across network cuts, the time of the automatic assignment, how to run the measurement and its limits | Want a number for the real-time path, or changed it and need to measure again |
| [development.md](development.md) | Requirements, the local PostgreSQL cluster, running every part, demo users, ports and the local check | Run it, configure it or check a change before a push |
| [decisions/](decisions/README.md) | Architecture decision records: context, decision, consequences (including what is not guaranteed) and discarded alternatives | Ask «why is it done this way?» before changing it |
| [design/](design/) | The sketches of the panel, the driver app and the tracking page, drawn before the code | Change how a screen looks |
| [references.md](references.md) | Public products whose patterns informed the screens, and what was taken from each | Want to know where a pattern came from |

The rules that protect the system (one transition table, emitting after the commit, rooms decided by the server, only
`seguimiento_entregas*` databases) are summarised in [CLAUDE.md](../CLAUDE.md) and explained in
[ADR 0007](decisions/0007-lossless-reconnection-with-sequence-numbers.md),
[ADR 0008](decisions/0008-order-state-machine-with-row-locks.md) and
[ADR 0009](decisions/0009-public-tracking-link-and-delivery-code.md).
