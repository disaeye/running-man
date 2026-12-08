# 11 · 分阶段落地路线

> **[部分实现]** Phase 0 地基已有代码；Phase 1–3 是待实现的目标。表中的历史测试结果是当时记录，不代表本次已重新运行或已经部署。

Phase 0 是「预改造」：优先完成契约、纯函数、迁移和文档，并按 ADR-0002 完成 PostgreSQL 编排与迁移准备，让 Phase 1 开始时两侧都有可测试的地基。每个阶段结束写 `docs/acceptance-agent-phaseN.md`，并把本组对应文档改写为现状。

## Phase 0 实施状态（自 2026-12-03 起，含后续更新）

| # | 状态 | 说明 |
|---|---|---|
| 0.1 | 采纳 9 / 9 | `docs/adr/0001`–`0009` 全部「采纳」 |
| 0.2 | 已取代（2026-12-08） | OMG MDA v2.0 已收进 `docs/agent-design/`；原勘察文档与旧版逻辑设计中的有效约束已全部并入现行文档及 `docs/adr/0001`–`0009`，旧文件已从仓库移除 |
| 0.3 | 完成 | `PRODUCT.md` 定位修订（ADR-0008 已采纳） |
| 0.4 | 完成 | `domain/workout/plan_constraints.py`，生成器测试全绿 |
| 0.5 | 完成 | `proposal_rules.py`、`proposal_window.py`、`proposal_validation.py`、`draft_errors.py` |
| 0.6 | 完成 | 迁移 `a2b3c4d5e6f7`（`plan_source` 加 `'agent'`、`agent_draft_id`）与 `b3c4d5e6f7a8`（`domain_events`，含账户删除级联）、`c9d4e6f8a0b1`（`milestones.phase_id` 级联，restore 后暴露）；响应模型未变，`openapi.json` 不动 |
| 0.7 | 完成 | `draft_changes.py`、`draft_commit.py`；`PlanRevisionRepo.insert_if_new/find_by_agent_draft`、`PlanAdjustmentRepo.apply_for_events/insert(conn)` |
| 0.8 | 完成 | `application/events/outbox.py`、`dispatcher.py`；九类事件及事务边界见 [domain-events.md](../domain-events.md)，URL 或密钥为空时分发器空闲 |
| 0.9 | 完成（缩范围） | 只落 `contracts/agent/v1/events.yaml` + `generate_agent_contract.py`（`--check` 防漂移）；`mcp-tools/guardrails/pacing/knowledge` 等 Phase 1 有消费者时再加 |
| 0.10 | 完成 | `application/auth/service_tokens.py`、`presentation/auth/bearer.py`；Cookie 路径同时拒绝 refresh 令牌 |
| 0.11 | 完成（缩范围） | `contract` 分组与 CI `contract` 作业各加一道 `generate_agent_contract.py --check`；独立 `agent` 分组/作业待 `apps/agent` 存在时 |
| 0.12 | 完成 | `CLAUDE.md`、`README.md`、`docs/architecture.md`、`docs/operations.md`、`docs/archive/product-gap-analysis.md`；`api-versioning.md` 无需改（尚无新公共边界） |
| 0.13 | 编排与迁移工具已落地 | `compose.db.yaml`（pgvector，`127.0.0.1:5433`）与 `scripts/postgres_migrate.py`；历史记录为演练 identical、套件 1219 通过，生产状态应另行核实 |
| 0.14 | 完成（2026-12-07） | Phase 0 收口三处：分发器 `trust_env=False` + 退出时关闭自有客户端；服务令牌 `_expiry` 拒绝未来 `iat` 与 `exp ≤ iat`，`KNOWN_SCOPES` 补 ADR-0007 的 `agent:chat` / `agent:draft:confirm` / `agent:profile:write`（精确词表，非通配）；`commit_plan_draft` 要求所有 Replace/Reschedule/Cancel 的 `event_id` 都在 `baseline` 内（空 baseline 不再绕过乐观锁）；历史验证：`tests/application/events/`、`tests/auth/`、`tests/integration/test_draft_baseline.py` 通过 |
| 0.15 | 完成（2026-12-07） | 出站事件补齐 CIM 第 2 类：`plan_adjustment_rejected` / `plan_adjustment_applied`（`application/plan/adjustment_decision.py::decide_adjustment`，accept/keep 路由同走它；写序是**先 `decide` 抢占待确认行、再改课表、再记事件**，同事务——课表改到零行即整体回滚，建议保持 pending）、`plan_manually_changed`（`application/calendar/manual_changes.py::CalendarMutations`，diff 只含变化字段前后值）；合同生成物已同步。历史验证：`test_plan_adjustments.py`（含零行回滚）、`test_calendar_manual_changes.py`、`make contracts` 通过 |
| 0.16 | 完成（2026-12-08） | Step 0 收口：OMG MDA v2.0 落盘 `docs/agent-design/`；补充控制面架构（`/console/agent`）、页面动态模型配置（`chat` 三协议 vs `embedding` 两协议分离）、手动导入式 RAG 与 Q10/Q12 默认预算；`service_tokens.py` 增补 `agent:admin:read` 与 `agent:admin:write` 精确作用域；历史验证：`test_service_tokens.py` 与 `make check` 通过 |

