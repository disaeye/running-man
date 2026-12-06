# Operations

## Required environment

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL/Supabase connection string |
| `TEST_DATABASE_URL` | Restore target used by `restore.sh` |
| `BACKUP_AGE_RECIPIENTS_FILE` | 0600 file containing public age recipients for off-host backup encryption |
| `BACKUP_AGE_IDENTITY_FILE` | 0600 runtime-only private age identity file used for restore decrypts |
| `RCLONE_CONFIG` | 0600 rclone config file for the backup remote |
| `RCLONE_REMOTE` | Remote path prefix for encrypted backup ciphertext and manifests |
| `WEBHOOK_SECRET` | Shared secret the Intervals.icu webhook must echo |
| `JWT_SECRET` | API token signing secret and stored integration credential key |
| `AGENT_INTERNAL_URL` | Optional: the agent's inbound endpoint (see `docs/domain-events.md`). Empty = the domain-event dispatcher stays idle |
| `AGENT_EVENTS_SECRET` | Optional: HMAC-SHA256 key for the `X-Signature` on delivered domain events; required together with the URL |

Intervals.icu API credentials are not environment variables. They live in
`user_integrations.credentials`, encrypted with a key derived from `JWT_SECRET`.

Load application values from `apps/api/.env`. Keep backup encryption and rclone
secrets in runtime-only files, not in the repo, not in `.env`, and not in normal
app service environments.

## Backup

```bash
export DATABASE_URL='postgresql://...'
./scripts/backup.sh
```

The script writes `backups/backup_<timestamp>.sql` using `pg_dump`. This host has no client
tools, so dump inside the container: `sudo docker compose -f infra/docker/compose.yaml exec -T postgres pg_dump -U wind_runner wind_runner | gzip > backups/backup_$(date -u +%Y%m%d_%H%M%S).sql.gz` (see `docs/postgres-migration.md`).
Keep at least one recent off-host copy before running migrations or bulk imports.

Encrypted off-host backups use `age` major version 1 and `rclone` major version
1 or 3. The current production NAS has `rclone v3.67.5-DEV`; test fixtures
exercise the same command contract. Configure a public-recipient file and rclone
remote, then run:

```bash
export DATABASE_URL='postgresql://...'
export BACKUP_AGE_RECIPIENTS_FILE='/run/secrets/running-man/backup-age-recipients.txt'
export RCLONE_CONFIG='/run/secrets/running-man/rclone.conf'
export RCLONE_REMOTE='remote:running-man/backups'
./scripts/backup.sh --encrypted-offsite
```

`BACKUP_AGE_RECIPIENTS_FILE` and `RCLONE_CONFIG` must be regular files with
mode `0600`. `backup.sh --encrypted-offsite` creates a private `mktemp`
directory, writes the plaintext dump only there, encrypts it with age, deletes
the plaintext before upload, uploads only ciphertext plus manifest, verifies the
remote ciphertext size and SHA-256 with rclone, and removes temp files on
success, failure, or an interrupt. The manifest contains only ciphertext remote path,
ciphertext SHA-256, ciphertext size, schema revision, timestamp, and format; it
must never contain database URLs, credentials, age identities, or plaintext dump
paths.

Interrupting a background run needs SIGTERM. A background job in a non-interactive
shell has SIGINT set to ignored, and that disposition is inherited across `exec`.
POSIX forbids a non-interactive shell from trapping a signal that was already
ignored on entry, so a backgrounded `backup.sh` cannot act on SIGINT: it keeps
running until the dump finishes, and the plaintext dump stays on disk for that
whole time. SIGTERM is not ignored, so `systemctl stop` and `kill` interrupt a
backgrounded run correctly and the cleanup runs.

## Test database

The pytest suite and `scripts/run_gates.py` both read their DSN from
`apps/api/testsupport.py`. With `TEST_DATABASE_URL` unset it derives the DSN from
the app's own `DATABASE_URL`, replacing the database name with `wind_runner_test`.
That keeps the credential out of version control and lets the suite run without
anyone exporting it. The derivation refuses to run when the result would name the
source database.

