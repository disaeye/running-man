# 05 · Python 数据服务改造（apps/api）

目标：在不重写数据服务的前提下，把它变成 Agent 的「领域端口」——只读事实、确定性校验、经确认的写入、事件外发。全部改动落在既有四层内，MCP 是与 `presentation/webhooks` 同级的一个新适配层。

> **[部分实现]** Phase 0 的规则、草稿提交、事件外箱、令牌校验与迁移已在代码中；Agent 草稿、MCP 入口与消费方尚未实现。§5.1–§5.2 属 Phase 1，§5.3–§5.8 同时记录现有代码与后续集成要求，阶段以 [路线图](11-roadmap.md) 为准。

## 5.1 依赖与入口

- `pyproject.toml`：`dependencies` 增加 `mcp>=1.21`（官方 SDK，含 `mcp.server.fastmcp.FastMCP`）。不引入独立 `fastmcp` 2.x 包，减少一层依赖栈。
- `mcp_main.py`（环境变量 `MCP_HOST` 默认 `127.0.0.1`，Compose 生产容器设为 `0.0.0.0` 且不暴露宿主机端口，见 [ADR-0004](../adr/0004-mcp-process-and-port.md)）：

```python
import os, uvicorn
from presentation.mcp.server import build_mcp_server

app = build_mcp_server().streamable_http_app()   # Starlette/ASGI，挂 auth 中间件

if __name__ == "__main__":
    uvicorn.run(app, host=os.environ.get("MCP_HOST", "127.0.0.1"), port=31007, proxy_headers=True)
```

- OpenAPI 导出（`scripts/export_openapi.py --app main:app`）不受影响：MCP 应用不是 FastAPI `main:app` 的一部分。
- `AGENT_INTERNAL_URL` 是**完整投递端点**：Compose 生产环境设为 `http://agent-api:31005/internal/events`，本地直跑设为 `http://127.0.0.1:31005/internal/events`；代理端口另外通过 `AGENT_API_URL=http://agent-api:31005`（本地 `http://127.0.0.1:31005`）配置（见 [ADR-0007 补记](../adr/0007-client-routing.md)）。`AGENT_EVENTS_SECRET` 是签名密钥；MCP 与代理集成需要独立的 `AGENT_SERVICE_SECRET`（≥32 字节）。

## 5.2 MCP Server 结构

```text
presentation/mcp/
  server.py            build_mcp_server() → FastMCP("running-man-data", stateless_http=True, json_response=True)
  auth_middleware.py   纯 ASGI 中间件：解析 Authorization / X-Agent-Service → Principal → contextvar
  context.py           Principal(athlete_id, via: "user"|"service", scopes) ；current_principal()
  errors.py            AppError / ValueError → ToolError(JSON 信封)，五类码（§5.6）
  tools/*.py           每个工具一个文件，≤ 250 行；server.py 只做注册
```

工具与现有函数的映射（`kind` 与 `exposed_to_model` 进 `contracts/agent/v1/mcp-tools.yaml`）：

