# Single task entry point for Running Man. Run `make help` for targets.
DOCKER := $(shell if docker info >/dev/null 2>&1; then echo docker; else echo "sudo -n docker"; fi)
COMPOSE_APP := COMPOSE_IGNORE_ORPHANS=1 $(DOCKER) compose -f compose.yaml
COMPOSE_DB := COMPOSE_IGNORE_ORPHANS=1 $(DOCKER) compose -f compose.db.yaml
COMPOSE_TEST := COMPOSE_IGNORE_ORPHANS=1 $(DOCKER) compose -f compose.test.yaml
COMPOSE_ALL := $(DOCKER) compose -f compose.db.yaml -f compose.yaml
CI_STACK := $(DOCKER) compose -p running-man-ci -f compose.db.yaml -f compose.yaml -f compose.ci.yaml
ENV_FALLBACK := $(if $(wildcard .env),,--env-file .env.example)
# Build-cache retention applied after every `make build` / `make up` (entries unused for longer are pruned)
BUILD_CACHE_MAX_AGE ?= 168h

NODE_BIN := $(shell if command -v node >/dev/null 2>&1; then dirname $$(command -v node); else ls -d $$HOME/.nvm/versions/node/v24*/bin 2>/dev/null | sort -V | tail -n 1; fi)
PATH_WITH_NODE := $(if $(NODE_BIN),$(NODE_BIN):)$(PATH)

API_VENV_BIN := $(CURDIR)/apps/api/.venv/bin
PYTHON_BIN := $(if $(wildcard $(API_VENV_BIN)/python),$(API_VENV_BIN)/python,python3)
API_RUFF := $(if $(wildcard $(API_VENV_BIN)/ruff),$(API_VENV_BIN)/ruff,ruff)
API_MYPY := $(if $(wildcard $(API_VENV_BIN)/mypy),$(API_VENV_BIN)/mypy,mypy)
OPENAPI_ENV := JWT_SECRET=$${JWT_SECRET:-check-only-jwt-secret-placeholder-32bytes} WEBHOOK_SECRET=$${WEBHOOK_SECRET:-check-only-webhook-secret}

# Static gates are independent per target, so run them concurrently by default
# (`make -j1 check` forces serial). `-O` keeps each target's output together.
NPROC := $(shell getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)
MAKEFLAGS += -j$(NPROC) -O
OPENAPI_BASE_REF ?= main

.DEFAULT_GOAL := help
.PHONY: help config build build-agent db-up db-down up up-agent up-all down down-all restart ps logs db-logs \
        migrate jobs-run agent-init up-build-agent \
        shell-api shell-db lint-api lint-web lint-agent lint file-size test-web test-api test-agent test-agent-pg test contracts check-design \
        check-openapi check audit audit-schema audit-design smoke release-manifest \
        cache-prune prune up-build

help: ## List available targets
	@grep -hE '^[a-z-]+:.*?## ' $(MAKEFILE_LIST) | awk -F':.*?## ' '{printf "  %-17s %s\n", $$1, $$2}'

config: ## Validate compose, DB, test, CI, and agent-profile compose configurations
	$(COMPOSE_APP) $(ENV_FALLBACK) config --quiet
	$(COMPOSE_APP) --profile agent $(ENV_FALLBACK) config --quiet
	$(COMPOSE_DB) $(ENV_FALLBACK) config --quiet
	$(COMPOSE_TEST) $(ENV_FALLBACK) config --quiet
	$(CI_STACK) -f compose.test.yaml $(ENV_FALLBACK) config --quiet
	@echo "compose files are valid"

build: ## Build images locally, content-addressed (unchanged inputs reuse the image, stale cache pruned)
	@bash scripts/deploy_images.sh build
	$(MAKE) --no-print-directory cache-prune

build-agent: ## Build production images including Agent API locally (content-addressed)
	WITH_AGENT=1 bash scripts/deploy_images.sh build
	$(MAKE) --no-print-directory cache-prune

agent-init: ## Idempotently populate missing Agent keys & DB settings in .env
	$(PYTHON_BIN) scripts/bootstrap_agent_env.py env

db-up: ## Ensure external Postgres volume exists and start stateful Postgres
	@vol="$${POSTGRES_VOLUME_NAME:-$$(grep -E '^POSTGRES_VOLUME_NAME=' .env 2>/dev/null | tail -n 1 | cut -d= -f2- || true)}"; \
	$(DOCKER) volume create "$${vol:-running-man_postgres-data}" >/dev/null
	$(COMPOSE_DB) up -d --wait

db-down: ## Stop stateful Postgres (volume is external and preserved)
	$(COMPOSE_DB) down

