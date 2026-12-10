# 04 · 目标代码目录结构

> **[Phase 0–3 代码已实现]** Phase 0–3 全部代码模块、数据库迁移（`001`–`007`）、MCP 扩展与内部 Worker/HITL 接口、Web 工作台/记忆/控制面全部页签及契约门禁已落地；部署与运行状态按运维手册单独核实。

延续 monorepo 的 `apps/`、`contracts/`、`scripts/` 和 `docs/`；`apps/web` 与未来的 `apps/agent` 独立安装依赖。跨端契约由 `contracts/agent/v1/` 定义并生成，已存在的事件词表以 `events.yaml` 为准。

## 4.1 目录与阶段

```text
running-man/
├── apps/
│   ├── api/                                  # 数据服务：现有
│   │   ├── mcp_main.py                       # 已实现（Phase 1）：独立 MCP 入口
│   │   ├── alembic/versions/                 # 已有 a2b3c4d5e6f7 / b3c4d5e6f7a8 / aa8f7e6d5c4b
│   │   ├── src/domain/workout/
│   │   │   ├── plan_constraints.py           # 已实现：共享约束
│   │   │   └── proposal_rules.py / proposal_types.py  # 已实现：校验
│   │   ├── src/application/
│   │   │   ├── plan/proposal_materializer.py # 已实现（Phase 2C）：R1 确定性物化
│   │   │   ├── plan/plan_lock.py             # 已实现（Phase 2C）：全写路径并发锁
│   │   │   ├── plan/draft_resolution.py      # 已实现（Phase 2C）：R3 权威提交/对账
│   │   │   ├── events/{outbox,dispatcher,horizon_service}.py # 已实现：外箱与时间信号
│   │   │   └── auth/{agent_tokens,agent_keys}.py # 已实现：ADR-0010 Ed25519 密钥隔离
│   │   └── src/presentation/
│   │       ├── mcp/{server,internal_plan,internal_horizon,tools/*.py} # 已实现：6 工具 + HITL/Worker 内部路由
│   │       └── agent/proxy.py                # 已实现：用户与管理 API 代理
│   ├── web/                                  # Next.js 工作台：已实现 Phase 1–3
│   │   ├── app/(dashboard)/agent/page.tsx    # 已实现：对话页 /agent
│   │   ├── app/(dashboard)/console/agent/page.tsx # 已实现：控制面全 5 页签
│   │   ├── features/{agent,agent-console,memory}/ # 已实现：对话/控制面/记忆管理
│   │   └── shared/lib/sse.ts                 # 已实现：版本与 Zod SSE 客户端
│   └── agent/                                # 已实现（Phase 1–3）
│       ├── Dockerfile / package.json / tsconfig.json / eslint.config.mjs
│       ├── skills/{agent_base,workout_analysis,sports_science_qa,training_plan,index.yaml} # 已实现
│       ├── migrations/001_phase1_core.sql .. 008_queue_dedupe_and_atomicity.sql
│       ├── scripts/                          # migrate.ts / skills_index.ts
│       ├── src/entries/                      # api-server.ts / worker.ts / config.ts (已实现)
│       ├── src/{gateway,runtime,capabilities,jobs,store,generated}/ # 已实现（Phase 1–3）
│       └── tests/ & evals/{baseline.json,promptfooconfig.yaml,golden/*.yaml} # 已实现
├── contracts/agent/v1/
│   └── {events,mcp-tools,guardrails,agent-http,knowledge,pacing}.yaml # 已实现（Phase 1–3）
├── scripts/
│   └── {generate_agent_contract,check_agent_contract_drift,validate_skills,check_eval_baseline}.py # 已实现
├── compose.yaml                             # 已实现（含 agent-api / mcp profile 编排）
└── docs/{agent-design,agent,adr,archive}/
```

Phase 2 知识资料以控制面手动导入为先，不预设仓库内自动种子；可选私有本地导入见 [09 §9.5](09-extensibility.md)。

## 4.2 端口、进程与部署边界