| 工具 | kind | 复用的现有代码 | 有界性与备注 |
|---|---|---|---|
| `get_athlete_snapshot` | read | `presentation/api/coach_context.py::get_coach_context`（readiness、recent_load、recommendation、recovery_signals、caveats、freshness）、`athletes.me`、`athlete_grade`、`threshold_history` | 入参 `target_day`（默认运动员本地今日，`domain/time/::today_in_zone`）；出参含 `max_intensity`（来自 `readiness-bands.yaml`，不硬编码）、`scheduling_constraints{timezone, weekly_training_days, max_session_duration_min, long_run_day}`、`algorithm_versions` |
| `query_workouts` | read | `activities.list_activities`、`activity_read`、`activity_analysis`、`run_classifications`、`insights_streams` | `from/to` 跨度 ≤ 90 天；列表 ≤ 50 条；单活动返回 laps/segments/classification/quality/`source_refs` |
| `query_sleep_recovery` | read | `WellnessRepo.list_range`、`readiness._readings`（值 + 7 日基线 + 偏差）、`health_wellness` 字段 | 缺值返回 `MISSING` 类别而非 0（`PRODUCT.md`「未记录」纪律） |
| `get_active_plan` | read | `plan_state.get_active_plan`、`calendar.list_events`、`plan_adjustments.list_adjustments`、`plan.list_plan_revisions` | 含 pending 调整与当前 `revision_id`（草稿基线） |
| `validate_plan_proposal` | validate | `application/plan/proposal_validation.py` → `domain/workout/proposal_rules.py`（§5.4） | 不写库；返回 `violations[]`（code、message、date、event_id、severity） |
| `commit_plan_draft` | write(plan) | `application/plan/draft_commit.py`（§5.3） | `exposed_to_model: false`；仅 api-server 服务令牌（scope `mcp:plan:commit`）可调 |
| `record_session_rpe` | write(non-plan) | `application/activities/changes.py::set_reported_rpe`（`activity_summary.rpe`，1–10，`null` 清除；`presentation/api/activity_rpe.py` 已在用） | 允许模型直接调用；Pre-Hook 只拦截课表写 |
| `record_proactive_delivery` | write(non-plan) | `notifications` 表 | Phase 3：Agent 主动触达回执，供现有通知规则与频控去重 |

工具骨架（`tools/snapshot.py`）：

```python
from datetime import date
from mcp.server.fastmcp import FastMCP
from presentation.api.coach_context import get_coach_context
from presentation.mcp.context import current_principal
from presentation.mcp.errors import require_scope

def register(server: FastMCP) -> None:
    @server.tool(name="get_athlete_snapshot", description="运动员档案、恢复度、近 7/28/90 天负荷、建议与数据新鲜度")
    async def get_athlete_snapshot(target_day: date | None = None) -> "AthleteSnapshot":
        principal = current_principal()
        require_scope(principal, "mcp:read")
        athlete = await _athlete(principal.athlete_id)
        day = target_day or today_in_zone(athlete.timezone)
        raw = await get_coach_context(day, athlete, PmcRepo(), CalendarRepo(), get_pool())
        return AthleteSnapshot.from_coach_context(raw, scheduling=await _constraints(athlete))
```

## 5.3 课表草稿提交（两阶段 HITL 的第二阶段）

Agent 侧 `plan_drafts` 是**待实现**的对话草稿。Python 的权威提交函数已实现，但并不自行读取或认证 Agent 库的草稿：Phase 2 调用方必须校验草稿归属、状态及批准内容，再将冻结的变更与基线交给它。

- 实际接口以 [`draft_commit.py`](../../apps/api/src/application/plan/draft_commit.py) 为准：`commit_plan_draft(conn, athlete_id, goal_id, draft_id, changes, baseline, *, target_day=None, user_requested_event_ids=frozenset())`；回执为 `CommitReceipt(revision_id, created, warnings)`。
- 幂等：`plan_revisions.agent_draft_id` 唯一；重复提交返回同一版本及 `created=False`。
- 基线由 `BaselineRow.capture` 获取，包含 `(event_id, revision_id, status, done, athlete_edited, start_time, content_digest)`。所有被替换、改期或取消的课必须已预览；提交时行锁下比对，变化则抛 `DraftStaleError`。`content_digest` 覆盖名称、类型、预计负荷/距离及处方。
- 先插入版本，再校验基线与 `proposal_rules`，随后应用变更、关闭相关调整、记录 `plan_committed` 并提交；异常时事务回滚。校验冲突抛 `DraftConflictError`，warning 返回在回执中。
- `generator_service.generate_plan` 当前自行提交。周期重排若需把它纳入同一事务，须先设计并测试可控提交边界，不能假定该功能已存在。

`PlanChange` 四种操作（`application/plan/draft_changes.py::apply_changes`），沿用 `plan_writes.py` 的既有语义：

