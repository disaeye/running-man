# 11 · 分阶段落地路线

Phase 0 是「预改造」：不引入任何新基础设施，只做契约、纯函数、迁移、文档，让 Phase 1 开始时两侧都有可测试的地基。每个阶段结束写 `docs/acceptance-agent-phaseN.md`，并把本组对应文档改写为现状。

## Phase 0 实施状态（2026-12-03）

| # | 状态 | 说明 |
|---|---|---|
| 0.1 | 采纳 9 / 9 | `docs/adr/0001`–`0009` 全部「采纳」 |
| 0.2 | 待所有者决定 | 是否把物理设计收进 `docs/agent/architecture/`；若收，`02` §2.3 的 17 处修正是否全部接受 |
| 0.3 | 完成 | `PRODUCT.md` 定位修订（ADR-0008 已采纳） |
| 0.4 | 完成 | `domain/workout/plan_constraints.py`，生成器测试全绿 |
| 0.5 | 完成 | `proposal_rules.py`、`proposal_window.py`、`proposal_validation.py`、`draft_errors.py` |
| 0.6 | 完成 | 迁移 `a2b3c4d5e6f7`（`plan_source` 加 `'agent'`、`agent_draft_id`）与 `b3c4d5e6f7a8`（`domain_events`，含账户删除级联）、`c9d4e6f8a0b1`（`milestones.phase_id` 级联，restore 后暴露）；响应模型未变，`openapi.json` 不动 |
| 0.7 | 完成 | `draft_changes.py`、`draft_commit.py`；`PlanRevisionRepo.insert_if_new/find_by_agent_draft`、`PlanAdjustmentRepo.apply_for_events/insert(conn)` |
| 0.8 | 完成 | `application/events/outbox.py`、`dispatcher.py`、六个挂点；`AGENT_INTERNAL_URL` 为空时分发器空闲 |
| 0.9 | 完成（缩范围） | 只落 `contracts/agent/v1/events.yaml` + `generate_agent_contract.py`（`--check` 防漂移）；`mcp-tools/guardrails/pacing/knowledge` 等 Phase 1 有消费者时再加 |
| 0.10 | 完成 | `application/auth/service_tokens.py`、`presentation/auth/bearer.py`；Cookie 路径同时拒绝 refresh 令牌 |
| 0.11 | 完成（缩范围） | `contract` 分组与 CI `contract` 作业各加一道 `generate_agent_contract.py --check`；独立 `agent` 分组/作业待 `apps/agent` 存在时 |
| 0.13 | 完成（待切换） | `compose.db.yaml`（pgvector，`127.0.0.1:5433`）+ `scripts/postgres_migrate.py`；演练 identical、套件 1219 通过；切换需所有者确认 |
| 0.12 | 完成 | `CLAUDE.md`、`README.md`、`docs/architecture.md`、`docs/operations.md`、`docs/product-gap-analysis.md`；`api-versioning.md` 无需改（尚无新公共边界） |
| 0.14 | 完成（2026-12-07） | Phase 0 收口三处：分发器 `trust_env=False` + 退出时关闭自有客户端；服务令牌 `_expiry` 拒绝未来 `iat` 与 `exp ≤ iat`，`KNOWN_SCOPES` 补 ADR-0007 的 `agent:chat` / `agent:draft:confirm` / `agent:profile:write`（精确词表，非通配）；`commit_plan_draft` 要求所有 Replace/Reschedule/Cancel 的 `event_id` 都在 `baseline` 内（空 baseline 不再绕过乐观锁） | `tests/application/events/`、`tests/auth/`、`tests/integration/test_draft_baseline.py` 通过 |
| 0.15 | 完成（2026-12-07） | 出站事件补齐 CIM 第 2 类：`plan_adjustment_rejected` / `plan_adjustment_applied`（`application/plan/adjustment_decision.py::decide_adjustment`，accept/keep 路由同走它；写序是**先 `decide` 抢占待确认行、再改课表、再记事件**，同事务——课表改到零行即整体回滚，建议保持 pending）、`plan_manually_changed`（`application/calendar/manual_changes.py::CalendarMutations`，diff 只含变化字段前后值）；合同生成物已同步 | `test_plan_adjustments.py`（含零行回滚）、`test_calendar_manual_changes.py` 通过；`make contracts` 通过 |

## Phase 0 · 预改造（无新基础设施，约 1–2 周）

