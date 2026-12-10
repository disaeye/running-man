# L3｜PSM：平台相关技术架构映射（对齐 ADR 0001–0011）

> **[Phase 0–3 代码与测试已实现]** `apps/agent`（Node 原生 `http` + SSE、`pg` 参数化 SQL、`scripts/migrate.ts` 迁移 `001`–`008`、`PgJobQueue`、`scheduler.ts` 与 PG `LISTEN/NOTIFY`）、`apps/api` MCP 工具服务（`mcp_main.py`，6 个模型工具 + HITL/Horizon 内部端口）与 `/api/v1/agent/*` 安全代理、Web `/agent`、`/me?section=memory` 与 `/console/agent` 全 5 页签、以及 `ADR-0010`/`0011` 与评测基线门禁均已在代码库落地并通过真实 PG 并发测试（单机 `compose.yaml` 由 `agent-api` 内设 `AGENT_INLINE_WORKER=1` 兼任队列调度，生产镜像部署与线上观测另行验证；见 [工程规格](../agent/README.md) 与 [Phase 1](../acceptance-agent-phase1.md) / [2](../acceptance-agent-phase2.md) / [3](../acceptance-agent-phase3.md) 验收基线）。

## 1. 服务拓扑与公网暴露边界（ADR-0004 / ADR-0007 / ADR-0010）

```text
                    [唯一公网入口：OpenResty（仅转发既有边界）]
                        │                              │
            ┌───────────▼───────────┐      ┌───────────▼───────────┐
            │ Next.js 16 (apps/web) │      │ FastAPI Data Service  │
            │ 127.0.0.1:31000       │      │ api (31001) + jobs    │
            │ • 用户工作台 /agent   │      │ • Cookie JWT 解码鉴权 │
            │ • 治理台 /console/    │      │ • /api/v1/agent/*     │
            │   agent (仅管理员)    │      │ • /api/v1/agent/admin/*│
            └───────────────────────┘      │ • Outbox → /internal/ │
                                           └─────┬───────────▲─────┘
                                                 │           │
                     Compose 私有网 HTTP 转发    │ 用户身份 +│ 隔离签发
                     (X-Agent-Service + 身份)    │ 服务令牌  │ 令牌校验
                                                 ▼           │
            ┌──────────────────────────────────────┐         │
            │ TS Agent Service (apps/agent)        │─────────┘
            │ Node 原生 HTTP · agent-api:31005     │
            │ (不进 OpenResty；Compose 私有网直连) │
            │ • L1: Ed25519 鉴权 / 双层护栏 / SSE  │
            │       / 可靠事实事件消费              │
            │ • L2: fencing 租约 / 幂等重放 / 恢复 │
            │ • L3: @earendil-works/pi-agent-core  │
            │ • Jobs(P2): pg-boss worker（共用dist)│
            └──────────────────┬───────────────────┘
                               │ MCP Streamable HTTP (stateless_http=True)
                               ▼
            ┌──────────────────────────────────────┐
            │ Python MCP Server (apps/api/mcp_main)│
            │ FastMCP · mcp:31007 (Compose 私有网) │
            └──────────────────┬───────────────────┘
                               │ psycopg / pg 裸参数化 SQL
                               ▼
            ┌──────────────────────────────────────┐
            │ PostgreSQL 18 + pgvector             │
            │ compose.db.yaml · 127.0.0.1:5433     │
            │ (wind_runner ＋ running_man_agent)   │
            └──────────────────────────────────────┘
```

- **端口与网络**：唯一生产栈 `compose.yaml` 对宿主机回环仅发布 `31000` (Web) 与 `31001` (FastAPI API)，`jobs` 为同镜像后台容器；`5433` (PG) 由 `compose.db.yaml` 绑宿主机回环。`agent-api` (`0.0.0.0:31005`) 与 `mcp` (`0.0.0.0:31007`) **在 `compose.yaml` 不发布宿主机端口**，仅通过 Compose 私有网服务名互访（且 `NO_PROXY` 包含 `agent-api,mcp`）。

## 2. PIM 到平台技术栈的精确映射

