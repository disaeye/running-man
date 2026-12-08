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
| | `check-design` | `check_design_tokens.py`, `check_web_tokens.py`, `check_contrast.py`, `check_cvd.py`, `check_surface_ladder.py` |
| | `check-openapi` | `check_response_models.py`, `export_openapi.py --check`, `check_openapi_compatibility.py` |
| **T2 integration** | `test-api` / `test-web` | pytest (incl. `*_selftest.py` via `tests/test_design_gate_selftests.py`), Vitest |
| | `smoke` | `smoke_compose.sh` |
| **T3 audit** | `audit-schema` | `verify_schema_lifecycle.py` (throwaway DB, needs `AUDIT_ADMIN_DATABASE_URL`) |
| | `audit-design` | `check_bundle_budget.mjs`, `check_type_budget.mjs`, `check_chart_contract.mjs`, `check_color_area.mjs`, `check_concentric_radius.mjs`, `check_box_styles.mjs`, `check_lighthouse_mobile.mjs` (need a running stack: `MEASURE_BASE`, default `http://127.0.0.1:31000`) |
| | `release-manifest` | `release_check.py` (run by the CI publish job) |

## On-demand operational tools (not gates, intentionally manual)

- Backups / restore: `backup.sh`, `backup_lib.sh`, `restore.sh`, `restore_archive.py`, `restore_manifest.py`, `verify_restore.py`, `archive_old_streams.py`
- Database moves: `postgres_migrate.py`, `verify_fresh_schema.py` (+`.sh`), `fresh_schema_catalog.py`, `fresh_schema_columns.py`
- Data repair: `backfill_polyline.py`, `reconcile_intervals_icu.py`, `record_intervals_cassettes.py`, `prune_empty_accounts.py`
- Diagnostics: `bench_pmc.py` (PMC read, isolated `wind_runner_test` only; needs `--confirm-isolated`), `perf_baseline.py` (HTTP GETs against an explicitly supplied isolated loopback app; production and DB ports are refused), `perf_stats.py` (shared P50/P95/P99 reporting; P95 needs 100 samples, P99 needs 500), `monitor_peak_rss.py`, `validate_intervals_api.py`, `verify_recompute_idempotent.py`
- Performance A/B: `node scripts/bench_stream_lookup.mjs` (same 200 lookups on 50,000 points; includes index construction); `bench_recompute.py --confirm-isolated` (existing loopback `wind_runner_test` via `TEST_DATABASE_URL`, starts at five history activities; process RSS, not a cgroup measurement). See [results](../docs/performance-results.md).
- Local dev helpers: `run_local.sh`, `disk_alert.sh`
- Contrast / token analysis (some imported by the gates above): `contrast_borders.py`, `contrast_lib.py`, `contrast_text.py`, `contrast_cva.py`, `contrast_variants.py`, `web_tokens_rules.py`, `web_stylesheet.py`, `brand_role_rules.py`, `metadata_parity*.py`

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
