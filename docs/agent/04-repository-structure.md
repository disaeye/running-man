# 04 · 目标代码目录结构

原则：延续 monorepo 现状（`apps/` + `contracts/` + `infra/` + `scripts/` + `docs/`），不引入 workspaces 根 `package.json`——`apps/web` 与 `apps/agent` 各自独立 `npm ci`，与现有 CI 一致。`packages/shared` 保持现状（空壳，无 `src/`），不作为共享类型载体：跨端类型一律由 `contracts/agent/v1` 生成到各 app，复制 `contracts/v1` → `domain/generated/` + `shared/config/generated/` 的既有模式。

## 4.1 目录树（新增部分以 ★ 标注）

```text
running-man/
├── apps/
│   ├── api/                                   # Python 数据服务（存量）
│   │   ├── mcp_main.py                        # ★ 进程入口：MCP Streamable HTTP（31007）
│   │   ├── pyproject.toml                     # ★ + mcp 依赖
│   │   ├── .env.example                       # ★ + AGENT_SERVICE_SECRET / AGENT_EVENTS_SECRET / AGENT_INTERNAL_URL
│   │   ├── alembic/versions/                  # ★ 3 个迁移（§5.7）
│   │   ├── src/
│   │   │   ├── domain/
│   │   │   │   ├── workout/plan_constraints.py     # ★ 从 plan_generator 抽出的共享约束
│   │   │   │   ├── workout/proposal_rules.py       # ★ 课表提案确定性校验（纯函数）
│   │   │   │   └── generated/agent_events.py       # ★ 由 contracts/agent 生成
│   │   │   ├── application/
│   │   │   │   ├── plan/proposal_validation.py     # ★ 读取事实 → 调用域规则
│   │   │   │   ├── plan/draft_commit.py            # ★ 幂等提交（§5.3）
│   │   │   │   ├── plan/draft_changes.py           # ★ 四种课表变更的事务应用
│   │   │   │   ├── events/outbox.py                # ★ 事务外箱写入
│   │   │   │   ├── events/dispatcher.py            # ★ 外箱 → Agent /internal/events
│   │   │   │   └── auth/service_tokens.py          # ★ 服务令牌校验
│   │   │   ├── infrastructure/repositories/domain_events.py   # ★
│   │   │   └── presentation/
│   │   │       ├── auth/bearer.py                  # ★ Header 版运动员依赖
│   │   │       └── mcp/                            # ★ 与 presentation/webhooks 同级的适配层
│   │   │           ├── server.py                   #   build_mcp_server()
│   │   │           ├── auth_middleware.py          #   ASGI 中间件 → contextvar
│   │   │           ├── context.py                  #   current_athlete() / current_scopes()
│   │   │           ├── errors.py                   #   AppError → MCP isError 结果（五类码）
│   │   │           └── tools/{snapshot,workouts,sleep_recovery,plan_read,plan_validate,plan_commit,session_rpe,proactive_delivery}.py
│   │   └── tests/mcp/                              # ★ 进程内服务器测试
│   ├── web/                                   # Next.js 工作台（存量）
│   │   ├── next.config.js                     # 不改：/api/* 已重写到 FastAPI，Agent 由 FastAPI 代理
│   │   ├── app/(dashboard)/coach/page.tsx     # ★ 沉浸式教练页（隐藏底栏）
│   │   ├── features/
│   │   │   ├── coach/                         # ★ 对话 UI（§7.1）
│   │   │   └── memory/                        # ★ /me?section=memory 记忆管理
│   │   ├── shared/
│   │   │   ├── lib/sse.ts                     # ★ SSE 客户端（credentials: include）
│   │   │   └── config/generated/agent-events.ts    # ★ 由 contracts/agent 生成（zod）
│   │   └── shared/ai/                         # 现为空目录：删除或留作模型相关纯函数（不含调用）
│   └── agent/                                 # ★ TS Agent 服务（单代码库、双进程）
│       ├── package.json                       #   type: module; engines node >=22.19
│       ├── tsconfig.json / eslint.config.mjs
│       ├── .env.example
│       ├── skills/                            #   声明式 Skill（§6.6），受 250 行门约束
│       │   ├── coach_base.md
│       │   ├── workout_analysis.md
│       │   ├── training_plan.md
│       │   └── index.yaml                     #   生成：启动索引（漂移门）
│       ├── knowledge/                         #   知识库源 Markdown（带 Frontmatter，§9.5）
│       │   └── acsm-essa-2025/*.md …
│       ├── migrations/                        #   node-pg-migrate 纯 SQL（与 Alembic 同纪律）
│       ├── scripts/
│       │   ├── ingest_kb.ts                   #   离线清洗、父子切块、打标、嵌入、入库
│       │   └── skills_index.ts                #   生成 skills/index.yaml
│       ├── src/
│       │   ├── entries/api-server.ts          #   进程 1（31005）
│       │   ├── entries/worker.ts              #   进程 2（无端口）
│       │   ├── gateway/                       #   L1：auth / guardrails / sse-adapter / pacing
│       │   ├── runtime/                       #   L3：agent-runner / context-assembler / model-router / tool-gateway / session-hydration / steering-bus / telemetry
│       │   ├── capabilities/                  #   L4：skill-loader / mcp-client / rag-search / hitl-drafts
│       │   ├── store/                         #   pg / queue / lock / bus / redis(可选) + 各表仓库
│       │   ├── jobs/                          #   memory-extractor / session-compactor / proactive-coach / macro-planner / event-purger
│       │   └── generated/                     #   agent-events.ts / mcp-tools.ts / guardrails.ts（生成物）
│       ├── tests/
│       │   ├── support/                       #   scripted-model / fake-mcp / fixtures
│       │   ├── invariants.test.ts             #   不变量（§8.3）
│       │   └── …                              #   按层
│       └── evals/                             #   promptfooconfig.yaml / golden/*.yaml / baseline.json
├── contracts/
│   ├── v1/                                    # 存量数据语义契约
│   └── agent/v1/                              # ★ events / mcp-tools / guardrails / pacing / knowledge
├── scripts/
│   ├── generate_agent_contract.py             # ★ YAML → Python/TS
│   ├── check_agent_contract_drift.py          # ★ 生成物与在线 MCP listTools 对账
│   ├── validate_skills.py                     # ★ Skill Frontmatter 与索引
│   ├── deploy-agent.sh                        #   原子构建 → 切换 dist → 重启（仿 deploy-web.sh）
│   └── run_gates.py                           #   ★ + agent 分组
├── infra/systemd/user/
│   ├── running-man-agent-api.service          # ★ 31005
│   ├── running-man-agent-worker.service       # ★
│   └── running-man-mcp.service                # ★ 31007
└── docs/
    ├── agent/                                 #   本文档组（§10）
    └── adr/                                   # ★ 决策记录（§10.2）
```