| # | 任务 | 仓库位置 | 完成判定 |
|---|---|---|---|
| 0.1 | 决策门 D1–D8 拍板并落 ADR | `docs/adr/` | 8 条 ADR 状态为「采纳」 |
| 0.2 | 物理设计拆分入库 | `docs/agent/architecture/*.md` | `lint_file_size.py` 通过；修正项（`02` §2.3）已回写 |
| 0.3 | `PRODUCT.md` 定位修订 | `PRODUCT.md` | 「不做聊天对话」已替换 |
| 0.4 | 抽出 `plan_constraints.py` | `apps/api/src/domain/workout/` | 生成器测试全绿；常量被钉住 |
| 0.5 | `proposal_rules.py` + `proposal_validation.py`（TDD） | `domain/`、`application/plan/` | `tests/domain/test_proposal_rules.py`、`tests/integration/test_proposal_validation.py` 通过 |
| 0.6 | 迁移：`plan_source` 加 `'agent'`、`agent_draft_id` 列、`domain_events` 外箱（含账户删除级联） | `apps/api/alembic/versions/` | `verify_fresh_schema.sh`、`test_account_deletion.py` 通过；`openapi.json` 同步 |
| 0.7 | `draft_commit.py` + `draft_changes.py`（TDD，先以内部函数形式存在，暂不暴露） | `application/plan/` | `test_draft_commit.py`：幂等 / STALE / 回滚 / 保留语义 |
| 0.8 | 外箱写入与分发器（分发目标暂为日志） | `application/events/` | `test_domain_events.py` 通过；`main.py` lifespan 启动分发器 |
| 0.9 | `contracts/agent/v1` 五个 YAML + `generate_agent_contract.py` + `check_agent_contract_drift.py` + `validate_skills.py` 骨架 | `contracts/agent/v1`、`scripts/` | contract 分组包含三门；生成物提交 |
| 0.10 | 服务令牌校验 + Header 鉴权依赖 | `application/auth/`、`presentation/auth/` | `test_service_tokens.py` 通过 |
| 0.11 | 已改道：`run_gates.py` / `verify_ci_workflow.py` 已删，门禁由 `Makefile` 三档承载（`make check` 静态、`make test` 集成、`make audit` 重型）；`ci.yml` 直接调 `make` 目标 | `Makefile`、`.github/` | `make check` 通过 |
| 0.12 | 文档：`CLAUDE.md`、`README.md`、`docs/architecture.md`、`docs/api-versioning.md`、`docs/operations.md`（环境变量部分） | — | 评审门「文档描述当前代码」通过 |

Phase 0 不做：安装 Redis。新 PG 容器由 compose 启动（所有者决定，ADR-0002）；老容器不动。

## Phase 1 · 最小闭环（物理设计 Phase 1）

| # | 任务 | 依赖 | 验收 |
|---|---|---|---|
| 1.1 | `pyproject` 加 `mcp`；`presentation/mcp/`（server、auth 中间件、contextvar、errors、4 个只读工具 + `validate_plan_proposal`）；`mcp_main.py`；`running-man-mcp.service`（31007） | 0.5、0.6、0.10，D4 | `tests/mcp/*` 通过；`check_agent_contract_drift.py` 对账通过 |
| 1.2 | `apps/agent` 脚手架：`tsconfig`、ESLint 分层规则、`config.ts`、`store/pg`、迁移（`agent_sessions`、`agent_messages`、`agent_runs`、`inbound_events`） | D1、D2 | `agent-eslint/tsc/vitest` 通过；CI 作业转绿 |
| 1.3 | `gateway/auth.ts`（服务令牌）、`guardrails.ts`（词典 + 短路）、`sse-adapter.ts`、`POST /v1/chat`；Python `presentation/agent/proxy.py`（SSE 透传）与 `contracts/agent/v1/agent-http.yaml` | 1.2 | 红线黄金集 100%；SSE 经 FastAPI 代理与 openresty 不缓冲（e2e 冒烟） |
| 1.4 | `runtime/agent-runner.ts`、`context-assembler.ts`、`model-router.ts`、`tool-gateway.ts`、`session-hydration.ts`（租约锁）、`steering-bus.ts`（进程内） | 1.2、1.3 | 水合 / 锁过期 / 并发 409 / 装配顺序快照测试通过 |
| 1.5 | `capabilities/mcp-client.ts`、`skill-loader.ts`、`skills/coach_base.md`、`skills/workout_analysis.md` | 1.1、1.4 | 剧本化测试：复盘路径并行调用 3 个 MCP 工具 + 知识检索 |
| 1.6 | 遥测 OTel SDK + OTLP 导出器（`telemetry.yaml` 登记 Span）；`llm_generation`/`mcp_tool_call` Span | 1.4 | Span 属性不含正文（哨兵测试） |
| 1.7 | Web：`shared/lib/sse.ts`、`features/coach/*`、`/coach` 路由、`nav-config.ts`（`next.config.js` 不改） | 1.3 | `/coach` 冒烟通过；设计门（对比度、token、hex-ban）通过 |
| 1.8 | `docs/acceptance-agent-phase1.md`、`docs/agent-events.md`、`docs/mcp-server.md` | — | 走查：空闲 / 流式中 / 工具执行中 / 中断 / 红线短路 / 数据不足 / 会话忙 |

