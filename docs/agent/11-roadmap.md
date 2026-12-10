# 11 · 分阶段落地路线

> **[Phase 0–3 代码与测试已实现]** Phase 0 地基及 Phase 1（1A/1B/1C）、Phase 2（2A 导入式 RAG、2B 长期记忆、2C R1/R2/R3 并发控制与 HITL 草案全闭环）及 Phase 3（主动触达频控、Horizon 第 4 类时间信号、跨节点 Steering/长周期排课、抽样与 Promptfoo/黄金基线评测）均已在代码库落地并通过自动化测试；生产部署与线上观测按发布流程另行核实。

Phase 0 是「预改造」：优先完成契约、纯函数、迁移和文档，并按 ADR-0002 完成 PostgreSQL 编排与迁移准备，让 Phase 1 开始时两侧都有可测试的地基。每个阶段结束写 `docs/acceptance-agent-phaseN.md`，并把本组对应文档改写为现状。

## Phase 0 实施状态（自 2026-12-03 起，含后续更新）

| # | 状态 | 说明 |
|---|---|---|
| 0.1 | 采纳 9 / 9 | `docs/adr/0001`–`0009` 全部「采纳」 |
| 0.2 | 已取代（2026-12-08） | OMG MDA v2.0 已收进 `docs/agent-design/`；原勘察文档与旧版逻辑设计中的有效约束已全部并入现行文档及 `docs/adr/0001`–`0009`，旧文件已从仓库移除 |
| 0.3 | 完成 | `PRODUCT.md` 定位修订（ADR-0008 已采纳） |
| 0.4 | 完成 | `domain/workout/plan_constraints.py`，生成器测试全绿 |
| 0.5 | 已落地 | 草案必填字段与数值校验、距离精度、同连接恢复度读取；确定性候选生成仍待 Phase 2（见 `05b`） |
| 0.6 | 已落地 | 既有草案、外箱与级联迁移；`aa8f7e6d5c4b` 新增回执和变更前行，已在测试库升级 |
| 0.7 | 部分实现 | 同运动员草案间串行、替代调整记 `cancelled`、同内容重放警告与说明；全路径并发和跨库终态待 Phase 2 |
| 0.8 | 完成 | `application/events/outbox.py`、`dispatcher.py`；九类事件及事务边界见 [domain-events.md](../domain-events.md)，URL 或密钥为空时分发器空闲 |
| 0.9 | 已落地 | `events.yaml` 及 Python 生成；SSE 使用 `T?` 明确省略语义；TS/Web 生成与条件字段验证待实现 |
| 0.10 | 已有初版（安全未完成） | `application/auth/service_tokens.py`、`presentation/auth/bearer.py`（新跨服务边界按已采纳 `ADR-0010` 实施与验收；既有 HS256 不是回退路径） |
| 0.11 | 完成（缩范围） | `contract` 分组与 CI `contract` 作业各加一道 `generate_agent_contract.py --check`；独立 `agent` 分组/作业待 `apps/agent` 存在时 |
| 0.12 | 完成 | `CLAUDE.md`、`README.md`、`docs/architecture.md`、`docs/operations.md`、`docs/archive/product-gap-analysis.md`；`api-versioning.md` 无需改（尚无新公共边界） |
| 0.13 | 编排与迁移工具已落地 | `compose.db.yaml`（pgvector，`127.0.0.1:5433`）与 `scripts/postgres_migrate.py`；历史记录为演练 identical、套件 1219 通过，生产状态应另行核实 |
| 0.14 | 阶段记录（待复修） | 2026-12-07 收口分发器 `trust_env=False`、`_expiry`、`KNOWN_SCOPES` 与 `baseline` 覆盖校验；但 后续已补草案间串行与回执；全写路径协议和身份隔离仍待验收 |
| 0.15 | 阶段记录（待补并发） | 2026-12-07 补齐 `plan_adjustment_*` 与 `plan_manually_changed` 外箱事件；各写路径仍须接入全课表共同并发控制（`05b` §2） |
| 0.16 | 完成（2026-12-08） | Step 0 文档与 `agent:admin:*` 词表收口；`service_tokens` 仍须按 `ADR-0010` 改造后再验收 |

### Phase 0 地基待修补与验收项（2026-12-09 审阅识别，未通过前不标为完成）

