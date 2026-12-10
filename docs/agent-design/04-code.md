# L4｜Code：工程落地基线、信号映射与阶段验收

> **[Phase 0–3 代码与测试已实现]** Phase 0（数据地基、`domain_events` 外箱）及 Phase 1–3（`apps/api` MCP 工具与内部 HITL/Horizon 路由、FastAPI 代理、`apps/agent` 对话服务与后台调度、迁移 `001`–`007`、`ADR-0010`/`0011`、`/agent` 与 `/me?section=memory` 及 `/console/agent` 全 5 页签、评测基线与门禁）均已在代码库落地并通过自动化验证；线上运行与真实模型效果观测另见运维部署及夜间评测。

> **定位说明**：本层以实际代码仓库为基准，记录 Phase 0–3 已落地模块、CIM/PIM/PSM 约束到代码的精确映射与门禁标准。

## 1. Phase 0–3 已落地代码基线

| 领域 | 当前代码实装状态 | 关键约束 / 覆盖范围 | 入口文件 |
| :--- | :--- | :--- | :--- |
| **PostgreSQL 18 + pgvector** | `[已实现]` `compose.db.yaml` + 双库 + `001`–`008` SQL 迁移与 `scripts/migrate.ts` | 知识库分段维度向量表、记忆向量、`plan_drafts`、`proactive_deliveries`、`agent_evals`、`agent_background_jobs.dedupe_key` 唯一索引 | [compose.db.yaml](../../compose.db.yaml)、[migrate.ts](../../apps/agent/scripts/migrate.ts) |
| **HITL 提交与全路径并发** | `[已实现]` R1 确定性物化 + R2 全写路径锁与覆盖门 + R3 跨库 `committing` CAS 与权威回执/收口 | `test_plan_write_lock_coverage.py`、`test_plan_concurrency.py`、`test_draft_resolution.py`、`hitl-drafts.ts` | [draft_resolution.py](../../apps/api/src/application/plan/draft_resolution.py)、[05b](../agent/05b-plan-concurrency-and-hitl.md) |
| **Outbox 与安全事件消费** | `[已实现]` `domain_events` 外箱 + `trust_env=False` + `account_deleted` 单事务清库/墓碑 + `plan_*` 事实消费 | 事实消费与主动 `pacing.ts` 严格隔离，`deleted_accounts` 防复活 | [dispatcher.py](../../apps/api/src/application/events/dispatcher.py)、[internal-events.ts](../../apps/agent/src/gateway/internal-events.ts) |
| **服务身份与密钥隔离** | `[已实现 · ADR-0010]` Ed25519/EdDSA 分域签名/验签（`kid`/`iss`/`aud`/`act`/`scope`/`jti`）＋ 密钥分离与密文轮转 | 涵盖 `api-server` / `api-admin` / `agent-worker`（含 `/internal/horizon/*`） | [agent_tokens.py](../../apps/api/src/application/auth/agent_tokens.py)、[auth.ts](../../apps/agent/src/gateway/auth.ts)、[crypto.py](../../apps/api/src/infrastructure/integrations/crypto.py) |
| **MCP 与 TS Agent 运行时** | `[已实现]` FastMCP 6 工具 + HITL/Horizon 内部端口；Agent HTTP/SSE、护栏、RAG 引用先验、记忆、Steering、每小时 Horizon 与规则型抽样筛查 | `load_skill` 运行时收窄、超时/重试、库表定价、孤儿恢复与 `AGENT_INLINE_WORKER` 调度 | [mcp_main.py](../../apps/api/mcp_main.py)、[agent-runner.ts](../../apps/agent/src/runtime/agent-runner.ts)、[scheduler.ts](../../apps/agent/src/jobs/scheduler.ts) |
| **Web 工作台与控制面** | `[已实现]` `/agent`（SSE、HITL 草案卡、主动提醒）、`/me?section=memory`、`/console/agent`（总览/模型与频控/知识库/作业运维/评测闭环） | 设计语义 token 与图表原语 100% 受 `check-design` 门禁守护 | [AgentWorkspace.tsx](../../apps/web/features/agent/AgentWorkspace.tsx)、[ConsoleWorkspace.tsx](../../apps/web/features/agent-console/ConsoleWorkspace.tsx) |
| **契约、评测与自动化门禁** | `[已实现]` 6 份 `contracts/agent/v1/*.yaml`、双向生成/漂移检查、`validate_skills.py`、`check_eval_baseline.py`、`make check`/`test` 与 CI/Nightly | `evals/baseline.json` + `golden/*.yaml` + `nightly.yml` `agent-evals` | [Makefile](../../Makefile)、[check_eval_baseline.py](../../scripts/check_eval_baseline.py)、[ci.yml](../../.github/workflows/ci.yml) |

