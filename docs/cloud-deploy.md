# Cloud Deployment (Railway + Neon + Vercel)

Free-tier topology that keeps the existing Railway `hoops` service untouched.

```
Browser
  └── https://running-man-web.vercel.app  (Vercel Hobby, Next.js)
        └── /api/* /auth/* /webhooks/*  ──external rewrite──▶
              https://api-production-2b24b78e.up.railway.app  (Railway Free: api)
                    ├── FastAPI (31001) + MCP sidecar (31007, private only)
                    ├── agent.railway.internal:31005  (Railway Free: agent)
                    ├── Neon project running-man-data   (Postgres 18 + pgvector)
                    └── Neon project running-man-agent  (Postgres 18 + pgvector)
```

## Why this shape

- Railway Free: **1 project, 3 services, 1 vCPU / 0.5 GB RAM per service, 1 volume**.
  `hoops` already uses service slot 1 and the only 500 MB volume, so Running Man gets
  exactly two services (`api`, `agent`). The MCP server runs as a sidecar process in
  the `api` container (`scripts/start_cloud.py`) instead of a fourth service. Agent
  work is not a container: `agent-api` keeps job handlers, and queued jobs are drained
  lazily on requests and by `/internal/tick`.
- Railway Free services sleep after 5–10 min without outbound traffic. Both the API
  recompute worker and domain-event dispatcher therefore run **event-driven** in cloud
  mode (`*_POLL_INTERVAL_SECONDS=0`), DB pools use `min_size=0` + `max_idle=60`, and
  `AGENT_INLINE_WORKER=0` disables the agent's 5 s poll loop, and
  `AGENT_NOTIFY_LISTENERS=0` drops the long-lived PG LISTEN connections (the single
  cloud agent process invalidates its caches in-process). Any write request wakes the
  workers after the response; idle services stop sending DB traffic and sleep.
- Neon Free: 100 projects, 1 GB storage and 100 CU-hours per project, scale-to-zero
  after 5 min. Two projects isolate data and agent quotas/backups. Because the app
  does not poll while idle, the computes actually sleep. Use the **direct**
  (non-`-pooler`) host: agent LISTEN/NOTIFY and advisory locks need session mode.
- Vercel Hobby: free personal hosting for `apps/web`. `API_URL` is baked into
  `next.config.js` rewrites at build time, so it lives in the Vercel project env
  (Production) and is pulled by `vercel build`. External rewrites are CDN-proxied;
  `next.config.js` disables rewrite caching for API paths.
- GitHub Actions: `deploy-cloud.yml` runs after CI succeeds on `main`: it initializes/updates the schemas in the **empty** Neon databases (no local account/activity dump or import), deploys `api` and `agent`, waits for the API, then deploys Vercel. The initial account is created through `/register`; deployment does not seed a password or copy a local account. `cloud-cron.yml` POSTs `/internal/tick?mode=sync` every 30 min
  and `mode=daily` at 03:07 UTC. The API spawns `scripts/cloud_jobs.py`, which
  dispatches domain events, drains recomputes, runs due Intervals.icu syncs,
  creates partitions/audits once a day, and wakes the agent `/internal/tick` for
  its periodic jobs (interval-gated). `CLOUD_TICK_SECRET` protects the endpoint.

## Free-tier limits to watch

- **Episode media**: no volume left on Free. `exercise-media` is ephemeral in the API
  container and re-synced on demand; activity streams live in Neon, where total
  storage is 1 GB per project (use `scripts/archive_old_streams.py` if needed).
- **Sleep / cold start**: first request after a sleep can take several seconds and
  Railway may return one 502; the cron workflow retries. Vercel external proxies to
  a sleeping Railway API may surface a slow first response.
- **Scheduled sync**: cron is best-effort; 30 min is a floor, not a guarantee.
- **Vercel Hobby** is for personal, non-commercial use; external rewrite bodies are
  proxied by Vercel (upload size limits apply as on any Vercel proxy). Large GPX/FIT
  uploads that fail through the web proxy can be posted directly to the API domain.

## Required GitHub repository secrets

| Secret | Where to get it |
| --- | --- |
| `RAILWAY_TOKEN` | Railway → project `diligent-charisma` → Settings → Tokens → create a **project token** for `production` |
| `PROD_DATABASE_URL` | Direct Neon `running-man-data` DSN. The workflow initializes/updates the empty schema only; it does not import local records or accounts. |
| `AGENT_DATABASE_URL` | Direct Neon `running-man-agent` DSN. The workflow initializes/updates the empty Agent schema only; it does not import local records. |
| `VERCEL_TOKEN` | Vercel → Account Settings → Tokens → create token |
| `CLOUD_TICK_SECRET` | value generated into `.env.cloud` (also set on Railway `api` service) |

`VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, the Railway project ID and `API_BASE_URL`
are non-secret and already in the workflow files.

## Verify after first deploy

```bash
curl -fsS https://api-production-2b24b78e.up.railway.app/health
curl -fsSI https://running-man-web.vercel.app/login
curl -fsS -X POST -H "X-Cloud-Tick-Secret: $CLOUD_TICK_SECRET" \
  "https://api-production-2b24b78e.up.railway.app/internal/tick?mode=sync"
```

Then open the Vercel URL and create the initial account using `/register`. No data or user account is imported from local PostgreSQL. After registration, configure the Intervals.icu connection/API key in the app. The Intervals webhook URL is
`https://api-production-2b24b78e.up.railway.app/webhooks/v1/intervals`
(confirm the exact path in the integrations screen/webhook settings).