- **R1 确定性物化**（`05b` §1）：输入与精度回归已覆盖；Phase 2 补由 Python 生成候选、冻结结果及安全证据缺失策略。
- **R2 全写路径并发防写偏差**（`05b` §2、`ADR-0011`）：统一所有 `training_calendar` / `plan_adjustments` / `goals` 写路径的运动员级锁/版本与快照重试，上线未覆盖路径静态阻断门并通过 `test_plan_concurrency.py` 验收。
- **R3 权威回执与跨库决议**（`05b` §3、`06c` §3）：本地回执、前值及 `cancelled` 已有；Phase 2 补用户授权、跨服务哈希、权威截止/否定决议、查询与对账。
- **R4 令牌与集成密钥隔离**（已采纳 `ADR-0010`）：将集成凭据密钥从 `JWT_SECRET` 分离，实施按签发者隔离的 Ed25519与 `sub`/`iss`/`aud`/`act`/`scope`/`jti` 精确校验并验收。
- **R5 SSE 消费端验收**：词表和可选语法已落地；Phase 1 验证 `tool_status` 的状态变体，Phase 2 增补 `hitl_resolved`；不把可省略解释成可空。

Phase 0 未引入 Redis；PostgreSQL 编排与迁移历史见 [ADR-0002](../adr/0002-vector-store-host.md) 和 [迁移手册](../postgres-migration.md)。Agent/MCP 的 Compose 私有网拓扑已于 ADR-0004/0007 补记定稿，服务编排待 Phase 1 随代码一起写入 `compose.yaml`（含 `NO_PROXY` 补入 `agent-api,mcp`）。

## Phase 1 · 最小闭环与基础管理面（拆分为 1A / 1B / 1C）

> **[已实现·Phase 1]** 已通过 `make check`、`make test-agent`、`make test-web`、`apps/api` MCP/代理 pytest 及本地 Compose dev 实流验证；详细检查记录见 [`docs/acceptance-agent-phase1.md`](../acceptance-agent-phase1.md)。

| # | 子阶段 | 任务 | 状态 | 验收 |
|---|---|---|---|---|
| 1.1 | 1A | `presentation/mcp/`（4 只读工具 + 约束/分段/7日基线/版本 + Ed25519 双凭据）；`mcp_main.py`（31007） | 已完成 | `tests/mcp/*`、`check_agent_contract_drift.py` 通过 |
| 1.2 | 1A | FastAPI `presentation/agent/proxy.py`（`/api/v1/agent/*`，SSE 透传、`AGENT_ADMIN_EMAILS`、ADR-0010 隔离令牌） | 已完成 | `tests/api/test_agent_proxy*.py`、`make check` 通过 |
| 1.3 | 1B | `apps/agent` 服务（`31005`）：纯 SQL 迁移 `001`–`002`、租约/幂等、墓碑、模型路由与配置表 | 已完成 | `make lint-agent test-agent` 通过；CI `agent` 作业已接入 |
| 1.4 | 1B | `guardrails.ts`（红线短路 + `chat_fast` 复核/保守降级）、`sse-adapter.ts`、`internal-events.ts`（单事务销户+删事件+头体一致性）、`admin.ts` | 已完成 | `redline.yaml` 100% + `guardrails.test.ts` + `session-protocol.test.ts` |
| 1.5 | 1B | `agent-runner.ts`、`run-budget.ts`、`skill-tool.ts` (`load_skill`)、`tool-gateway.ts`（生成白名单）、`telemetry.ts`（5 类 Span） | 已完成 | `agent-runner.test.ts`、`telemetry.test.ts`、`validate_skills.py` |
| 1.6 | 1C | Web：`shared/lib/sse.ts`（版本/Zod 校验 + 同 `client_message_id` 重试）、`/agent` 原语卡片、`/console/agent` 状态栏 | 已完成 | `sse.test.ts`、`make test-web`、`make check-design` 通过 |
| 1.7 | 1C | `docs/acceptance-agent-phase1.md`、`docs/agent-events.md`、`docs/mcp-server.md` 及文档状态同步 | 已完成 | 文档与代码现状对齐 |

## Phase 2 · 导入式 RAG、记忆与 HITL（拆分为 2A / 2B / 2C）

> **[已实现·Phase 2]** 迁移 `004`–`006`、知识库导入/混合检索/引用校验、长期记忆双写分权、Python R1/R2/R3 并发与权威对账、`HitlDraftCard` 及对应单测/集成测试已落地；详见 [`docs/acceptance-agent-phase2.md`](../acceptance-agent-phase2.md)。

