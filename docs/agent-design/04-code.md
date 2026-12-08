# L4｜Code：工程落地基线、信号映射与阶段验收

> **定位说明**：本层以实际代码仓库为基准，记录 Phase 0 已落地资产、CIM/PIM/PSM 关键约束到具体模块与作业的映射，以及 Phase 1–3 的目录拓扑与自动化门禁标准。

## 1. Phase 0 已落地基础设施清单（不要重复造轮子）

经核查代码库与集成测试，以下 Phase 0 地基已完成并通过门禁：

| 领域 | 已落地模块与约束 | 说明与入口文件 |
| :--- | :--- | :--- |
| **PostgreSQL 18 + pgvector** | 新集群编排与数据迁移工具已就位 | [compose.db.yaml](../../compose.db.yaml)（`127.0.0.1:5433`，外部卷保活）、[postgres_migrate.py](../../scripts/postgres_migrate.py) |
| **HITL 权威提交与防覆盖** | 幂等唯一键 `plan_revisions.agent_draft_id` + `BaselineRow` 乐观锁（含 `content_digest` 内容指纹） + 规则重校验 | [draft_commit.py](../../apps/api/src/application/plan/draft_commit.py)、[proposal_validation.py](../../apps/api/src/application/plan/proposal_validation.py)、[plan_revisions.py](../../apps/api/src/infrastructure/repositories/plan_revisions.py) |
| **Outbox 与安全分发** | `domain_events` 外箱 + `DomainEventDispatcher`（`trust_env=False` 免疫宿主机代理劫持 + 取消屏蔽优雅关闭） | [outbox.py](../../apps/api/src/application/events/outbox.py)、[dispatcher.py](../../apps/api/src/application/events/dispatcher.py) |
| **显式行为信号闭环（CIM 类 2）** | 手工日历增删改复（含仅拖期 `start_time` 置位 `athlete_edited` + 空 diff 过滤）＋ 单课微调接受/拒绝单事务落库并发事件 | [manual_changes.py](../../apps/api/src/application/calendar/manual_changes.py)、[adjustment_decision.py](../../apps/api/src/application/plan/adjustment_decision.py)、[plan_adjustments.py](../../apps/api/src/infrastructure/repositories/plan_adjustments.py) |
| **服务令牌与最小作用域** | HS256 服务令牌校验（`iat`/TTL 防漂移、`act` 校验）＋ ADR-0007 精确作用域词表 | [service_tokens.py](../../apps/api/src/application/auth/service_tokens.py)、[bearer.py](../../apps/api/src/presentation/auth/bearer.py) |
| **Agent 契约生成与校验** | YAML 单一事实源 + 生成器 `--check` 防漂移 | [events.yaml](../../contracts/agent/v1/events.yaml)、[generate_agent_contract.py](../../scripts/generate_agent_contract.py)、[agent_events.py](../../apps/api/src/domain/generated/agent_events.py) |
| **三档容器化与分层门禁** | `Makefile` 三档门禁（`check` / `test` / `audit`）＋ 0 违例架构分层门禁 | [Makefile](../../Makefile)、[check_layer_boundaries.py](../../scripts/check_layer_boundaries.py)、[ci.yml](../../.github/workflows/ci.yml) |

## 2. CIM 第 4 类信号（时间推进）到 Code 的明确映射

为使 CIM 声明的四类完备观测信号彻底闭合，不出现“无交互即失明”的断层，时间推进信号通过以下专用链路落地（详见 [06b-agent-capabilities-jobs.md](../agent/06b-agent-capabilities-jobs.md#L99) 与 [11-roadmap.md](../agent/11-roadmap.md#L77)）：

- **执行载体**：`apps/agent/src/jobs/horizon-evaluator.ts`（注册于 `pg-boss` 周期调度，按每小时轮询并与每位运动员的 `timezone` 对齐计划日截止、晨间恢复评估窗与赛前倒计时节点）。
- **核心职责**：
  1. 扫描「计划日已截止但仍 `done=false`」「距目标赛事到达关键天数窗口」「待确认草案/调整即将或已过期」。
  2. 通过 MCP `ReadPort` 检查平面 A 的 `freshness` 与活动关联状态：**优先区分“设备尚未同步”“活动未关联”与“真实漏练”**。
  3. 仅在达到策略阈值时写入标准化入站时间事件并交由受控频控与 `Policy` 决定 `NO_OP` 静默或温和触达。

## 3. Phase 1–3 目标代码布局与依赖流向

```text
apps/api/
  mcp_main.py                             # Phase 1: FastMCP 独立入口 (127.0.0.1:31007)
  src/presentation/mcp/                   # server.py / auth_middleware.py / tools/*.py
  src/presentation/agent/proxy.py         # Phase 1: /api/v1/agent/* 代理 + SSE 透传 + 最小 scope 签发
apps/agent/                               # Phase 1–3: TS 2023 + strict
  src/entries/                            # api-server (31005) & pg-boss worker 共用 dist/
  src/gateway/                            # 鉴权 / 词典护栏 / SSE 适配器 / 主动触达频控
  src/runtime/                            # 水合租约 / 上下文组装 / model-router / tool-gateway / telemetry
  src/capabilities/                       # MCP 客户端 / Skill 加载 / RAG / HITL 草稿状态机
  src/jobs/                               # memory-extractor / session-compactor / horizon-evaluator / eval-sampler
  src/store/                              # 参数化 SQL 仓储 (pg) ＋ node-pg-migrate
apps/web/
  features/agent/                         # 对话工作台 / 流式卡片 / HitlDraftCard / 记忆管理面板
```

依赖方向硬规则：**`entries → gateway → runtime → capabilities → store`**（`jobs` 只允许依赖 `runtime` / `capabilities` / `store`），跨层反向引用由静态架构门禁直接阻断。

## 4. 工程纪律与门禁验收标准

1. **文件体积与干净代码**：所有手写源码与设计文档均受 [lint_file_size.py](../../scripts/lint_file_size.py) 约束（**≤ 250 非空行**）；单函数保持职责单一（≤ 30 行），严禁创建 `Manager`/`Handler`/`Helper` 泛化命名。
2. **提交前全量门禁**：
   - `make check`（静态快门禁：ruff + strict mypy + 分层边界 + ESLint/tsc + 契约/OpenAPI + 设计 Token + 文件行数检查）。
   - `make test`（Web Vitest + `compose.test.yaml` 容器化全量 pytest）。
   - 涉及 UI/布局/图表或数据库迁移变更时同步通过 `make audit-design` 与 `make audit-schema`。
