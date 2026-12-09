# Operations

## Environment & Secrets

All runtime modes read from root `.env` (`0600`, template in `.env.example`; local dev can override via `.env.local`). `compose.yaml` forwards secrets per service so `web` never receives `JWT_SECRET` or DB passwords.

| Variable | Purpose |
|---|---|
| `DATABASE_URL`, `TEST_DATABASE_URL`, `PGPASSWORD` | App and test PostgreSQL DSNs (supports internal `postgres` or external DB) |
| `POSTGRES_VOLUME_NAME`, `POSTGRES_PASSWORD`, `WIND_RUNNER_PASSWORD` | Stateful PG container (`compose.db.yaml`); volume defaults to external `running-man_postgres-data` |
| `LOCAL_DATABASE_URL`, `LOCAL_API_PORT`, `LOCAL_WEB_PORT` | Optional overrides for `scripts/run_local.sh` (`make local-api` / `make local-web`) |
| `JWT_SECRET`, `WEBHOOK_SECRET` | Session/credential encryption secret (`>=32B`) and webhook secret (`>=16B`) |
| `MAP_TILE_KEY` | CARTO basemap key for server-side `/tiles` proxy |
| `FORWARDED_ALLOW_IPS` | Trusted proxy CIDRs (`172.16.0.0/12,127.0.0.1`) for client IP rate limiting |
| `AGENT_INTERNAL_URL`, `AGENT_EVENTS_SECRET` | Optional outbox dispatcher target; empty keeps dispatcher idle |
| `BACKUP_AGE_*`, `RCLONE_*` | Runtime-only `0600` files for offsite encrypted backups (never in `.env`) |

Intervals.icu credentials live encrypted in `user_integrations.credentials` (keyed by `JWT_SECRET`).

## Backup & Restore Drills

The host has no native `pg_dump`, so dump through the `postgres` container:

```bash
sudo -n docker compose -f compose.db.yaml exec -T postgres pg_dump -U wind_runner wind_runner | gzip > "backups/backup_$(date -u +%Y%m%d_%H%M%S).sql.gz"
```

Plain or encrypted backups via `scripts/backup.sh` and `scripts/restore.sh`:
- `./scripts/backup.sh --encrypted-offsite` requires `0600` `BACKUP_AGE_RECIPIENTS_FILE` and `RCLONE_CONFIG`, creates a private temp dir, encrypts with `age`, deletes plaintext before upload, and verifies remote size + SHA-256. Interrupt background jobs with `SIGTERM` (not `SIGINT`) so cleanup traps run.
- `./scripts/restore.sh --encrypted-offsite <manifest_remote>` decrypts with runtime `BACKUP_AGE_IDENTITY_FILE`, restores to `$TEST_DATABASE_URL`, and is verified with `scripts/verify_restore.py` plus `scripts/verify_schema_lifecycle.py`.

## Test Database & Automated Checks

- `make test-api` launches the `api-test` container via [compose.test.yaml](../compose.test.yaml), runs `wait_for_db.py && alembic upgrade head`, and executes `pytest -q` against `TEST_DATABASE_URL`.
- `apps/api/alembic/env.py` refuses `.env` fallback under `PYTEST_CURRENT_TEST` so tests can never migrate production by mistake.
- `make check` runs all fast local checks (`ruff`, `mypy`, `eslint --max-warnings=0`, `tsc`, `api:check`, `vitest` including `hex-ban` & `type-scale`, `lint_file_size.py`, contract validators, static design gates, and OpenAPI compatibility).

## Deployment, Images & Build-Cache Retention

`make up` never compiles on the host: it pulls `ghcr.io/disaeye/running-man/{api,web}:<HEAD sha>` — the images CI built and tested natively on amd64 **and** arm64 before publishing — retags them as `running-man/*:local` and runs `compose up -d --no-build --wait`. It refuses with a hint when HEAD is not on `origin/main`, CI has not published that commit yet, or the registry needs access (the GHCR package must be public, or run `sudo docker login ghcr.io` once with a `read:packages` token). `make up RELEASE_SHA=<sha>` redeploys or rolls back to any CI-published commit in seconds.

`make up-build` is the registry-less fallback (`scripts/deploy_images.sh build`): every image is tagged from a hash of its build inputs, so unchanged inputs reuse the existing image and nothing is rebuilt or recreated; `make build` does the same without restarting.

The host runs the containerd image store: an image that loses its last tag is garbage-collected automatically, and after every successful `make up` / `make up-build` the `retain` step untags the superseded generation (old content tags and previously pulled CI tags). What would otherwise grow with every build is the **build cache** (a re-run `npm ci` layer alone is ~1.5 GB):

- `make build`, `make up` and `make up-build` prune cache entries unused for longer than `BUILD_CACHE_MAX_AGE` (default `168h`) once they succeeded. Override per run, e.g. `make up BUILD_CACHE_MAX_AGE=72h`.
- `make cache-prune` applies the same retention on its own; `make prune` is the host-wide reclaim (dangling images from *any* project plus all unused build cache) for when `scripts/disk_alert.sh` fires.
- Roll back with `make up RELEASE_SHA=<previous sha>` (pulled, seconds). A commit CI never published can be rebuilt with `make up-build` on a checkout of it; its layers are still cached within the retention window.

## Scheduled Jobs & Database Maintenance

Recurring jobs run inside the `jobs` container (`apps/api/scripts/jobs.py`), not host systemd timers:
- **Activity sync**: `python -m application.integrations.scheduler` every `SYNC_INTERVAL_SECONDS` (default `1800`s), syncing due athletes and running `scan_all_athletes` notification checks.
- **Monthly partitions**: `apps/api/scripts/maintain_database.py partitions --months-ahead 24 --json` every `MAINTENANCE_INTERVAL_SECONDS` (default `86400`s) for `health_wellness`, `activity_summary`, and `activity_streams`.
- **Stale computation audit**: `apps/api/scripts/maintain_database.py stale-audit --json` every `MAINTENANCE_INTERVAL_SECONDS`.

Run an immediate pass on demand with `make jobs-run`.

## Load, Archive, & Monitoring

```bash
sudo -n docker compose -f compose.yaml exec -T api python scripts/recompute_load.py <athlete-uuid>
python3 scripts/reconcile_intervals_icu.py --athlete-id <uuid> --days 90
python3 scripts/bench_pmc.py --confirm-isolated --database-url "$TEST_DATABASE_URL"   # local wind_runner_test only
./scripts/disk_alert.sh
python3 scripts/archive_old_streams.py --dry-run
python3 scripts/restore_archive.py --activity-id <id> --dry-run
```

## Frontend Proxy, Cookies & Safety Rules

- **Same-origin auth**: `web` (`next start`, `TZ=UTC`) rewrites `/api/*`, `/auth/*`, `/webhooks/*` to `http://api:31001` (`API_URL` baked at build time). Cookies stay `HttpOnly; SameSite=lax; Path=/`.
- **Production uses `next start` only**: `next dev` is restricted to `make dev` / `make local-web`, never behind CDN.
- **Kill local Next.js by port, never by name**: use `node apps/web/scripts/kill-port.mjs <port>`, never `pkill -f "next-server"`.

## Security Hardening

- Rotate `JWT_SECRET` and Intervals.icu credentials after any exposure.
- Keep `webhook_events.event_key` idempotency and least-privilege DB roles (`wind_runner`) intact.
- Never restore production dumps into shared developer databases without consent.