Phase 0 未引入 Redis；PostgreSQL 编排与迁移历史见 [ADR-0002](../adr/0002-vector-store-host.md) 和 [迁移手册](../postgres-migration.md)。Agent/MCP 的 Compose 私有网拓扑已于 ADR-0004/0007 补记定稿，服务编排待 Phase 1 随代码一起写入 `compose.yaml`。

## Phase 1 · 最小闭环与基础管理面（拆分为 1A / 1B / 1C）

> **[待实现·Phase 1]** Compose 私有网（Q17）与不展示原始思考过程（Q18）已定稿，Phase 1 前置阻塞已清零；各子项按依赖推进。

| # | 子阶段 | 任务 | 依赖 | 验收 |
|---|---|---|---|---|
| 1.1 | 1A | `pyproject` 加 `mcp`；`presentation/mcp/`（auth 中间件、contextvar、errors、4 只读工具 + `validate_plan_proposal`）；`mcp_main.py`（31007）；补全 `contracts/agent/v1/` | 0.5–0.16 | `tests/mcp/*`、`check_agent_contract_drift.py` 通过 |
| 1.2 | 1A | FastAPI `presentation/agent/proxy.py`（`/api/v1/agent/*` + `/api/v1/agent/admin/*`，SSE 透传、`AGENT_ADMIN_EMAILS` fail-closed、精确最小 scope 签发） | 0.10、0.16 | `tests/api/test_agent_proxy.py`、`make check` + `make test` 通过 |
| 1.3 | 1B | `apps/agent` 脚手架（`31005`）：`tsconfig strict`、ESLint 分层、`config.ts`（`AGENT_SECRETS_KEY`）、`store/pg`、迁移（`agent_sessions`、`agent_messages`、`agent_runs`、`inbound_events`、`agent_model_providers`、`agent_model_bindings`、`agent_runtime_config`） | D1、D2 | `agent-eslint/tsc/vitest` 通过；CI `agent` 作业转绿 |
| 1.4 | 1B | `gateway/auth.ts`、`guardrails.ts`（词典 + 短路）、`sse-adapter.ts`、`admin.ts`（三协议动态模型管理 + 连通性测试 + 运行/配置接口，AES-256-GCM 存密 + `PG NOTIFY` 热失效） | 1.3 | 红线黄金集 100%；管理接口鉴权/加密/校验单测通过 |
| 1.5 | 1B | `runtime/agent-runner.ts`、`context-assembler.ts`、动态 `model-router.ts`（`openai`/`anthropic`/`gemini`）、`tool-gateway.ts`、`session-hydration.ts`（租约锁）、`telemetry.ts`（OTel）、`agent_base.md`、`workout_analysis.md` | 1.1、1.4 | 剧本化 Mock 模型测试 + I1–I6 不变量 + 哨兵测试通过 |
| 1.6 | 1C | Web：`shared/lib/sse.ts`、`features/agent/*`、`/agent` 沉浸页与 `TelemetryChart`/`ReadinessArcGauge` 卡片；`/console/agent` MVP（`总览与轨迹`、`模型与策略`、`作业与事件(只读)`） | 1.2、1.5 | 控制面配好真实 Key 后端到端流式复盘通畅；SSE 无缓冲 + 设计门 + `make test` 通过 |
| 1.7 | 1C | `docs/acceptance-agent-phase1.md`、`docs/agent-events.md`、`docs/mcp-server.md` | 1.6 | 走查：模型切换 / 复盘流式 / 中断 / 红线短路 / 数据不足 / 会话忙 |

## Phase 2 · 导入式 RAG、记忆与 HITL（拆分为 2A / 2B / 2C）

> **[待实现·Phase 2]**