On the compose cluster (`infra/docker/compose.yaml`) `wind_runner_test` is owned
by `wind_runner`, and PostgreSQL 15+ gives the owner `CREATE` on `public` through
`pg_database_owner`: nothing to grant. The old 1Panel cluster needed
`GRANT CREATE ON SCHEMA public TO wind_runner;` against `wind_runner_test` only.
The test database also carries reference rows (sport, metric and source
definitions, the exercise library) that no migration creates, so it is moved, never rebuilt: `python3 scripts/postgres_migrate.py test-db` (`docs/postgres-migration.md`).

## Gate cache and parallel execution

`scripts/run_gates.py` runs gates concurrently (bounded by the core count) and
memoises each gate by the content hash of the files it depends on (`apps/api`,
`apps/web`, `scripts/`, `contracts/` plus its own tool inputs). A gate that
already passed on identical content is reported CACHED and skipped, so an
unchanged tree finishes in seconds; only passes are memoised, so a failure
always re-runs. The default selection (`web api contract`) finishes within
half a minute. Browser tiers are separate groups — a real browser suite cannot
fit that budget: `run_gates.py e2e` builds and runs the `@smoke` subset (one
load per primary route); `run_gates.py e2e-full` runs every test before
deploying. The registry generator runs first because it rewrites the
generated files the other gates read. Before a cached pytest pass is honoured
the test database is probed; a cached e2e pass requires the API service to
answer. `--no-cache` re-runs everything; deleting `.gate-cache/` forgets
stored passes (gitignored).

## Restore drill

```bash
export TEST_DATABASE_URL='postgresql://user:pw@127.0.0.1:5433/test_running_man'
./scripts/restore.sh backups/<file>.sql
python scripts/verify_restore.py "$DATABASE_URL" "$TEST_DATABASE_URL"
```

Encrypted restore drills download the manifest and ciphertext, verify the
ciphertext hash and size before decrypting, decrypt only with a runtime private
identity file, restore into the disposable `TEST_DATABASE_URL`, then run schema
lifecycle verification against the manifest revision:

```bash
export TEST_DATABASE_URL='postgresql://user:pw@127.0.0.1:5433/todo12_restore_schema'
export BACKUP_AGE_IDENTITY_FILE='/run/secrets/running-man/backup-age-identity.txt'
export RCLONE_CONFIG='/run/secrets/running-man/rclone.conf'
./scripts/restore.sh --encrypted-offsite 'remote:running-man/backups/<file>.manifest.json'
python scripts/verify_restore.py "$DATABASE_URL" "$TEST_DATABASE_URL"
```

`BACKUP_AGE_IDENTITY_FILE` and `RCLONE_CONFIG` must be `0600`. The private age
identity is supplied at restore runtime only; never store it in the repo, `.env`,
or a normal app process environment. `verify_restore.py` compares row counts for
core tables. `scripts/verify_schema_lifecycle.py` additionally checks Alembic
head, metadata parity, seed definition rows, and retained SQL functions. A
mismatch in either verifier blocks promotion of the backup.

Fresh-schema lifecycle drill:

```bash
uv run --project apps/api python scripts/verify_schema_lifecycle.py \
  --create-fresh \
  --admin-database-url 'postgresql://user:pw@127.0.0.1:5433/postgres' \
  --database-name todo12_schema_lifecycle \
  --exercise-reversibility \
  --json
```

The `--create-fresh` database name must begin with `rm_`, `todo12_`, or `test_`
and include `schema`, so the verifier cannot target the audit or production DB
by accident.

## Load maintenance

```bash
python apps/api/scripts/recompute_load.py <athlete-uuid>
python scripts/reconcile_intervals_icu.py --athlete-id <uuid> --days 90
python scripts/bench_pmc.py
```