## 4.2 端口与进程

| 端口 | 进程 | unit | 构建产物 |
|---|---|---|---|
| 31000 / 31001 | 生产 Web / API（存量） | `running-man-web` / `running-man-api` | `.next` / — |
| 31002 / 31003 / 31004 | 门禁 Web / 开发 Web / 开发 API（存量） | `running-man-e2e` / 手动 | `.next-gate` / `.next-dev` |
| 31005 | ★ Agent api-server（生产，仅监听 127.0.0.1，不进 openresty） | `running-man-agent-api` | `dist/`（由 `dist-next-<stamp>` 原子切换） |
| 31006 | ★ Agent api-server（开发） | 手动 | `dist-dev/` |
| 31007 | ★ MCP Server（生产） | `running-man-mcp` | — |
| 31008 | ★ MCP Server（开发/测试） | 手动 | — |
| 5433 | ★ PostgreSQL 18 + pgvector（compose `infra/docker/`，仅 127.0.0.1；老 1Panel 容器 5432 退役前保留） | `running-man-postgres`（docker compose） | — |
| — | ★ Agent worker | `running-man-agent-worker` | 与 api-server 共用 `dist/` |
| 31009 | 预留（未来 App 网关或指标端口） | — | — |

- `scripts/deploy-agent.sh`：`npm run build` 输出到 `dist-next-<stamp>` → 资产检查 → `ln -sfn` 切换 `dist` → `systemctl --user restart running-man-agent-api running-man-agent-worker`。与 `deploy-web.sh` 同样的「生产只读已启动产物」纪律。
- Node 路径：unit 里写 nvm 的绝对路径（`~/.nvm/versions/node/v22.x/bin/node`），不依赖 `PATH`（`running-man-api.service` 对 venv 的处理同理）。

## 4.3 数据表归属

| 库 | 表 | 说明 |
|---|---|---|
| 数据服务库（Alembic） | `training_calendar`（`plan_source` 增加 `'agent'`）、`plan_revisions`（+`agent_draft_id` 唯一）、`plan_adjustments`（+`agent_draft_id`）、★`domain_events`（外箱） | 权威课表与提交回执在此 |
| Agent 库（node-pg-migrate） | `agent_sessions`（+`lock_owner`/`lock_expires_at`）、`agent_messages`、`user_preferences`、`user_memories`（`vector(n)`）、`plan_drafts`、`knowledge_sources` ★、`knowledge_chunks`、★`agent_runs`、★`inbound_events`、★`proactive_deliveries`、★`agent_spans`、★`agent_evals` | 物理设计 6 张 + 5 张补齐 |

- 嵌入维度 `n` 与模型名写入 `contracts/agent/v1/knowledge.yaml`；表内 `embedding_model` 列记录实际模型；换模型 = 新表 + 重嵌入，不做原地改维度。

## 4.4 所有权与依赖方向

```text
entries ─► gateway ─► runtime ─► capabilities ─► store
                          │             │
                          └────► jobs ─┘        （jobs 依赖 runtime + capabilities + store）
任何层 ─► generated / contracts 生成物
store 不依赖 runtime；capabilities 不依赖 gateway；gateway 不依赖 jobs
```

- ESLint 按目录 `no-restricted-imports` 固化（`08` §8.2），与 Python 的 `check_layer_boundaries.py` 对等。
