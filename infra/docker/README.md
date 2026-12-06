# infra/docker

PostgreSQL 18 + pgvector for every Running Man database, managed by Docker
Compose instead of 1Panel. Bound to `127.0.0.1:5433`; the old container on
`5432` stays untouched until it is retired (`docs/postgres-migration.md`).

```bash
cp .env.example .env            # once; fill POSTGRES_PASSWORD and WIND_RUNNER_PASSWORD, chmod 600
sudo docker compose -f infra/docker/compose.yaml --env-file infra/docker/.env up -d
sudo docker compose -f infra/docker/compose.yaml exec postgres pg_isready -U postgres
```

- `compose.yaml` — image, loopback port, named volume at `/var/lib/postgresql`
  (PG 18 keeps the cluster under `18/docker`), healthcheck.
- `init/01-app-role.sh` — runs on the first start only: creates the `wind_runner`
  role and the `wind_runner` / `wind_runner_test` databases.
- `.env` — gitignored. `WIND_RUNNER_PASSWORD` must equal the password in
  `apps/api/.env` so the application switches without a credential change.

No PostgreSQL client tools exist on the host; dump and restore go through the
containers (`scripts/postgres_migrate.py`).