Recompute updates `derived_metric_facts` (projected via `current_daily_facts`). Reconciliation compares local CTL/ATL/TSB
against Intervals.icu `/athlete/{id}/fitness`. PMC benchmark must keep P99 below
2000 ms for the June range.

## Database maintenance

Alembic owns retained database DDL: extensions, partitioned parents,
materialized views, the archive table, and the `create_future_partitions`
helper. The legacy SQL files under `infra/db/views/` are intentionally retired
so schema drift cannot bypass migrations.

Recurring database maintenance is owned by `systemd --user` timers, not
`pg_cron`. Production does not require the `pg_cron` extension; cleanup no-ops
when the extension or jobs are absent.

```bash
uv --project apps/api run python scripts/maintain_database.py partitions --database-url "$TEST_DATABASE_URL" --months-ahead 24 --json
uv --project apps/api run python scripts/maintain_database.py partition-hash --database-url "$TEST_DATABASE_URL" --months-ahead 24 --json
uv --project apps/api run python scripts/maintain_database.py stale-audit --database-url "$TEST_DATABASE_URL" --json
uv --project apps/api run python scripts/maintain_database.py cleanup-pg-cron --database-url "$TEST_DATABASE_URL" --json
```

The partition command creates monthly partitions for `health_wellness`,
`activity_summary`, and `activity_streams` at least 24 future months ahead.
It is idempotent: a second run reports `changes: 0` when all expected partition
children already exist. Use `--dry-run` before applying to a new database.

Checked-in user-systemd templates live in `infra/systemd/user/`:

| Unit | Schedule | Purpose |
|---|---|---|
| `running-man-sync.timer` | every 30 min | sync each athlete whose stored frequency says they are due |
| `running-man-stale-audit.timer` | daily | emit stale computation audit JSON |
| `running-man-db-partitions.timer` | monthly | create 24 future months of partitions |
| `running-man-e2e.service` | on demand | serve the frontend on 31002 for the Playwright gate |

Install by copying to `~/.config/systemd/user/`, then `systemctl --user
daemon-reload` and `systemctl --user enable --now` each timer plus
`running-man-e2e.service`.

Two constraints apply to every unit, both learned from units that silently did
nothing:

- **Use an absolute interpreter path**, as the templates do
  (`%h/workspace/code/running-man/apps/api/.venv/bin/python`). A bare `uv` or
  `python` is not on systemd's user `PATH`, so the unit exits 127 and the only
  symptom is an absent result — the stale audit reported nothing for months and
  the partition set stayed ahead of today only because it had been created by
  hand. `python` in particular is absent on this host; only `python3` exists.
- **WorkingDirectory must match the real path**, `%h/workspace/...`. The
  templates previously said `%h/Workspace/...`, which does not exist here, so
  copying them verbatim would have replaced one failure with another.

`running-man-e2e.service` is not a timer: it serves the built frontend on port
31002 so the Playwright gate has something to drive. The gate restarts it when
`next build` has rewritten `.next` underneath a running server.
Do not start uvicorn, Next.js, or any project port manually while installing
maintenance timers.

## Monitoring checks

| Check | Command | Expected |
|---|---|---|
| API health | `curl http://localhost:31001/health` | `{"status":"ok"}` |
| DB connectivity | `psql "$DATABASE_URL" -c 'select 1'` | one row |
| PMC data | `python scripts/bench_pmc.py` | P99 `< 2000ms` |
| Restore validity | `python scripts/verify_restore.py ...` plus schema lifecycle verifier | all `OK` and `ok: true` |
| Disk pressure | `./scripts/disk_alert.sh` | below threshold |

Investigate empty `current_daily_facts` (or missing `derived_metric_facts`)
before frontend chart issues; the web app reads API output derived from that
projection. The legacy `daily_load` table was removed — do not recreate it.
## Data health and quality smoke checks