| 端口 | 用途 | 状态 |
|---|---|---|
| 31000 / 31001 | 生产 Web / API | 已实现：Compose 对宿主机回环发布 |
| 31002 | 门禁 Web 端口 | 现有约定 |
| 31005 | Agent API：Compose 私有网 `agent-api:31005`（不发布宿主机端口） | 已实现·Phase 1（[ADR-0007 补记](../adr/0007-client-routing.md)） |
| 31007 | MCP：Compose 私有网 `mcp:31007`（不发布宿主机端口） | 已实现·Phase 1（[ADR-0004 补记](../adr/0004-mcp-process-and-port.md)） |
| 5433 | PostgreSQL 18 + pgvector | 已有 Compose 编排，生产绑定宿主机回环 |
| — | Agent worker（`apps/agent/src/entries/worker.ts`） | 已实现：单机 Compose 由 `agent-api` 内联启用（`AGENT_INLINE_WORKER=1`）；独立扩缩容时设 `0` 并启动 `worker.ts` |

生产应用沿用不可变镜像与单一 Compose 栈（[ADR-0004](../adr/0004-mcp-process-and-port.md) 与 [ADR-0007](../adr/0007-client-routing.md) 2026-12-08 补记）：现有 `compose.yaml` 包含 `api`（31001）、`web`（31000）与 `jobs`（同镜像定时容器）；`agent-api` 与 `mcp` 将在各自容器内监听 `0.0.0.0:31005` / `0.0.0.0:31007`，**`compose.yaml` 不发布宿主机端口**，仅通过 Compose 私有网服务名互访（`AGENT_API_URL=http://agent-api:31005`、`AGENT_INTERNAL_URL=http://agent-api:31005/internal/events`、`MCP_URL=http://mcp:31007/mcp`，现有 `NO_PROXY` 须在 Phase 1 补入 `agent-api,mcp`），完全隔离 OpenResty 与宿主机外部网卡。

Node 最低版本需满足 SDK 要求（历史调研为 ≥22.19）；目标镜像和 CI 统一 Node 24，与当前 Web 一致。具体镜像名与发布检查在 Phase 1 实现及验收时落地。

## 4.3 数据表归属

| 归属 | 表 / 字段 | 状态 |
|---|---|---|
| 数据服务库（Alembic） | `training_calendar.plan_source='agent'`、`plan_revisions.agent_draft_id`、`plan_adjustments.agent_draft_id`、`domain_events` | Phase 0 已有；`aa8f7e6d5c4b` 补充 `agent_receipt` 与 `agent_before_rows`；并发版本及权威终态待按 ADR-0011 实施 |
| Agent 库（纯 SQL 迁移 `001`–`003`） | `agent_sessions`、`agent_messages`、`agent_runs`、`inbound_events`、`deleted_accounts`、`agent_model_providers`（含单价列）、`agent_model_bindings`、`agent_runtime_config` | 已实现·Phase 1 |
| Agent 库（纯 SQL 迁移 `004`–`006`） | `knowledge_sources`、`knowledge_chunks`、`embedding_profiles`、`knowledge_chunk_vectors_{1536,3072}`、`user_preferences`、`user_memories`、`user_memory_vectors`、`agent_background_jobs`、`plan_drafts`（含 `committing` 与 `payload_sha256`） | 已实现·Phase 2 |
| Agent 库（纯 SQL 迁移 `007`–`008`） | `proactive_deliveries`、`agent_evals`、`agent_runtime_config.pacing_json`、`agent_background_jobs.dedupe_key` 与部分唯一索引 | 已实现·Phase 3 |

模型供应商与槽位动态配置见 [ADR-0006 补记](../adr/0006-model-and-embedding-vendors.md)；文本与向量分离，模型或维度变化通过后台重索引和激活切换处理。向量索引实现、不同维度约束及零停机条件须在 Phase 2 用迁移和测试验证，不能仅凭表名视作已实现。

## 4.4 所有权与依赖方向

```text
entries → gateway → runtime → capabilities → store
jobs → runtime / capabilities / store
任意层 → generated / 契约生成物
```

目前 `store ← capabilities ← runtime ← gateway ← entries` 单向依赖由 `apps/agent/eslint.config.mjs` 的 `no-restricted-imports` 强制守护并接入 `make check`。
