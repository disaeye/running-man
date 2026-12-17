# Documentation Index

Implementation status and design status are different: a design can be accepted while deployment or production telemetry is still pending. For Agent work, Phases 0–3 (Python MCP + internal plan/horizon routes, FastAPI ADR-0010 proxy, `apps/agent` service & background jobs, importable RAG, long-term memory, HITL plan drafts, proactive pacing, Horizon Evaluator, SteeringBus, evals, and Web `/agent` + `/console/agent` + `/me?section=memory`) are implemented and gated in code/tests; production rollout and live model traffic verification remain separate operational steps. See the [Phase 1](acceptance-agent-phase1.md), [Phase 2](acceptance-agent-phase2.md), and [Phase 3](acceptance-agent-phase3.md) acceptance baselines, [roadmap](agent/11-roadmap.md), and [open questions](agent/12-open-questions.md).

## Current system and operations

| Document | Scope | Status |
|---|---|---|
| [deploy.md](deploy.md) | Docker Compose deployment, migrations and rollback | Current operations |
| [cloud-deploy.md](cloud-deploy.md) | Railway Free + Neon Free + Vercel Hobby deployment (`api` + `agent` + sidecar MCP, cron ticks) | Current cloud operations |
| [operations.md](operations.md) | Backups, database maintenance, jobs and security | Current operations |
| [architecture.md](architecture.md) | System boundaries and code structure | Current architecture |
| [api.md](api.md) | API overview and OpenAPI contract | Current API |
| [api-versioning.md](api-versioning.md) | `/api/v1` and `/webhooks/v1` compatibility | Current policy |
| [clean-code.md](clean-code.md) | Engineering conventions and size budgets | Current policy |
| [domain-events.md](domain-events.md) | Data-service outbox and event dispatch | Implemented |
| [agent-events.md](agent-events.md) | Agent SSE & inbound event contract | Implemented (Phase 1–3) |
| [mcp-server.md](mcp-server.md) | Read-only MCP tools & controlled internal commit/horizon routes | Implemented (Phase 1–3) |
| [acceptance-agent-phase1.md](acceptance-agent-phase1.md) | Phase 1 Agent release gates & baseline | Implemented (Phase 1) |
| [acceptance-agent-phase2.md](acceptance-agent-phase2.md) | Phase 2 RAG, memory, R1/R2/R3 & HITL drafts | Implemented (Phase 2) |
| [acceptance-agent-phase3.md](acceptance-agent-phase3.md) | Phase 3 proactive pacing, horizon signals, steering & evals | Implemented (Phase 3) |
| [omh-mapping.md](omh-mapping.md) | OMH / canonical stream and wellness mappings | Current mapping |
| [postgres-migration.md](postgres-migration.md) | 1Panel → Compose PostgreSQL migration | Historical migration guide |

## Architecture decisions and plans

| Document | Scope | Status |
|---|---|---|
| [ADR-0001: queue, lock and bus](adr/0001-queue-lock-and-bus.md) | Agent infrastructure choice | Accepted; Agent implementation planned |
| [ADR-0002: vector store host](adr/0002-vector-store-host.md) | PostgreSQL / pgvector host | Accepted; see update for current Compose paths |
| [ADR-0003: observability](adr/0003-observability-backend.md) | OTel / OTLP backend | Accepted; Agent instrumentation planned |
| [ADR-0004: MCP process and port](adr/0004-mcp-process-and-port.md) | Independent MCP process & Compose private net | Accepted with addendum; implementation planned |
| [ADR-0005: identity passthrough](adr/0005-identity-passthrough.md) | User and service token identity | Python foundation implemented; integration planned |
| [ADR-0006: model and embedding vendors](adr/0006-model-and-embedding-vendors.md) | Dynamic model configuration and data boundary | Accepted with addendum; implementation planned |
| [ADR-0007: client routing](adr/0007-client-routing.md) | FastAPI proxy, Compose net, exact scopes | Accepted with addenda; proxy/service planned |
| [ADR-0008: product positioning](adr/0008-product-positioning-coach.md) | Single-user-first positioning | Accepted |
| [ADR-0009: HITL and plan adjustments](adr/0009-hitl-reuses-plan-adjustments.md) | Authoritative draft commit | Python foundation implemented; end-to-end flow planned |
| [ADR-0010: signing-key isolation](adr/0010-service-token-key-isolation.md) | Isolated service identities and credential keys | Accepted; Phase 1 implementation and release gate pending |
| [ADR-0011: plan concurrency and HITL](adr/0011-plan-concurrency-and-hitl-reconciliation.md) | Cross-writer consistency and authoritative terminal decisions | Accepted; Phase 2 implementation and write release gate pending |
| [agent-design/](agent-design/README.md) | MDA business, logical and technical architecture | Phase 0–3 implemented |
| [agent/](agent/README.md) | Engineering specifications, roadmap and open questions | Phase 0–3 implemented in code; live ops separate |
| [archive/](archive/) | Non-Agent refactor plans, reviews and phase notes | Historical reference; obsolete Agent docs removed |