| 操作 | 写入 | 与重生成的关系 |
|---|---|---|
| `replace{event_id, prescription}` | `workout_prescription`、`predicted_*`、`athlete_edited=true`、`revision_id` | 与手动改课同语义：被保留 |
| `reschedule{event_id, start_time}` | `start_time`、`athlete_edited=true`、`revision_id` | 同上 |
| `cancel{event_id}` | `status='deleted'`、`deleted_by='user'` | 用户确认过的取消 = 用户删除：重生成不会让它回来 |
| `add{event_id, start_time, name, sport_type, training_type, prescription}` | 新行 `plan_source='agent'`、`athlete_edited=true`、`revision_id`、`plan_goal_id` | `plan_source='agent'` 不参与生成器的替换条件，故被保留 |

- 提交时 `PlanAdjustmentRepo.apply_for_events` 关闭受影响课程上的 pending 调整并写 `agent_draft_id`；Agent 卡片与草稿侧集成仍属 Phase 2。
- `plan_source` 的 CHECK 已由迁移 `a2b3c4d5e6f7` 扩展以允许 `'agent'`。

## 5.4 课表提案校验器

把 `domain/workout/plan_generator.py` 中的约束抽成共享常量与函数，生成器与校验器共用，避免两套「生理规则」：

```python
# domain/workout/plan_constraints.py（从 plan_generator 原样移动，测试钉住数值）
HARD_WORKOUTS: Final[frozenset[str]] = frozenset({LONG, TEMPO, INTERVALS})
PROGRESSION_STEP: Final = 0.025      # 周进度
PROGRESSION_CAP: Final = 1.2         # 相对基线上限
RECOVERY_WEEK_FACTOR: Final = 0.7
def has_hard_neighbor(day: int, workout_types: Mapping[int, str]) -> bool: …
```

实际类型定义在 [`proposal_types.py`](../../apps/api/src/domain/workout/proposal_types.py)：`ProposedSession` 含日期、开始时间、时长、距离和手动编辑状态；`ProposalWindow` 含目标周、相邻日及受影响/用户明确要求的事件 ID；`ProposalFacts` 含周距离基线、readiness 适用日、时长、休息日和比赛日期。`validate_proposal(window, facts)` 是纯函数；目前没有周 TSS 基线。

| 规则 | 判定 | 阈值来源 |
|---|---|---|
| `weekly_volume_jump` | 周距离 > 基线 × `PROGRESSION_CAP` | 生成器常量 |
| `hard_session_spacing` | 两节 `HARD_WORKOUTS` 间隔 < 48 h | 实际开始时间；检查相邻周边界 |
| `readiness_cap` | `training_type` 强度 > `max_intensity`（low/moderate/high/none） | `contracts/v1/readiness-bands.yaml` |
| `session_duration_cap` | 单次 > `max_session_duration_min` | `athletes` 设置 |
| `rest_day_floor` | 周休息日 < `rest_days − 1` | 生成器休息日规则（warning） |
| `race_week_hard` | 比赛前 7 天内有高强度课 | 周期化常识（warning） |
| `edited_session_touched` | 修改 `athlete_edited=true` 的课且草稿未声明用户明确要求 | 保留语义（warning） |

`application/plan/proposal_validation.py` 读取周距离基线、readiness、设置、目标日期和现行课表，构造 `ProposalFacts` 与 `ProposalWindow`，调用域函数。

## 5.5 事件外箱与分发（Python → Agent）

现状以 [事件契约](../../contracts/agent/v1/events.yaml)、[外箱运维说明](../domain-events.md)和 [`outbox.py`](../../apps/api/src/application/events/outbox.py) 为准。`record_domain_event` 接收连接、可空运动员 ID、`DomainEvent`、载荷和可选 `subject_id`，返回事件 UUID。

| 事件 | 触发点 | 载荷要点 |
|---|---|---|
| `workout_synced` | 重算链末尾的独立连接 | `activity_ids`（当前为空）、`trigger` |
| `wellness_updated` | `sync_job_phases` 健康阶段写入行 | `day`、`fields[]`；Agent 消费策略尚未实现 |
| `plan_adjustment_proposed` | `adjustment_pipeline` 创建建议 | `adjustment_id`、`event_id`、`triggers[]` |
| `plan_adjustment_applied` / `plan_adjustment_rejected` | `adjustment_decision` 接受或拒绝 | `adjustment_id`、`event_id` |
| `notification_raised` | `notifications/rules.py` | `rule_type`、`severity`、`day` |
| `plan_committed` | `draft_commit` 成功 | `draft_id`、`revision_id` |
| `plan_manually_changed` | `calendar/manual_changes.py` | `event_id`、`change`、`diff` |
| `account_deleted` | 账户级联删除后、同一事务内 | 空 payload；运动员 ID 在信封 `subject_id`，送达后删除事件行 |