## 2. CIM 第 4 类信号（时间推进）到 Code 的明确映射

**[已实现 · Phase 3]** 为闭合 CIM 第 4 类「时间推进」信号：

- **执行载体**：Python [horizon_signals.py](../../apps/api/src/domain/workout/horizon_signals.py) / [horizon_service.py](../../apps/api/src/application/events/horizon_service.py) / [internal_horizon.py](../../apps/api/src/presentation/mcp/internal_horizon.py) ＋ Agent [horizon-evaluator.ts](../../apps/agent/src/capabilities/horizon-evaluator.ts) 与 [scheduler.ts](../../apps/agent/src/jobs/scheduler.ts) 周期调度。
- **核心职责**：
  1. 扫描「计划日已截止但未关联训练记录」「距目标赛事到达倒计时窗口」及设备数据新鲜度。
  2. 基于近 72h 新鲜度先区分「设备尚未同步（`sync_stale`）」与「真实漏练（`missed_session`）」。
  3. 每小时（`60m`）在单事务内持运动员共享锁将确定性信号写入 `inbound_events` 并以 `dedupe_key` 幂等入队 `proactive-coach`，由 `pacing-policy.ts` 控制触达。

## 3. 代码目录拓扑与依赖流向

```text
apps/api/
  mcp_main.py                             # [已实现] FastMCP 独立入口 (mcp:31007 私有网)
  src/presentation/mcp/                   # [已实现] server.py / internal_plan.py / internal_horizon.py / tools/*.py
  src/presentation/agent/                 # [已实现] proxy.py / proxy_routes.py (/api/v1/agent/*)
apps/agent/                               # [已实现 P1–P3]
  src/entries/                            # [已实现] api-server.ts / worker.ts / config.ts
  src/gateway/                            # [已实现] auth.ts / guardrails*.ts / chat*.ts / admin*.ts / internal-events.ts / pacing.ts / steer-route.ts
  src/runtime/                            # [已实现] agent-runner.ts / steering-bus.ts / context-assembler.ts / model-*.ts / run-budget.ts / telemetry.ts
  src/capabilities/                       # [已实现] mcp-client.ts / rag-search.ts / memory-extractor.ts / hitl-*.ts / proactive-coach.ts / horizon-evaluator.ts / macro-planner.ts / eval-sampler.ts
  src/jobs/                               # [已实现] worker-runtime.ts / scheduler.ts
  src/store/                              # [已实现] pg.ts / migrations(001-008) / sessions.ts / messages.ts / queue.ts / plan-drafts.ts / proactive.ts / evals.ts / tombstone.ts
apps/web/
  app/(dashboard)/agent/page.tsx          # [已实现] 用户对话工作台 (/agent)
  app/(dashboard)/console/agent/page.tsx  # [已实现] 智能体控制面 5 页签 (/console/agent)
  features/{agent,agent-console,memory}/  # [已实现] 对话与 HITL 卡 / 控制面 / 记忆偏好管理
```

依赖方向硬规则：**`entries → gateway → runtime → capabilities → store`**，由 `apps/agent/eslint.config.mjs` 的 `no-restricted-imports` 门禁在 `make lint-agent` / `make check` 强制阻断反向依赖。

## 4. 工程纪律与门禁

1. **文件体积与干净代码**：所有源码与设计文档受 [lint_file_size.py](../../scripts/lint_file_size.py) 约束（**≤ 250 非空行**）；`apps/agent` 强制 `eslint --max-warnings=0`（`complexity ≤ 10`、`max-lines-per-function ≤ 30`、零 `any`）；`apps/api` 强制 `ruff` + `mypy --strict` + `check_layer_boundaries.py`。
2. **提交前全量门禁**：`make check`（静态快门禁含 Agent ESLint/tsc、Skill/契约漂移校验）＋ `make test`（Web Vitest + Agent Vitest + API pytest）＋ `scripts/smoke_compose.sh --with-agent`（验证生产 `compose.yaml` 无 31005/31007 宿主机暴露且容器间私钥通道通畅）。