| # | 子阶段 | 任务 | 验收 |
|---|---|---|---|
| 2.1 | 2A | 迁移 `knowledge_sources`、`knowledge_chunks`、`knowledge_chunk_vectors`（维度解耦）；`openai` 兼容 / `gemini` 嵌入适配器；`pgvector + pg_trgm` 混合检索 + 孤立块清理；`search_sports_kb` 工具 | 先导入 3–5 篇手动资料：切块、重索引、换维度重建全通 |
| 2.2 | 2A | Web `/console/agent?tab=knowledge`（手工导入 MD/TXT/PDF、源编辑/撤回、右侧实时召回调试台）+ `sources` 卡片 | 页面导入 → 调试台验证向量/三元组得分 → 对话带出处引用 |
| 2.3 | 2B | 迁移 `user_preferences`、`user_memories`、`user_memory_vectors`；`memory-extractor`、`session-compactor`（`StandingProfile` 用户权威、`ExperienceNote` 用户优先）；Web `features/memory`（`/me?section=memory`） | 跨会话记忆生效；状态翻转与双写防覆盖测试通过；确认前不写偏好（I7） |
| 2.4 | 2C | HITL：`plan_drafts`、`hitl-drafts.ts`、`create_plan_draft`、`POST /drafts/:id/confirm`；MCP `commit_plan_draft`（`mcp:plan:commit` + `content_digest` 基线校验）；Web `HitlDraftCard` + `training_plan.md` + `record_session_rpe` | Diff 卡片 → 确认 → 落库；重复确认幂等；基线变化 STALE 拦截；今日横幅一致 |

## Phase 3 · 主动闭环、时间推进与评测飞轮

> **[待实现·Phase 3]**

| # | 任务 | 验收 |
|---|---|---|
| 3.1 | 外箱分发器指向 `/internal/events`；`gateway/pacing.ts`（频控参数连入 `/console/agent?tab=models`）；`proactive-coach` 作业；`record_proactive_delivery` | 每日 ≤ 2 条、静默时段零打扰；与现有通知规则不重复 |
| 3.2 | `horizon-evaluator` 周期作业（闭合 CIM 第 4 类时间推进信号，见 `06b` §6.7）；消费 `plan_manually_changed` / `plan_adjustment_applied/rejected` 自动作废旧草案与提案 | 全天无写入也能产生信号；拖课/接受微调后旧草案自动失效 |
| 3.3 | 跨节点 Steering（PG `LISTEN/NOTIFY`）+ `macro-planner`（12 周异步排课与预算）+ `/console/agent?tab=jobs` 死信重投/手动触发；`account-purger` 双库级联清理 | 两节点纠偏可达；预算熔断告警；账户删除零残留（两库） |
| 3.4 | Promptfoo 夜间作业 + `evals/baseline.json` + `eval-sampler` + `/console/agent?tab=evals`（趋势图 + Bad Case 入黄金集）；TTFT 与 Prompt Cache 压测写入 `docs/agent-runbook.md` | 低于阈值告警；红线拦截持续 100% |

## 风险与回滚

| 风险 | 缓解 | 回滚 |
|---|---|---|
| 主机内存（3.7 GB）不足以同时跑 API + Web + Agent + MCP + PG | D1/D3 避免新增队列与遥测后端；Phase 1 先只起 api-server，worker 复用同进程内的 pg-boss 实例 | 在 `/console/agent` 关闭 `AGENT_ENABLED` 开关或停 `agent`/`mcp` 容器，Web 回到无智能体入口 |
| 模型输出数字与工具结果不一致 | I3 测试 + Skill 输出规范 + `sourcingRequired` 检查 | 关闭对应 Skill（索引中移除） |
| HITL 基线漂移导致误改课表 | 唯一键幂等 + `FOR UPDATE` 基线（含 `content_digest`）比对 + 提交前重校验 | 迁移可逆；`plan_revisions` 保留每次提交快照，可按版本人工恢复 |
| 知识库版权或撤回 | 控制面手动导入 + 仅存摘要/认可来源 + `status=withdrawn` | 控制面一键撤回 `knowledge_sources`，检索自动过滤 |
| MCP 进程故障影响运动智能体 | 独立容器 + Compose 私有网（见 ADR-0004 补记）+ 重启策略；Agent 侧 `TRANSIENT` 降级文案「数据暂时不可用」 | — |
| 评测成本失控 | 真实模型评测只在夜间/手动；`agent_runs` 与日预算上限（控制面热调） | — |
