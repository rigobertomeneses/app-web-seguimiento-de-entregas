---
name: run-locally
description: Starts Faro on this machine - the local PostgreSQL cluster, migrations and seed data, the API, the panel and the driver app - and checks that each part answers. Use when asked to "run it", "start the project", "open the panel", or before trying a change in the real app instead of only in tests.
---

# Run locally

Reference: [docs/development.md](../../../docs/development.md). Ports: API and Socket.IO 4100, panel and tracking page
3100, PostgreSQL 5440, Metro 8081.

## 1. Database

```bash
npm run db:status      # is the cluster in .pgdata/ running?
npm run db:init        # only the first time: creates the cluster and writes api/.env
npm run db:start       # after a reboot
npm run migrate
npm run seed           # demo day; prints the tracking tokens. `npm run seed -- --base` for the bare data
```

- Never read, print or edit `api/.env`: `db:init` writes it, and the guard hook denies it. Its shape is in
  `api/.env.example`.
- Never touch `.pgdata/` by hand; only the `db:*` scripts manage it.
- Only `seguimiento_entregas*` databases. If a command would hit another name, stop.

## 2. API, panel and app

Run each in its own background terminal and wait for its port, instead of sleeping:

```bash
npm run dev:api        # http://localhost:4100/api/v1/health → {"status":"ok","db":"ok","queue":"ok"}
npm run dev:web        # http://localhost:3100 → redirects to /es
npm run dev:mobile     # Expo: open it in Expo Go (Android emulator reaches the API at 10.0.2.2:4100)
```

- Demo users are in `docs/development.md`; their password is `SEED_PASSWORD`, which you do not read. Ask the owner
  to sign in, or use a flow that does not need it (the public tracking page with a token printed by the seed).
- A phone on the local network needs the API listening beyond `127.0.0.1` (`HOST`) and `EXPO_PUBLIC_API_URL`; ask
  before changing either.
- To see drivers move without a phone, use the `simulate` skill.

## 3. Check it answers

| Part | Check |
|---|---|
| API | `GET /api/v1/health` is 200 with `db: ok` and `queue: ok` (`queue: disabled` means `JOBS_ENABLED=false`) |
| Panel | `/es/ingresar` renders; after sign-in the header chip says live, not «Reconectando…» |
| Tracking page | `/es/seguimiento/<token>` shows the order; a made-up token shows «El enlace no es válido o ya venció» |
| App | The login screen loads in Expo Go and the connection banner clears after sign-in |

## 4. When you finish

Stop what you started (dev servers, simulator). Leave the cluster running unless asked; `npm run db:stop` stops it.
Report which parts you saw working and which you did not open.