The settings data page is only as trustworthy as its two source endpoints. After
an import or Intervals.icu sync, verify both responses for the authenticated user:

```bash
curl -i http://localhost:31001/api/v1/data/health -b "access_token=<token>"
curl -i http://localhost:31001/api/v1/data/quality -b "access_token=<token>"
```

Both responses must be `200`, include `X-API-Version: 1`, and expose numeric
coverage fields rather than `null`. A quality warning or error is an actionable
data condition, not a frontend rendering failure. Check `activity_summary`,
`activity_streams`, `health_wellness`, and `current_daily_facts` before debugging
the web page. The web component provides an explicit retry for a failed quality
request; a fresh sync invalidates both health and quality caches.

## Archive and recovery

```bash
python scripts/archive_old_streams.py --dry-run
python scripts/archive_old_streams.py --commit
python scripts/restore_archive.py --activity-id <id> --dry-run
python scripts/restore_archive.py --activity-id <id>
```

Run dry-run first. Archive copies rows, verifies counts, then deletes hot rows.
Restore moves selected activities back from `activity_summary_archive`.

## Frontend deployment

### Production vs development server

**Production must use `next start`, never `next dev`.**

| Mode | Command | WebSocket HMR | CDN compatible |
|---|---|---|---|
| Development | `npm run dev` (`next dev`) | Required for hot reload | **NO** — CDN returns 404 for `wss://`, blocking React hydration |
| Production | `npm run start` (`next start`) | Not used | **YES** — pure HTTP, no WebSocket dependency |

**The bug**: `next dev` behind a CDN (EdgeOne, Cloudflare, etc.) causes React hydration to silently fail. The page renders server-side HTML (form is visible), but client-side JavaScript never attaches. The login form's `onSubmit` handler is never bound, so clicking "Sign in" triggers the browser's default GET form submission instead of the JavaScript POST to `/api/v1/auth/login`. The credentials leak into the URL query string (`/login?email=...&password=...`), no auth cookie is set, and the middleware redirects back to `/login` — infinite loop.

### How to deploy (systemd, both services on this host)

The production frontend lives on this host as `running-man-web.service` (port 31000), alongside `running-man-api.service` (port 31001). Both are user units, enabled at `default.target`:

```bash
systemctl --user status  running-man-web.service running-man-api.service
scripts/deploy-web.sh                                # build, swap, restart, verify assets
scripts/deploy-web.sh --check                        # verify without rebuilding
journalctl --user -u running-man-web.service -f
```

`deploy-web.sh` builds into `.next-build` and swaps it into `.next` only after the build succeeds, then probes every `/_next/` asset referenced by the served HTML. Building in place while the service runs is the failure this avoids: the process keeps the manifest it read at boot, the build deletes those chunk files, and the result is a page that returns 200 with correct HTML and no CSS. Running `npm run build` directly in `apps/web` reproduces that state; the gates build into `.next-gate` instead.

The browser only ever sees the CDN domain. `/api/*`, `/auth/*` and `/webhooks/*` are rewritten server-side to `API_URL` in `apps/web/.env`, so the HttpOnly auth cookie stays same-origin and no CORS configuration is required (the API registers no CORS middleware).

> Historical note: the frontend used to be deployed to Vercel (`running-man-ten.vercel.app`) while only the API ran here. That split is retired — running both sides under one origin removes the cross-site cookie problem entirely.

### Build output directories

| Producer | `NEXT_DIST_DIR` | Served by |
|---|---|---|
| `scripts/deploy-web.sh` | `.next-build` → swapped to `.next` | `running-man-web.service` |
| `scripts/run_gates.py web` | `.next-gate` | `running-man-e2e.service` |
| manual `npm run build` | `.next` | **nothing should be running** |

`next.config.js` reads `NEXT_DIST_DIR`, so a producer can never overwrite the directory another process is serving from. The e2e unit sets it in its own `Environment=`.

### Never kill Next.js by process name

