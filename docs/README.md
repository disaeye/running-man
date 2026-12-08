# Documentation Index

Implementation status and design status are different: a design can be accepted while its services are not yet built. For Agent work, the Python Phase 0 groundwork exists in the repository; MCP, the Agent service, and its Web/control-plane interfaces remain planned (with core architectural decisions Q1–Q10, Q12–Q13, and Q17–Q18 resolved). See the [roadmap](agent/11-roadmap.md) for phase details and the [open questions](agent/12-open-questions.md) for Phase 2–3 follow-ups.

## Current system and operations

| Document | Scope | Status |
|---|---|---|
| [deploy.md](deploy.md) | Docker Compose deployment, migrations and rollback | Current operations |
| [operations.md](operations.md) | Backups, database maintenance, jobs and security | Current operations |
| [architecture.md](architecture.md) | System boundaries and code structure | Current architecture |
| [api.md](api.md) | API overview and OpenAPI contract | Current API |
| [api-versioning.md](api-versioning.md) | `/api/v1` and `/webhooks/v1` compatibility | Current policy |
| [clean-code.md](clean-code.md) | Engineering conventions and size budgets | Current policy |
| [domain-events.md](domain-events.md) | Data-service outbox and event dispatch | Implemented; Agent consumption planned |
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
| [agent-design/](agent-design/README.md) | MDA business, logical and technical architecture | Partially implemented |
| [agent/](agent/README.md) | Engineering specifications, roadmap and open questions | Partially implemented; Phase 1–3 planned |
| [archive/](archive/) | Non-Agent refactor plans, reviews and phase notes | Historical reference; obsolete Agent docs removed |
