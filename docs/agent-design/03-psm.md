# L3｜PSM：平台相关技术架构映射（对齐 ADR 0001–0009）

> **红线约束**：本层将 PIM 的逻辑组件与端口精确映射到仓库选定的技术栈、物理服务拓扑、端口与契约规范，**严格服从** [docs/adr/0001–0009](../adr/0001-queue-lock-and-bus.md) 与 [docs/agent/01–12](../agent/README.md)。不展开到单文件实现细节。

## 1. 服务拓扑与公网暴露边界（ADR-0004 / ADR-0007）

```text
                    [唯一公网入口：OpenResty（仅转发既有边界）]
                        │                              │
            ┌───────────▼───────────┐      ┌───────────▼───────────┐
            │ Next.js 16 (apps/web) │      │ FastAPI Data Service  │
            │ 127.0.0.1:31000       │      │ apps/api (31001)      │
            └───────────────────────┘      │ • Cookie JWT 解码鉴权 │
                                           │ • /api/v1/agent/* 代理│
                                           │   (含 SSE 无缓冲透传) │
                                           │ • Outbox 域事件分发器 │
                                           └─────┬───────────▲─────┘
                                                 │           │
                     HTTPS/HTTP 转发(带 access_token +       │ 用户令牌 +
                     作用域限定 X-Agent-Service 令牌)        │ 服务令牌回调
                                                 ▼           │
            ┌──────────────────────────────────────┐         │
            │ TS Agent Service (apps/agent)        │─────────┘
            │ Fastify api-server · 127.0.0.1:31005 │
            │ (不进 OpenResty，仅回环可达)          │
            │ • L1: 鉴权 / 红线护栏 / SSE / 频控    │
            │ • L2: 会话租约 / 预算 / HITL 草稿状态 │
            │ • L3: @earendil-works/pi-agent-core  │
            │ • Jobs: pg-boss worker（共用 dist）  │
            └──────────────────┬───────────────────┘
                               │ MCP Streamable HTTP (stateless_http=True)
                               ▼
            ┌──────────────────────────────────────┐
            │ Python MCP Server (apps/api/mcp_main)│
            │ FastMCP · 127.0.0.1:31007            │
            └──────────────────┬───────────────────┘
                               │ psycopg / pg 裸参数化 SQL
                               ▼
            ┌──────────────────────────────────────┐
            │ PostgreSQL 18 + pgvector             │
            │ compose.db.yaml · 127.0.0.1:5433     │
            │ (wind_runner 数据库 ＋ agent 独立库)  │
            └──────────────────────────────────────┘
```

- **端口清单**：`31000` Web、`31001` FastAPI API、`31005` Agent 服务（**仅 `127.0.0.1`，不进 OpenResty**）、`31007` Python MCP 服务（独立进程）、`5433` PG 18 + `pgvector`（既有 5432 仅保留作迁移后回滚备份，不动）。

## 2. PIM 到平台技术栈的精确映射