When you need to restart a local `next start` (e2e, manual QA, rebuild), **kill by port, never by name**:

```bash
cd apps/web
npm run qa:kill-port -- 31002     # SIGTERM, escalates to SIGKILL after 5s
node scripts/kill-port.mjs 31002 --signal SIGKILL --timeout 2000
```

**Do not use `pkill -f "next-server"` or `pkill -f "next start"`.** `pkill -f` matches the full command line of *every* process on the host, and every Next.js server reports the identical `next-server (v16.3.1)` cmdline — regardless of project or port. Those patterns take down unrelated servers, including the local **pi-web** UI on port 30141, which then exits with `Next.js exited unexpectedly (signal SIGKILL)`.

A port is the only unique handle for a listening server, which is why `kill-port.mjs` resolves the PID via `fuser -n tcp <port>` instead of a name pattern. For the systemd-managed `running-man-web.service`, prefer `systemctl --user restart` — it scopes the signal to the unit's own cgroup.

### Production environment variables

| Variable | Scope | Purpose | Example |
|---|---|---|---|
| `API_URL` | Server only | Backend base URL used by `next.config.js` rewrites. Reached via server-side rewrite, so the browser stays same-origin and the backend address is **not** leaked to the client bundle. | `http://127.0.0.1:31001` |
| `NEXT_PUBLIC_API_URL` | Server only (legacy) | Fallback for the retired systemd deployment's `.env`. Prefer `API_URL`. | `http://localhost:31001` |

`API_URL` is set in `apps/web/vercel.json` and must be reachable from Vercel's build/edge network, **not** from the end-user's browser.

### Auth cookie notes

- Backend sets `access_token` and `refresh_token` as `HttpOnly; SameSite=lax; Path=/` cookies
- `secure=False` in current config — acceptable when TLS is terminated at the edge (Vercel, EdgeOne) and forwarded to origin over HTTP
- Under the Vercel same-origin rewrite topology, the browser only sees the Vercel domain, so `SameSite=lax` cookies flow normally; the backend need not enable CORS
- Next.js `middleware.ts` checks `access_token` cookie; missing → redirect to `/login`
- `middleware.ts` matcher excludes `/api/*`, `/auth/*`, `/webhooks/*`, `/_next/*` — API/auth endpoints bypass the middleware

## Strength training

### Exercise library

The `exercise_library` table is seeded with 20+ exercises via Alembic migration.
It is read-only through the API — no POST/PUT/DELETE on exercise_library.

### Physiology estimation

`POST /api/v1/athletes/me/auto-calculate` runs three algorithms and persists results to the `athletes` table (`hr_max`, `lthr`, `threshold_pace`, `physiology_updated_at`):

| Metric | Method | Data requirement |
|---|---|---|
| HRmax | Tangent method (KDE density estimate) | ≥30 activities with HR; fallback to rolling max with ≥5 |
| LTHR | Best-effort window (98% of best 20-min HR vs best 60-min HR) | ≥5 hard efforts with HR streams |
| Threshold pace | Critical speed model (linear regression on distance-time) | ≥4 running activities with distance >1000m |

All algorithms are pure Python (no numpy/scipy). Returns `data_sufficient: false` when data is insufficient.

`GET /api/v1/athletes/me/physiology` returns the cached physiology snapshot. Results are considered stale after 7 days. When stale or absent, the endpoint returns `data_sufficient: false` / `confidence: "stale"` and the frontend shows empty states rather than stale numbers.

## Security hardening

- Rotate `JWT_SECRET` and Intervals.icu credentials after exposure.
- Use least-privilege database users for app runtime and backup jobs.
- Keep Supabase connection strings out of shell history and logs.
- Enforce HTTPS at the edge; do not send bearer tokens over HTTP in production.
- Keep webhook ingestion idempotent via `webhook_events.event_key`.
- Review row-level access before exposing multi-athlete endpoints.
- Never restore production dumps into shared developer databases without consent.
