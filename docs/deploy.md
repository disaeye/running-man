# Deployment & Compose Operations

Running Man separates stateful PostgreSQL ([compose.db.yaml](../compose.db.yaml)) from stateless app containers ([compose.yaml](../compose.yaml)) under a single production stack shared for operations and debugging.

## Topology & Persistence

```
Browser → https://running.532333.xyz → openresty (host)
   ├── /api/*  /auth/*  /webhooks/*  →  127.0.0.1:31001  (api container)
   └── /*                           →  127.0.0.1:31000  (web container, Next.js `next start`)
```

- **Stateful PG (`compose.db.yaml`)**: `pgvector/pgvector:pg18` mounted on external volume `running-man_postgres-data` (`external: true`). Even `docker compose down -v` cannot wipe production data; app rebuilds (`make up`) never touch or restart `postgres`.
- **Stateless Apps (`compose.yaml`)**: runtime services only — `api`, `web` (`API_URL=http://api:31001` baked at build), and `jobs`. Schema migrations are an explicit one-off step (`make migrate` runs an ephemeral `--rm` container on `api`), never a Compose service. Test runs live separately in [compose.test.yaml](../compose.test.yaml) (`make test-api`).

## Release Workflow & Two Modes

- **Schema migration deploy**: `make build && make migrate && make up`
- **Code-only deploy**: `make up` (or `make up-build` / `make up-build-agent`)

| Mode | Commands | Middleware connection |
|---|---|---|
| 1. Full container stack | `make db-up && make migrate && make up` | `DATABASE_URL=postgresql://wind_runner@postgres:5432/wind_runner` |
| 2. App containers + external DB | `make build && make migrate && make up` | Point `DATABASE_URL` in `.env` at RDS / external PG (`host.docker.internal` enabled) |

## CI & Rollback

- [ci.yml](../.github/workflows/ci.yml) pairs static checks (`api-static`, `web-static`, `contracts`) with `compose-smoke` using [compose.ci.yaml](../compose.ci.yaml) (`!override {}` disposable volume), and pushes images to GHCR on `main`.
- Host systemd templates stay under `infra/systemd/user/` during the observation window (`make down` + re-enable systemd units to revert).