| PIM 逻辑要素 | Phase 0–1 正式技术选型 | 演进替换边界 / 契约规范 | 依据 ADR / 文档 |
| :--- | :--- | :--- | :--- |
| **Harness 推理内核** | `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`、`@earendil-works/pi-schema` **1.8.0**（已弃用旧 `@mariozechner/*`） | 模型与思考强度统一经 `prepareRequest` 动态路由，不使用已移除的 `setModel`/`setThinkingLevel` | ADR-0006、[doc 02](../agent/02-codebase-reconnaissance.md)、[doc 06](../agent/06-agent-service.md) |
| **模型与嵌入策略** | 对话与深度推理走外部模型 API；`user_memories` 嵌入优先采用本地小模型减少个人事实外发 | `model-router.ts` 与 `VectorIndex` 嵌入提供者为清晰替换接口，具体厂商按 Q4/Q6 拍板 | ADR-0006、[doc 12](../agent/12-open-questions.md) |
| **智能体 HTTP 入口** | FastAPI `presentation/agent/proxy.py` 暴露公网 `/api/v1/agent/*`（含 `StreamingResponse` SSE 无缓冲透传），转发至 `Fastify` (`127.0.0.1:31005`) | FastAPI 与 Agent 间内部契约独立定义于 `contracts/agent/v1/agent-http.yaml`（路径 `/v1/*`） | ADR-0007、[doc 06](../agent/06-agent-service.md) |
| **Session 与业务持久化** | `apps/agent` 采用 `pg` **手写参数化 SQL** + `node-pg-migrate`（与 Python `psycopg` + Alembic 原则一致，**不引入 Drizzle 等 ORM**） | 每个表对应独立仓储文件（≤ 250 LOC），保持跨语言可审计性 | [doc 06](../agent/06-agent-service.md)、[doc 06b](../agent/06b-agent-capabilities-jobs.md) |
| **队列 / 会话锁 / 总线** | `pg-boss` 队列 ＋ `agent_sessions` 租约列原子抢占 ＋ 进程内 `EventEmitter` / PG `LISTEN/NOTIFY`（**不使用 BullMQ/Redis**） | 业务仅依赖 `Queue`、`SessionLock`、`SteeringBus` 接口；未来并发/延迟遇瓶颈再整体替换为 Redis 实现 | ADR-0001、[doc 03](../agent/03-decisions.md) |
| **领域能力端口（MCP）** | Python 官方 `mcp` SDK（`FastMCP(..., stateless_http=True, json_response=True)`）独立进程运行于 `127.0.0.1:31007` | 工具清单与暴露边界由 `contracts/agent/v1/mcp-tools.yaml` 约束；`commit_plan_draft` 标记 `exposed_to_model: false` | ADR-0004、[doc 05](../agent/05-python-data-service.md) |
| **身份与最小授权** | 禁止信任裸 `X-User-Id`；交互态转发用户 `access_token` ＋ 短期（≤10 min）HS256 `X-Agent-Service` JWT（独立密钥 `AGENT_SERVICE_SECRET`） | 路由签发精确词表 `agent:chat` / `agent:draft:confirm` / `agent:profile:write`（禁止通配 `agent:*`）与 `mcp:*` | ADR-0005、ADR-0007 补记 |
| **知识与记忆检索** | 单群 PG 18（`compose.db.yaml` `127.0.0.1:5433`）启用 **`pgvector` + `pg_trgm`** 混合检索融合 | `VectorIndex` 封装向量检索与重排；多语言知识块不强上外部独立向量库 | ADR-0002、[doc 06b](../agent/06b-agent-capabilities-jobs.md) |
| **可观测与在线评测** | 统一 **OpenTelemetry SDK + OTLP** 导出（未配置 `OTEL_EXPORTER_OTLP_ENDPOINT` 时为标准 no-op）；内部 `eval-sampler` 写入 `agent_evals` | **明确否决 Langfuse Cloud**（健康数据不出域）与 3.7GB 主机私有化 Langfuse；换后端只改部署 OTLP 配置 | ADR-0003、[doc 03](../agent/03-decisions.md) |
| **HITL 双向状态一致** | 对话侧 `plan_drafts` 镜像 ＋ Python 侧复用 **`plan_adjustments`** 与 **`plan_revisions.agent_draft_id`** 唯一键；提交前 `BaselineRow` 悲观行锁校验 | 域事件经 `domain_events` 外箱统一投递（含 `plan_adjustment_applied/rejected`、`plan_manually_changed`、`plan_committed`） | ADR-0009、[events.yaml](../../contracts/agent/v1/events.yaml) |
| **产品与配额边界** | 单用户先行接入现有 `apps/web`，所有表结构、事件、路由与限额接口从第一天按 `user_id` 强制隔离 | 多租户注册与配额计费扩展时沿既有隔离键与配额 seam 放开 | ADR-0008、[doc 12](../agent/12-open-questions.md) |

## 3. 架构演进声明（避免过早配置复杂度）

`pg-boss`、`pg_trgm + pgvector` 与 OTel（未配端点即 no-op）是 Phase 0–1 的**正式主干选型**，而非临时降级开关。Phase 0–1 不引入 `QUEUE_DRIVER=inline|bullmq` 或多驱动运行时切换开关；后续若遇吞吐拐点，直接通过 `Queue` / `SessionLock` / `SteeringBus` / `VectorIndex` / `SpanExporter` 接口替换底层实现。
