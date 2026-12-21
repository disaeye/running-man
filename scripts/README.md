# `scripts/` — what runs when

Three tiers. Everything listed under "Wired" is invoked by the `Makefile`; CI
calls the same `make` targets, so there is exactly one command source.

## Wired

| Tier | `make` target | Scripts |
| :--- | :--- | :--- |
| **T1 static** (`<20s`, parallel) | `lint-api` | `check_layer_boundaries.py` (SQL placement + import direction) |
| | `lint-web` | `apps/web/scripts/api-check.mjs` (generated client drift) |
| | `file-size` | `lint_file_size.py` |
| | `contracts` | `validate_data_contract.py`, `verify_confirmed_source.py`, `generate_data_contract.py`, `generate_agent_contract.py --check`, `check_generated_data_contract.py`, `check_grading_contract.py`, `check_metric_semantics.py`, `check_algorithm_references.py` |
| | `check-openapi` | `check_response_models.py`, `export_openapi.py --check`, `check_openapi_compatibility.py` |
| **T2 integration** | `test-api` / `test-web` | pytest, Vitest (incl. `hex-ban.test.ts`, `type-scale.test.ts`) |
| | `smoke` | `smoke_compose.sh` |
| **T3 audit** | `audit-schema` | `verify_schema_lifecycle.py` (throwaway DB, needs `AUDIT_ADMIN_DATABASE_URL`) |
| | `release-manifest` | `release_check.py` (run by the CI publish job) |

## On-demand operational tools (not gates, intentionally manual)

- Backups / restore: `backup.sh`, `backup_lib.sh`, `restore.sh`, `restore_archive.py`, `restore_manifest.py`, `archive_old_streams.py`
- Database checks: `verify_fresh_schema.py`, `fresh_schema_catalog.py`, `fresh_schema_columns.py`
- Data repair: `reconcile_intervals_icu.py`, `record_intervals_cassettes.py`, `prune_empty_accounts.py`
- Diagnostics: `bench_pmc.py` (PMC read, isolated `wind_runner_test` only; needs `--confirm-isolated`), `perf_stats.py` (shared P50/P95/P99 reporting), `validate_intervals_api.py`
- Metadata parity helpers: `metadata_parity.py`, `metadata_parity_normalize.py`

### `check_metadata_parity.py` — deliberately not a gate

It compares live tables with the SQLAlchemy metadata in
`infrastructure.db.models`. That metadata is partial by design (this codebase
writes SQL through psycopg and Alembic, not the ORM), so the check reports
~20 diagnostics on a freshly migrated database and would always be red. Use it
when you extend the ORM models, not as a merge gate.

## Reference material

- `openapi_*.py` — compatibility helpers imported by `check_openapi_compatibility.py`
- `data_contract_*.py`, `metadata_parity_normalize.py`, `schema_lifecycle_runner.py` — shared helpers imported by the gates
- `fixtures/` — inputs for script self-tests (`tests/test_check_layer_boundaries.py`, `test_verify_fresh_schema.py`, `test_schema_lifecycle.py`)