up: ## Deploy the CI-published images for RELEASE_SHA (default HEAD): pull, never compile
	@bash scripts/deploy_images.sh pull
	$(COMPOSE_APP) up -d --no-build --wait
	@bash scripts/deploy_images.sh retain
	$(MAKE) --no-print-directory cache-prune

up-agent: agent-init ## Deploy CI-published images including Agent API and start Agent profile
	$(PYTHON_BIN) scripts/bootstrap_agent_env.py db --container running-man-postgres-1
	WITH_AGENT=1 bash scripts/deploy_images.sh pull
	$(COMPOSE_APP) --profile agent up -d --no-build --wait
	WITH_AGENT=1 bash scripts/deploy_images.sh retain
	$(MAKE) --no-print-directory cache-prune

up-build: ## Build locally (content-addressed) and start the app stack; needs no registry
	@bash scripts/deploy_images.sh build
	$(COMPOSE_APP) up -d --no-build --wait
	@bash scripts/deploy_images.sh retain
	$(MAKE) --no-print-directory cache-prune

up-build-agent: agent-init ## Init prod Agent DB, build images locally, and start stack with Agent profile
	$(PYTHON_BIN) scripts/bootstrap_agent_env.py db --container running-man-postgres-1
	WITH_AGENT=1 bash scripts/deploy_images.sh build
	$(COMPOSE_APP) --profile agent up -d --no-build --wait
	WITH_AGENT=1 bash scripts/deploy_images.sh retain
	$(MAKE) --no-print-directory cache-prune

cache-prune: ## Drop build cache unused for over BUILD_CACHE_MAX_AGE (default 168h)
	@out="$$($(DOCKER) builder prune -f --filter until=$(BUILD_CACHE_MAX_AGE) 2>&1)" \
		&& printf '%s\n' "$$out" | tail -n 1 \
		|| { printf 'warning: build cache prune failed:\n%s\n' "$$out" >&2; }

prune: ## Reclaim disk host-wide: dangling images (any project) and all unused build cache
	$(DOCKER) image prune -f
	$(DOCKER) builder prune -f | tail -n 1

up-all: db-up up ## Start stateful Postgres and stateless app stack

down: ## Stop stateless app stack (keeps Postgres running)
	$(COMPOSE_APP) down

down-all: ## Stop both app stack and Postgres (volumes preserved)
	$(COMPOSE_ALL) down

restart: ## Restart stateless app services without rebuilding
	$(COMPOSE_APP) restart

ps: ## Show status of Postgres and app services
	$(COMPOSE_ALL) ps

logs: ## Follow app service logs
	$(COMPOSE_APP) logs -f --tail=100

db-logs: ## Follow Postgres service logs
	$(COMPOSE_DB) logs -f --tail=100

migrate: ## Run one-off Alembic migration to head (ephemeral --rm container)
	$(COMPOSE_APP) run --rm --no-deps api sh -c "python scripts/wait_for_db.py && alembic upgrade head"

jobs-run: ## Trigger one sync pass and DB maintenance checks inside jobs
	$(COMPOSE_APP) exec -T jobs python -m application.integrations.scheduler
	$(COMPOSE_APP) exec -T jobs python scripts/maintain_database.py partitions --months-ahead 24 --json
	$(COMPOSE_APP) exec -T jobs python scripts/maintain_database.py stale-audit --json

shell-api: ## Open a bash shell in the running API container
	$(COMPOSE_APP) exec api bash

shell-db: ## Open psql on the running application database
	$(COMPOSE_DB) exec postgres psql -U wind_runner -d wind_runner

lint-api: ## Run ruff, mypy, layer-boundary, and agent contract drift gates on the API codebase
	cd apps/api && $(API_RUFF) check . && $(API_MYPY) src tests
	cd apps/api && $(PYTHON_BIN) ../../scripts/check_layer_boundaries.py src
	$(PYTHON_BIN) scripts/check_agent_contract_drift.py

lint-web: ## Run ESLint (cached, 0 warnings), tsc (incremental), and generated client drift check
	cd apps/web && PATH="$(PATH_WITH_NODE)" npm run lint && PATH="$(PATH_WITH_NODE)" npm run typecheck && PATH="$(PATH_WITH_NODE)" npm run api:check

lint-agent: ## Run Agent ESLint (0 warnings) and TypeScript typecheck
	cd apps/agent && PATH="$(PATH_WITH_NODE)" npm run lint && PATH="$(PATH_WITH_NODE)" npm run typecheck

file-size: ## Enforce the per-file LOC limit (250 lines)
	$(PYTHON_BIN) scripts/lint_file_size.py

lint: lint-api lint-web lint-agent file-size ## Run API/Web/Agent lint/typecheck and file-size check

test-web: ## Run Vitest unit and design-token scan tests
	cd apps/web && PATH="$(PATH_WITH_NODE)" npm run test

