# 04 · 目标代码目录结构

> **[部分实现]** Python 的 Phase 0 地基和事件契约已存在；MCP、Agent 服务、页面、Agent 库及其门禁均属目标设计。阶段以 [11-roadmap.md](11-roadmap.md) 为准，不以路径出现在下图中推断已实现。

延续 monorepo 的 `apps/`、`contracts/`、`scripts/` 和 `docs/`；`apps/web` 与未来的 `apps/agent` 独立安装依赖。跨端契约由 `contracts/agent/v1/` 定义并生成，已存在的事件词表以 `events.yaml` 为准。

## 4.1 目录与阶段

```text
running-man/
├── apps/
│   ├── api/                                  # 数据服务：现有
│   │   ├── mcp_main.py                       # Phase 1：独立 MCP 入口
│   │   ├── alembic/versions/                 # 已有 a2b3c4d5e6f7 / b3c4d5e6f7a8
│   │   ├── src/domain/workout/
│   │   │   ├── plan_constraints.py           # 已实现：共享约束
│   │   │   └── proposal_rules.py / proposal_types.py  # 已实现：校验
│   │   ├── src/application/
│   │   │   ├── plan/draft_commit.py           # 已实现：基线及规则校验、幂等提交
│   │   │   ├── plan/draft_changes.py          # 已实现：四类课表变更
│   │   │   ├── events/{outbox,dispatcher}.py # 已实现：写入与分发
│   │   │   └── auth/service_tokens.py        # 已实现：令牌校验
│   │   └── src/presentation/
│   │       ├── mcp/                          # Phase 1：工具与鉴权适配
│   │       └── agent/proxy.py                # Phase 1：用户与管理 API 代理
│   ├── web/                                  # Next.js 工作台：现有
│   │   ├── app/(dashboard)/agent/page.tsx    # Phase 1：对话页 /agent
│   │   ├── app/(dashboard)/console/agent/page.tsx # Phase 1–3：控制面
│   │   ├── features/agent/ / agent-console/  # Phase 1–3
│   │   ├── features/memory/                  # Phase 2
│   │   └── shared/lib/sse.ts                 # Phase 1
│   └── agent/                                # Phase 1–3：尚不存在
│       ├── Dockerfile / package.json / tsconfig.json / eslint.config.mjs
│       ├── skills/{agent_base,workout_analysis,training_plan}.md
│       ├── migrations/                       # node-pg-migrate
│       ├── scripts/                          # 知识导入与 Skill 索引
│       ├── src/entries/                      # api-server / worker
│       ├── src/{gateway,runtime,capabilities,store,jobs,generated}/
│       └── tests/ / evals/
├── contracts/agent/v1/
│   ├── events.yaml                           # 已实现：Python 事件词表
│   └── mcp-tools / guardrails / pacing / knowledge / agent-http # 分期规划
├── scripts/
│   ├── generate_agent_contract.py            # 已实现：事件生成与 --check
│   └── check_agent_contract_drift.py / validate_skills.py # 规划
├── compose.yaml / compose.db.yaml            # 现有栈；Agent/MCP 服务待设计
└── docs/{agent-design,agent,adr,archive}/
```

Phase 2 知识资料以控制面手动导入为先，不预设仓库内自动种子；可选私有本地导入见 [09 §9.5](09-extensibility.md)。

## 4.2 端口、进程与部署边界

| 端口 | 用途 | 状态 |
|---|---|---|
| 31000 / 31001 | 生产 Web / API | 已实现：Compose 对宿主机回环发布 |
| 31002 / 31003 / 31004 | 门禁 Web / 本地开发 Web / API | 现有约定 |
| 31005 / 31006 | Agent API：生产（容器私有网 `agent-api:31005`，不发布宿主机端口）/ 开发（`127.0.0.1` 按需映射） | 待实现·Phase 1（[ADR-0007 补记](../adr/0007-client-routing.md)） |
| 31007 / 31008 | MCP：生产（容器私有网 `mcp:31007`，不发布宿主机端口）/ 开发或测试（`127.0.0.1` 按需映射） | 待实现·Phase 1（[ADR-0004 补记](../adr/0004-mcp-process-and-port.md)） |
| 5433 | PostgreSQL 18 + pgvector | 已有 Compose 编排，生产绑定宿主机回环 |
| — | Agent worker | 待实现；阶段与运行方式见路线图 |

生产应用沿用不可变镜像与 Compose（[ADR-0004](../adr/0004-mcp-process-and-port.md) 与 [ADR-0007](../adr/0007-client-routing.md) 2026-12-08 补记）：`agent-api` 与 `mcp` 在各自容器内监听 `0.0.0.0:31005` / `0.0.0.0:31007`，**生产 `compose.yaml` 不发布宿主机端口**，仅通过 Compose 私有网服务名互访（`AGENT_API_URL=http://agent-api:31005`、`AGENT_INTERNAL_URL=http://agent-api:31005/internal/events`、`MCP_URL=http://mcp:31007/mcp`，`NO_PROXY` 含 `agent-api,mcp`），完全隔离 OpenResty 与宿主机外部网卡；开发 `compose.dev.yaml` 可按需绑 `127.0.0.1`，宿主机本地直跑仍用 `127.0.0.1`。

Node 最低版本需满足 SDK 要求（历史调研为 ≥22.19）；目标镜像和 CI 统一 Node 24，与当前 Web 一致。具体镜像名与发布检查在 Phase 1 实现及验收时落地。

## 4.3 数据表归属

| 归属 | 表 / 字段 | 状态 |
|---|---|---|
| 数据服务库（Alembic） | `training_calendar.plan_source='agent'`、`plan_revisions.agent_draft_id`、`plan_adjustments.agent_draft_id`、`domain_events` | Phase 0 迁移已在代码中；部署状态以实际迁移记录为准 |
| Agent 库（node-pg-migrate） | `agent_sessions`、`agent_messages`、`agent_runs`、`inbound_events`、`agent_model_providers`、`agent_model_bindings`、`agent_runtime_config` | 待实现·Phase 1 |
| Agent 库 | `knowledge_sources`、`knowledge_chunks`、`knowledge_chunk_vectors`、`user_preferences`、`user_memories`、`user_memory_vectors`、`plan_drafts` | 待实现·Phase 2 |
| Agent 库 | `proactive_deliveries`、`agent_evals` 及运行保障所需表 | 待实现·Phase 3；实际表结构随迁移定稿 |

模型供应商与槽位动态配置见 [ADR-0006 补记](../adr/0006-model-and-embedding-vendors.md)；文本与向量分离，模型或维度变化通过后台重索引和激活切换处理。向量索引实现、不同维度约束及零停机条件须在 Phase 2 用迁移和测试验证，不能仅凭表名视作已实现。

## 4.4 所有权与依赖方向

```text
entries → gateway → runtime → capabilities → store
jobs → runtime / capabilities / store
任意层 → generated / 契约生成物
```

目标是 `store` 不依赖上层；`capabilities` 不依赖 `gateway`；`gateway` 不依赖 `jobs`。Phase 1 的 ESLint 分层门禁见 [08 §8.2](08-standards-and-gates.md)，当前 `apps/agent` 尚不存在。