| PIM 逻辑要素 | 当前实装 / Phase 1 选型 | Phase 2–3 演进边界 / 契约规范 | 依据 ADR / 文档 |
| :--- | :--- | :--- | :--- |
| **Harness 推理内核** | `[已实现]` `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`、`@earendil-works/pi-schema` **1.8.0**（已弃用旧 `@mariozechner/*`） | 模型、思考强度与 `load_skill` 收窄工具集通过 `prepareNextTurnWithContext` + `prepareRequest` 动态生效 | ADR-0006、[doc 06](../agent/06-agent-service.md) |
| **模型、定价与路由** | `[已实现]` 供应商/密钥/定价/槽位与预算落 Agent 库（`agent_model_providers`、`agent_model_bindings`、`agent_runtime_config`），`/console/agent` 热配置 + `PG NOTIFY` + TTL 缓存 | 严格区分 `chat` 与 `embedding`，密钥由 `AGENT_SECRETS_KEY` AES-256-GCM 加密，日费用优先采用库表配置的每百万 Token 单价 | ADR-0006、[doc 06](../agent/06-agent-service.md) |
| **智能体 HTTP 入口** | `[已实现]` FastAPI `presentation/agent/proxy.py` 暴露 `/api/v1/agent/*` 与 `/api/v1/agent/admin/*`（按 `AGENT_ADMIN_EMAILS` fail-closed），代理至 Node 原生 `http` `agent-api:31005` | 内部路径与端点由 `contracts/agent/v1/agent-http.yaml` 同时对账 Python 代理与 TS 服务端 | ADR-0007 补记、[doc 07](../agent/07-web-and-contracts.md) |
| **Session 与持久化** | `[已实现]` `apps/agent` 使用 `pg` **手写参数化 SQL** + 自定义纯 SQL 迁移器 `scripts/migrate.ts`（不引入 ORM） | 每表对应独立仓储（≤ 250 LOC），保持跨语言可审计性；启动恢复清理孤儿运行 | [doc 06](../agent/06-agent-service.md)、[doc 06c](../agent/06c-session-and-hitl-protocol.md) |
| **租约、幂等与队列** | `[已实现 · Phase 1–3]` `agent_sessions` 带 `lock_owner` / `lock_epoch` CAS + 心跳续租 ＋ `client_message_id` 幂等；`PgJobQueue`（PG `008` 原子去重/共享锁防复活、`AGENT_INLINE_WORKER=1` 单机内联调度或独立 `worker.ts`）与 PG `LISTEN/NOTIFY` `SteeringBus` | 业务仅依赖 `Queue`、`SessionLock`、`SteeringBus` 接口，按需平滑演进至 Redis/外部队列而不改动上层逻辑 | [ADR-0001](../adr/0001-queue-lock-and-bus.md)、[doc 06c](../agent/06c-session-and-hitl-protocol.md) |
| **领域能力端口（MCP）** | `[已实现 · Phase 1–3]` Python FastMCP `mcp:31007`，6 个模型工具（含 `validate_plan_proposal`、`record_session_rpe`）+ `/internal/plan/*` HITL 提交/回执/收口 ＋ `/internal/horizon/*` Worker 时间信号/物化端口 | 变更工具仅限内部控制通道触发，`exposed_to_model: false`，并含 `TRANSIENT` 退避重试 | ADR-0004 补记、[doc 05](../agent/05-python-data-service.md)、[doc 05b](../agent/05b-plan-concurrency-and-hitl.md) |
| **身份与最小授权** | `[已实现 · ADR-0010]` 按签发者隔离的 Ed25519/EdDSA（`kid` 分域 + `sub/aud/iss/act/scope/jti`）＋ `INTEGRATION_SECRETS_KEY` 与 `JWT_SECRET` 分离并含轮转 | 精确词表覆盖 `chat`、`draft:confirm`、`profile:write`、`admin:read/write` 与 `mcp:read`/`plan:settle` | ADR-0005、ADR-0010 |
| **知识、偏好与自洽** | `[已实现 · Phase 1–2]` 医疗双层护栏 + PG 18 `pgvector + pg_trgm` 导入式 RAG（`sources` + 输出前引用核验与撤回降级）+ 长期记忆双写分权（`StandingProfile` 用户主权 / `ExperienceNote` 共建） | 全查询与提炼受墓碑防复活约束，用户记忆严禁流入公共知识向量索引 | ADR-0002、ADR-0006 补记、[doc 06b](../agent/06b-agent-capabilities-jobs.md) |
| **可观测与在线评测** | `[已实现 · Phase 1–3]` OTel + OTLP（未配即 no-op）＋ `evals/golden/{redline,coaching-cases}.yaml` + `evals/baseline.json` + `eval-sampler` 规则型元数据筛查与 `nightly.yml` `agent-evals` | **否决 Langfuse Cloud**；在线 `eval-sampler` 为规则筛查，语义评测走离线 Promptfoo 与人工审校 | [ADR-0003](../adr/0003-observability-backend.md)、[doc 08](../agent/08-standards-and-gates.md) |
| **HITL、并发与事件** | `[已实现 · Phase 0–3]` R1/R2/R3 并发锁与静态覆盖门 ＋ `plan_drafts` `committing` CAS/对账 ＋ `account_deleted` 事务清除 + `plan_*` 事实消费 ＋ `pacing.ts` 仅限主动触达频控 | 可靠状态/删除与频控物理隔离；全写路径覆盖门与双库故障注入均已纳入测试 | ADR-0009 补记、ADR-0011、[doc 05b](../agent/05b-plan-concurrency-and-hitl.md) |
| **产品与配额边界** | `[已实现]` 全库表/路由/SSE/日预算与 `$3.00/日` 费用熔断强制按 `user_id` (`athlete_id`) 隔离 | 多租户扩展时沿既有隔离键与配额 seam 放开 | ADR-0008、[doc 12](../agent/12-open-questions.md) |

## 3. 架构演进声明

Node `http`、手写参数化 SQL、`scripts/migrate.ts`、`PgJobQueue`（PG `SKIP LOCKED`）、PG `LISTEN/NOTIFY`、`pgvector + pg_trgm` 与 OTel（未配端点即 no-op）是当前主干实现，完全复用双库 PostgreSQL 基础设施；业务层面向 `Queue`、`SessionLock`、`SteeringBus` 接口编程，后续规模扩展可无痛切换。