test-agent: ## Run Agent Vitest unit and integration tests
	cd apps/agent && PATH="$(PATH_WITH_NODE)" npm run test

test-agent-pg: ## Run Agent PostgreSQL concurrency integration suite (127.0.0.1:5433 or AGENT_TEST_DATABASE_URL)
	@set -a && [ -f .env ] && . ./.env && set +a && \
	export AGENT_TEST_DATABASE_URL="$${AGENT_TEST_DATABASE_URL:-postgresql://postgres:$$POSTGRES_PASSWORD@127.0.0.1:$${POSTGRES_PORT:-5433}/running_man_agent_test}" && \
	cd apps/agent && PATH="$(PATH_WITH_NODE)" npx vitest run tests/pg-concurrency.integration.test.ts

test-api: ## Run full pytest suite inside the api-test container
	$(COMPOSE_TEST) run --rm api-test

test: test-web test-agent test-api ## Integration gate: Web Vitest + Agent Vitest + API pytest (~1-2 min)

contracts: ## Validate data and agent contracts and check generated drift
	$(PYTHON_BIN) scripts/validate_data_contract.py contracts/v1 --json
	$(PYTHON_BIN) scripts/verify_confirmed_source.py
	$(PYTHON_BIN) scripts/generate_data_contract.py contracts/v1 --json
	$(PYTHON_BIN) scripts/generate_agent_contract.py --json --check
	$(PYTHON_BIN) scripts/validate_skills.py
	$(PYTHON_BIN) scripts/check_eval_baseline.py --json
	$(PYTHON_BIN) scripts/check_generated_data_contract.py --json
	$(PYTHON_BIN) scripts/check_grading_contract.py --json
	$(PYTHON_BIN) scripts/check_metric_semantics.py
	$(PYTHON_BIN) scripts/check_algorithm_references.py
	git diff --exit-code -- apps/api/src/domain/generated apps/web/shared/config/generated apps/agent/src/generated

check-design: ## Run static design-token, contrast, CVD, and surface gates
	$(PYTHON_BIN) scripts/check_design_tokens.py
	$(PYTHON_BIN) scripts/check_web_tokens.py
	$(PYTHON_BIN) scripts/check_contrast.py --baseline scripts/contrast_baseline.json
	$(PYTHON_BIN) scripts/check_cvd.py
	$(PYTHON_BIN) scripts/check_surface_ladder.py

check-openapi: ## Verify FastAPI response models, OpenAPI export, and branch compat
	cd apps/api && $(OPENAPI_ENV) $(PYTHON_BIN) ../../scripts/check_response_models.py --app main:app --json
	cd apps/api && $(OPENAPI_ENV) $(PYTHON_BIN) ../../scripts/export_openapi.py --app main:app --check ../../contracts/v1/openapi.json
	@tmp=$$(mktemp) && trap 'rm -f "$$tmp"' EXIT && \
	  (git show origin/$(OPENAPI_BASE_REF):contracts/v1/openapi.json > "$$tmp" 2>/dev/null || cp contracts/v1/openapi.json "$$tmp") && \
	  $(PYTHON_BIN) scripts/check_openapi_compatibility.py contracts/v1/openapi.json "$$tmp" --json

check: lint contracts check-design check-openapi ## Fast static gate (<20s, parallel): lint, size, contracts, design, OpenAPI

audit-schema: ## Upgrade/downgrade/upgrade drill on a throwaway DB (needs AUDIT_ADMIN_DATABASE_URL)
	@test -n "$$AUDIT_ADMIN_DATABASE_URL" || { \
	  echo "AUDIT_ADMIN_DATABASE_URL must point at a superuser DSN on a non-production server"; exit 2; }
	$(PYTHON_BIN) scripts/verify_schema_lifecycle.py --admin-database-url "$$AUDIT_ADMIN_DATABASE_URL" \
	  --database-name running_man_lifecycle --create-fresh --exercise-reversibility --json

audit-design: ## Bundle/type/chart/color/radius/box/lighthouse measurement gates (needs `make up`)
	@for gate in check_bundle_budget check_type_budget check_chart_contract check_color_area \
	  check_concentric_radius check_box_styles check_lighthouse_mobile; do \
	  echo "== $$gate"; PATH="$(PATH_WITH_NODE)" node scripts/$$gate.mjs || exit $$?; done

audit: audit-schema audit-design ## Heavy pre-release audits: schema lifecycle drill + live measurement gates

smoke: ## Probe live compose stack (HTTP, rewrite, static assets, logs)
	bash scripts/smoke_compose.sh

release-manifest: ## Generate release-check.json manifest
	$(PYTHON_BIN) scripts/release_check.py --output release-check.json
