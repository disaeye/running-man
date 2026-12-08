# L3｜PSM：平台相关技术架构映射（对齐 ADR 0001–0009）

> **[部分实现]** 本层映射技术选型与目标拓扑；Python Phase 0 地基已存在，Agent/MCP 与控制面尚未实现。现行 ADR、工程状态及后续事项分别见 [ADR 索引](../README.md#architecture-decisions-and-plans)、[工程规格](../agent/README.md) 和 [问题清单](../agent/12-open-questions.md)。

## 1. 服务拓扑与公网暴露边界（ADR-0004 / ADR-0007）

```text
                    [唯一公网入口：OpenResty（仅转发既有边界）]
                        │                              │
            ┌───────────▼───────────┐      ┌───────────▼───────────┐
            │ Next.js 16 (apps/web) │      │ FastAPI Data Service  │
            │ 127.0.0.1:31000       │      │ apps/api (31001)      │
            │ • 用户工作台 /agent   │      │ • Cookie JWT 解码鉴权 │
            │ • 治理台 /console/    │      │ • /api/v1/agent/*     │
            │   agent (仅管理员)    │      │ • /api/v1/agent/admin/*│
            └───────────────────────┘      │   (SSE 透传 ＋ 分发)  │
                                           └─────┬───────────▲─────┘
                                                 │           │
                     HTTPS/HTTP 转发(带 access_token +       │ 用户令牌 +
                     作用域限定 X-Agent-Service 令牌)        │ 服务令牌回调
                                                 ▼           │
            ┌──────────────────────────────────────┐         │
            │ TS Agent Service (apps/agent)        │─────────┘
            │ Fastify api-server · agent-api:31005 │
            │ (不进 OpenResty；Compose 私有网直连) │
            │ • L1: 鉴权 / 红线护栏 / SSE / 频控    │
            │ • L2: 会话租约 / 预算 / HITL 草稿状态 │
            │ • L3: @earendil-works/pi-agent-core  │
            │ • Jobs: pg-boss worker（共用 dist）  │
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
            │ (wind_runner 数据库 ＋ agent 独立库)  │
            └──────────────────────────────────────┘
```

- **端口与网络**：生产 `compose.yaml` 中对宿主机回环仅发布 `31000` (Web) 与 `31001` (FastAPI API)，`5433` (PG) 由 `compose.db.yaml` 绑宿主机回环。`agent-api` (`0.0.0.0:31005`) 与 `mcp` (`0.0.0.0:31007`) **在生产不发布宿主机端口**，仅通过 Compose 私有网服务名互访（开发 `compose.dev.yaml` 按需绑 `127.0.0.1`，见 ADR-0004/0007 补记）。

## 2. PIM 到平台技术栈的精确映射

| PIM 逻辑要素 | Phase 0–1 正式技术选型 | 演进替换边界 / 契约规范 | 依据 ADR / 文档 |
| :--- | :--- | :--- | :--- |
| **Harness 推理内核** | `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`、`@earendil-works/pi-schema` **1.8.0**（已弃用旧 `@mariozechner/*`） | 模型与思考强度统一经 `prepareRequest` 动态路由，不使用已移除的 `setModel`/`setThinkingLevel` | ADR-0006、[doc 06](../agent/06-agent-service.md) |
| **模型与嵌入策略** | 模型供应商/密钥/路由槽位与预算全部落 Agent 库（`agent_model_providers`、`agent_model_bindings`、`agent_runtime_config`），经 `/console/agent` 动态配置并由 `PG NOTIFY` + TTL 缓存热生效。严格区分 **`chat`（OpenAI / Anthropic / Gemini 协议）** 与 **`embedding`（OpenAI 兼容 / Gemini 协议，强制校验输出维度）**，密钥由 `AGENT_SECRETS_KEY` 做 AES-256-GCM 静态加密 | `model-router.ts` 消费 `prepareRequest` 动态注入；`embedding_kb` 与 `embedding_memory` 可独立指向本地模型防个人记忆外发 | ADR-0006（含 2026-12-08 补记）、[doc 06](../agent/06-agent-service.md) |
| **智能体 HTTP 入口** | FastAPI `presentation/agent/proxy.py` 暴露用户路由 `/api/v1/agent/*` 与治理路由 `/api/v1/agent/admin/*`（按 `AGENT_ADMIN_EMAILS` fail-closed 鉴权），经 `AGENT_API_URL=http://agent-api:31005` 转发至内部 `Fastify` | FastAPI 与 Agent 间内部契约独立定义于 `contracts/agent/v1/agent-http.yaml`（路径 `/v1/*` 与 `/v1/admin/*`） | ADR-0007 补记、[doc 07](../agent/07-web-and-contracts.md) |
| **Session 与业务持久化** | `apps/agent` 采用 `pg` **手写参数化 SQL** + `node-pg-migrate`（与 Python `psycopg` + Alembic 原则一致，**不引入 Drizzle 等 ORM**） | 每个表对应独立仓储文件（≤ 250 LOC），保持跨语言可审计性 | [doc 06](../agent/06-agent-service.md)、[doc 06b](../agent/06b-agent-capabilities-jobs.md) |
| **队列 / 会话锁 / 总线** | `pg-boss` 队列 ＋ `agent_sessions` 租约列原子抢占 ＋ 进程内 `EventEmitter` / PG `LISTEN/NOTIFY`（**不使用 BullMQ/Redis**） | 业务仅依赖 `Queue`、`SessionLock`、`SteeringBus` 接口；未来并发/延迟遇瓶颈再整体替换为 Redis 实现 | [ADR-0001](../adr/0001-queue-lock-and-bus.md) |
| **领域能力端口（MCP）** | Python 官方 `mcp` SDK（`FastMCP(..., stateless_http=True, json_response=True)`）独立容器监听 `0.0.0.0:31007`（仅私有网 `http://mcp:31007/mcp` 可达，不发宿主机端口） | 工具清单与暴露边界由 `contracts/agent/v1/mcp-tools.yaml` 约束；`commit_plan_draft` 标记 `exposed_to_model: false` | ADR-0004 补记、[doc 05](../agent/05-python-data-service.md) |
| **身份与最小授权** | 禁止信任裸 `X-User-Id`；交互态转发用户 `access_token` ＋ 短期（≤10 min）HS256 `X-Agent-Service` JWT（独立密钥 `AGENT_SERVICE_SECRET`） | 路由签发精确词表 `agent:chat` / `agent:draft:confirm` / `agent:profile:write` / `agent:admin:read` / `agent:admin:write`（禁止通配）；MCP 同样使用 `KNOWN_SCOPES` 中的精确值 | ADR-0005、ADR-0007 补记 |
| **知识与记忆检索** | 单群 PG 18（`compose.db.yaml` `127.0.0.1:5433`）启用 **`pgvector` + `pg_trgm`** 混合检索；**Phase 2 先采用管理页手动导入（MD/TXT/PDF）**；文本与向量分离（`knowledge_chunk_vectors` / `user_memory_vectors`）支持任意维度热切重建 | `VectorIndex` 封装混合检索与重索引；变更嵌入模型/维度时后台影子表写入后原子切指针 | ADR-0002、ADR-0006 补记、[doc 06b](../agent/06b-agent-capabilities-jobs.md)、[doc 09](../agent/09-extensibility.md) |
| **可观测与在线评测** | 统一 **OpenTelemetry SDK + OTLP** 导出（未配置 `OTEL_EXPORTER_OTLP_ENDPOINT` 时为标准 no-op）；内部 `eval-sampler` 写入 `agent_evals` | **明确否决 Langfuse Cloud**（健康数据不出域）与 3.7GB 主机私有化 Langfuse；换后端只改部署 OTLP 配置 | [ADR-0003](../adr/0003-observability-backend.md) |
| **HITL 双向状态一致** | 对话侧 `plan_drafts` 镜像 ＋ Python 侧复用 **`plan_adjustments`** 与 **`plan_revisions.agent_draft_id`** 唯一键；提交前 `BaselineRow` 悲观行锁校验 | 域事件经 `domain_events` 外箱统一投递（含 `plan_adjustment_applied/rejected`、`plan_manually_changed`、`plan_committed`） | ADR-0009、[events.yaml](../../contracts/agent/v1/events.yaml) |
| **产品与配额边界** | 单用户先行接入现有 `apps/web`，所有表结构、事件、路由与限额接口从第一天按 `user_id` 强制隔离 | 多租户注册与配额计费扩展时沿既有隔离键与配额 seam 放开 | ADR-0008、[doc 12](../agent/12-open-questions.md) |

## 3. 架构演进声明（避免过早配置复杂度）

`pg-boss`、`pg_trgm + pgvector` 与 OTel（未配端点即 no-op）是目标架构的**主干选型**，而非临时降级开关；Agent 队列与遥测待 Phase 1、知识检索待 Phase 2。Phase 0–1 不引入 `QUEUE_DRIVER=inline|bullmq` 或多驱动运行时切换开关；后续若遇吞吐拐点，直接通过 `Queue` / `SessionLock` / `SteeringBus` / `VectorIndex` / `SpanExporter` 接口替换底层实现。