## Phase 2 · 核心壁垒（物理设计 Phase 2）

| # | 任务 | 验收 |
|---|---|---|
| 2.1 | 向量检索落地（D2：换镜像启用 pgvector，或 PG 数组暴力余弦）；`knowledge/` 首批源（`SOURCE_DETAILS` 7 源 + `theory.py` 条目）；`ingest_kb.ts`；`rag-search.ts`（向量 + 三元组 + 快模型重排）；`search_sports_kb` 工具 | 「源 → 块」清单入仓；Promptfoo `context recall/precision` 高于基线 |
| 2.2 | 记忆：`user_preferences`、`user_memories` 表；`memory-extractor`、`session-compactor` 作业（pg-boss）；召回注入 | 跨会话记忆生效；状态翻转测试；确认前不写入偏好（I7） |
| 2.3 | HITL：`plan_drafts`、`hitl-drafts.ts`、`create_plan_draft`、`POST /drafts/:id/confirm`；Python 暴露 `commit_plan_draft`（仅服务令牌 `mcp:plan:commit`）；`daily_adjust` 与 `plan_adjustments` 打通 | Diff 卡片 → 确认 → 落库；重复确认幂等；STALE 过期；今日横幅与卡片一致 |
| 2.4 | Web：`HitlDraftCard`、`features/memory`（`/me?section=memory`）、`GET/PATCH/DELETE /memories` | 记忆可查看、编辑、删除，带来源 |
| 2.5 | `skills/training_plan.md`；`record_session_rpe` 工具 | 模糊排课 golden 集通过；RPE 采集走 MCP |

## Phase 3 · 体验打磨与质量闭环（物理设计 Phase 3）

| # | 任务 | 验收 |
|---|---|---|
| 3.1 | 外箱分发器指向 `/internal/events`；`gateway/pacing.ts`；`proactive-coach` 作业；`record_proactive_delivery` | 每日 ≤ 2 条、静默时段零打扰；与现有通知规则不重复 |
| 3.2 | 跨节点 Steering：`LISTEN/NOTIFY` 实现；`POST /chat/steer` | 两节点下纠偏可达 |
| 3.3 | `macro-planner` 作业（12 周异步排课） + `agent_runs` 预算 | 预算耗尽 → `blocked` 并通知 |
| 3.4 | Promptfoo 夜间作业 + `evals/baseline.json` + `eval-sampler` | 低于阈值开 issue；红线 100% 持续 |
| 3.5 | TTFT 与 Prompt Cache 命中率压测；`telemetry.yaml` | 指标写入 `docs/agent-runbook.md` |
| 3.6 | `account-purger` 作业；备份覆盖 Agent 库 | 账户删除零残留（两库） |
| 3.7 | `horizon-evaluator` 周期作业（闭合 CIM 第 4 类时间推进信号，见 `06b` §6.7）；入站 `plan_manually_changed` / `plan_adjustment_rejected` 分发：拖课后作废该课的待确认草案与提案 | 全天无写入也能产生信号；拖课后下一轮旧草案被作废 |

## 风险与回滚

| 风险 | 缓解 | 回滚 |
|---|---|---|
| 主机内存（3.7 GB）不足以同时跑 API + Web + Agent + MCP + 第二个 PG | D1/D3 选择零新组件路径；unit 设 `MemoryMax`；Phase 1 先只起 api-server，worker 复用同进程内的 pg-boss 实例 | 停 `running-man-agent-*` 与 `running-man-mcp` unit，Web 回到无教练入口（feature flag `AGENT_ENABLED`） |
| 模型输出数字与工具结果不一致 | I3 测试 + Skill 输出规范 + `sourcingRequired` 检查 | 关闭对应 Skill（索引中移除） |
| HITL 基线漂移导致误改课表 | 唯一键幂等 + `FOR UPDATE` 基线比对 + 提交前重校验 | 迁移可逆；`plan_revisions` 保留每次提交快照，可按版本人工恢复 |
| 知识库版权或撤回 | 只存摘要与短引文 + `status=withdrawn` | 下线对应 `knowledge_sources` 行，检索自动过滤 |
| MCP 进程故障影响教练 | 独立 unit、`Restart=on-failure`；Agent 侧 `TRANSIENT` 降级文案「数据暂时不可用」 | — |
| 评测成本失控 | 真实模型评测只在夜间/手动；`agent_runs` 预算上限 | — |