- 事件 ID 由数据库生成；未来 Agent 消费方须按 `event_id` 去重。多数业务写入与事件同事务，但 `workout_synced` 在重算步骤之后的独立连接写入，不能承诺与整条链原子。
- 分发器轮询 pending 行，直接 `POST AGENT_INTERNAL_URL`（完整 URL，不追加路径），以 `X-Event-Id` 和 `X-Signature` 签名；指数退避，20 次后标 `failed`。URL 或密钥为空时空闲。

## 5.6 身份：Header 依赖与服务令牌

```python
# presentation/auth/bearer.py
async def get_current_athlete_from_headers(request: Request) -> Athlete:
    # Authorization: Bearer <access_token>（type=access）→ 复用 decode_token；缺失/无效 → 401
# application/auth/service_tokens.py
@dataclass(frozen=True)
class ServiceClaims: subject: UUID; actor: str; scopes: frozenset[str]; expires_at: datetime
def verify_service_token(token: str, secret: str, *, now: datetime | None = None,
                         expected_actor: str | None = None) -> ServiceClaims  # TTL ≤ 10 min
```

- 交互路径：Agent 转发用户令牌 + 服务令牌；Python 以用户令牌的 `sub` 为身份，服务令牌只证明调用方。
- 后台作业路径（无用户请求）：只有服务令牌，`sub` 为运动员、`scope` 显式列出（如 `mcp:read mcp:plan:validate`，不含 `mcp:plan:commit`）。
- `X-User-Id` 仅作日志关联，不参与授权。
- 五类错误码贯穿工具结果：`MISSING`（数据未记录）、`STALE`（基线变化/草稿过期）、`CONFLICT`（规则违规/重复决定）、`FORBIDDEN`（scope 不足/归属不符）、`TRANSIENT`（DB/上游暂时不可用，可重试）。`errors.py` 把现有 `AppError.code`（`NOT_FOUND`、`CONFLICT`…）映射到这五类，并以 JSON 信封写进 `ToolError` 文本，TS 侧按契约解析。

## 5.7 迁移清单（Alembic，`apps/api/alembic/versions/`）

| 迁移 | 内容 | 门禁 |
|---|---|---|
| `a2b3c4d5e6f7` | `plan_source` 加 `'agent'`；`plan_revisions.agent_draft_id` 唯一；`plan_adjustments.agent_draft_id` | 草稿提交与迁移测试 |
| `b3c4d5e6f7a8` | `domain_events` 外箱，含 `subject_id`、`data_class`、状态和重试字段；账户删除处理 | `tests/integration/test_account_deletion.py` |

## 5.8 测试（TDD，先写失败测试）

| 测试 | 断言 |
|---|---|
| `tests/mcp/test_snapshot_tool.py` | 用官方 SDK 的内存传输连接 `build_mcp_server()`；无 Principal → 拒绝；返回含 `max_intensity` 与 `algorithm_versions`；缺健康数据返回 `MISSING` 类别而非 0 |
| `tests/domain/test_proposal_rules.py` | 每条规则一正一反；阈值数值与生成器常量一致 |
| `tests/integration/test_draft_commit.py` | 重复提交返回同一 `revision_id` 且 `created=False`；基线漂移返回 `STALE` 且零写入；规则违规回滚后 `plan_revisions` 无新行；改过的课在重生成后被保留；`daily_adjust` 使 pending `plan_adjustments` 变 `applied` |
| `tests/integration/test_domain_events.py` | 同连接事件写入、分发失败退避、成功标记与账户删除；重算链例外见 §5.5 |
| `tests/auth/test_service_tokens.py` | 过期、错 `act`、未知 scope 等被拒绝 |