| # | 子阶段 | 任务 | 状态 | 验收 |
|---|---|---|---|---|
| 2.1 | 2A | 迁移 `knowledge_*`；`pgvector + pg_trgm` 混合检索；`search_sports_kb` 加入工具集；`sourcingRequired` 输出前引用校验与撤回/缺证据降级 | 已完成 | `knowledge-rag.test.ts`、`citation-grounding.test.ts` 通过 |
| 2.2 | 2A | Web `/console/agent?tab=knowledge`（手工导入、撤回、重索引、实时召回调试台）+ `sources` 卡片 | 已完成 | `KnowledgeTab` / `KnowledgeRecallPanel`、`make test-web` 通过 |
| 2.3 | 2B | 迁移 `user_preferences`、`user_memories`、`user_memory_vectors`；`memory-extractor`、`session-compactor`；Web `/me?section=memory` | 已完成 | `memory-and-jobs.test.ts`（含墓碑防复活/双写分权/I7）通过 |
| 2.4 | 2C | HITL（R1/R2/R3）：`plan_drafts` CAS、`hitl-drafts.ts`、`hitl-reconciler`、Python 权威回执/截止收口、可靠 `plan_*` 事件消费、`record_session_rpe`、`HitlDraftCard`、`training_plan.md` | 已完成 | `hitl-drafts.test.ts`、`HitlDraftCard.test.tsx`、`test_plan_concurrency.py`、`test_draft_resolution.py`、`test_proposal_materialization.py` 通过 |

## Phase 3 · 主动闭环、时间推进与评测飞轮

> **[已实现·Phase 3]** 迁移 `007`–`008`、`pacing.yaml`、删号—入队共享锁、CIM 第 4 类时间信号、跨节点 Steering、`macro-planner`、控制台运维/评测页签及 `evals/` 离线基线与真库并发测试均已落地；详见 [`docs/acceptance-agent-phase3.md`](../acceptance-agent-phase3.md)。

| # | 任务 | 状态 | 验收 |
|---|---|---|---|
| 3.1 | `pacing.yaml` / `pacing-policy.ts`（仅管主动推送频控，永不丢弃事实/删号事件）；`PgJobQueue` 共享锁防复活；`proactive-coach`；`GET /v1/proactive` 与侧栏提醒 | 已完成 | `phase3-proactive-horizon.test.ts` 与 `pg-concurrency.integration.test.ts` 通过 |
| 3.2 | CIM Signal #4（`horizon_signals` / `internal_horizon.py` / 单事务 `horizon-evaluator` + 每小时 `scheduler.ts` 原子单例调度） | 已完成 | `test_horizon_signals.py`、`test_internal_horizon.py`、`pg-concurrency.integration.test.ts` 通过 |
| 3.3 | 跨节点 `SteeringBus`（PG `LISTEN/NOTIFY`）+ `macro-planner`（worker `/internal/horizon/validate-proposal`）+ `AGENT_INLINE_WORKER` 拓扑开关 + `/console/agent?tab=jobs` 触发/重试/重投 | 已完成 | `phase3-steering-macro-evals.test.ts`、`pg-concurrency.integration.test.ts`、`Phase3ConsoleTabs.test.tsx` 通过 |
| 3.4 | `eval-sampler`（每小时规则型元数据筛查，非模型裁判）+ `/console/agent?tab=evals` + `evals/baseline.json` / `coaching-cases.yaml` / `promptfooconfig.yaml` + `check_eval_baseline.py` + `nightly.yml` | 已完成 | `make check`（含 `check_eval_baseline.py`）、`release_check.py` 与 `Phase3ConsoleTabs.test.tsx` 通过 |

## 风险与回滚

| 风险 | 缓解 | 回滚 |
|---|---|---|
| 主机内存（3.7 GB）不足以同时跑 API + Web + Agent + MCP + PG | D1/D3 避免新增队列与遥测后端；单机 `compose.yaml` 默认 `AGENT_INLINE_WORKER=1` 在 `agent-api` 内跑队列，按需设 `0` 并拆 `worker.ts` | 在 `/console/agent` 关闭 `AGENT_ENABLED` 开关或停 `agent`/`mcp` 容器，Web 回到无智能体入口 |
| 模型输出数字与工具结果不一致 | I3 测试 + Skill 输出规范 + `sourcingRequired` 检查 | 关闭对应 Skill（索引中移除） |
| HITL 基线漂移或并发写偏差 | 共同运动员级计划锁/版本 + 快照重试 + 唯一键幂等 + `payload_sha256` + `committing` CAS 对账 | 迁移可逆；`plan_revisions` 存可审计变更前数据与完整回执 `warnings[]`（**人工核对参考，不宣称自动一键回滚**） |
| 知识库版权或撤回 | 控制面手动导入 + 仅存摘要/认可来源 + `status=withdrawn` | 控制面一键撤回 `knowledge_sources`，检索自动过滤 |
| MCP 进程故障影响运动智能体 | 独立容器 + Compose 私有网（见 ADR-0004 补记）+ 重启策略；Agent 侧 `TRANSIENT` 降级文案「数据暂时不可用」 | — |
| 评测成本失控 | 真实模型评测只在夜间/手动；`agent_runs` 与日预算上限（控制面热调） | — |
