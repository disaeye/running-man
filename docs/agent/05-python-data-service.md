# 05 · Python 数据服务改造（apps/api）

目标：在不重写数据服务的前提下，把它变成 Agent 的「领域端口」——只读事实、确定性校验、经确认的写入、事件外发。全部改动落在既有四层内，MCP 是与 `presentation/webhooks` 同级的一个新适配层。

> 实施状态（2026-12-03）：§5.3–§5.8 已落地（迁移号以 `alembic/versions/` 为准：`a2b3c4d5e6f7`、`b3c4d5e6f7a8`；规则未引入周 TSS 基线；`wellness_updated` 挂在 `sync_job_phases` 的健康阶段）。§5.1–§5.2 的 MCP 服务器属 Phase 1。详见 `11-roadmap.md` 的状态表。

## 5.1 依赖与入口

- `pyproject.toml`：`dependencies` 增加 `mcp>=1.21`（官方 SDK，含 `mcp.server.fastmcp.FastMCP`）。不引入独立 `fastmcp` 2.x 包（`02` §2.3 第 6 条）。
- `mcp_main.py`：

```python
import uvicorn
from presentation.mcp.server import build_mcp_server

app = build_mcp_server().streamable_http_app()   # Starlette/ASGI，挂 auth 中间件

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=31007, proxy_headers=True)
```

- OpenAPI 导出（`scripts/export_openapi.py --app main:app`）不受影响：MCP 应用不是 FastAPI `main:app` 的一部分。
- `.env.example` 增加：`AGENT_SERVICE_SECRET`（服务令牌密钥，≥32 字节）、`AGENT_EVENTS_SECRET`（事件签名）、`AGENT_INTERNAL_URL`（`http://127.0.0.1:31005`）。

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

Agent 侧 `plan_drafts` 只是对话侧草稿；权威提交在 Python，保证逻辑架构要求的「同一一致性边界校验归属、内容与前置版本；重复确认返回同一结果」。

```python
# application/plan/draft_commit.py
@dataclass(frozen=True)
class BaselineRow:
    event_id: str; revision_id: UUID | None; status: str; done: bool; athlete_edited: bool; start_time: datetime

@dataclass(frozen=True)
class CommitReceipt:
    revision_id: UUID; created: bool        # created=False → 幂等命中，返回同一回执

async def commit_plan_draft(athlete_id: UUID, goal_id: UUID, draft_id: UUID,
                            changes: list[PlanChange], baseline: list[BaselineRow],
                            conn: AsyncConnection[DictRow]) -> CommitReceipt:
    revision_id = await _insert_revision_if_new(conn, athlete_id, goal_id, draft_id, changes)
    if revision_id is None:                                  # 另一次确认已经提交
        return CommitReceipt(await _existing_revision(conn, athlete_id, draft_id), created=False)
    await _assert_baseline(conn, athlete_id, baseline)      # SELECT … FOR UPDATE，任一行不同 → StaleError
    verdict = await validate_changes(conn, athlete_id, goal_id, changes)
    if verdict.errors:
        raise PlanConflictError(verdict.errors)             # 调用方回滚，版本行随之消失
    await apply_changes(conn, athlete_id, goal_id, changes, revision_id)
    await conn.commit()
    return CommitReceipt(revision_id, created=True)
```

- 幂等：`plan_revisions.agent_draft_id UUID NULL UNIQUE`；`INSERT … ON CONFLICT (agent_draft_id) DO NOTHING RETURNING revision_id`。并发确认在唯一键上串行化。
- 基线：Agent 生成草稿时把受影响课的 `(event_id, revision_id, status, done, athlete_edited, start_time)` 存入草稿；提交时逐行比对，任何不一致返回 `STALE`，Agent 过期草稿并重新预览。
- 重校验：提交前再跑一次 `proposal_rules`——「无论模型是否曾主动调用校验，交付前都必须执行权威校验」。
- `generate_plan` 需增加 `commit: bool = True` 参数：现在它在内部 `await db_conn.commit()`（`generator_service.py`），周期重排路径要把它纳入 `commit_plan_draft` 的事务。

`PlanChange` 四种操作（`application/plan/draft_changes.py::apply_changes`），沿用 `plan_writes.py` 的既有语义：

| 操作 | 写入 | 与重生成的关系 |
|---|---|---|
| `replace{event_id, prescription}` | `workout_prescription`、`predicted_*`、`athlete_edited=true`、`revision_id` | 与手动改课同语义：被保留 |
| `reschedule{event_id, new_date}` | `start_time`、`athlete_edited=true`、`revision_id` | 同上 |
| `cancel{event_id}` | `status='deleted'`、`deleted_by='user'` | 用户确认过的取消 = 用户删除：重生成不会让它回来 |
| `add{date, prescription}` | 新行 `plan_source='agent'`、`athlete_edited=true`、`revision_id`、`plan_goal_id` | `plan_source='agent'` 不参与生成器的替换条件，故被保留 |

- `daily_adjust` 草稿若对应已有 pending `plan_adjustments` 行，提交时一并 `decide(APPLIED)` 并写 `agent_draft_id`——今日页横幅与 Agent 卡片指向同一事实。
- `plan_source` 的 CHECK `ck_training_calendar_plan_source`（`c1d2e3f4a5b6`）目前只允许 `generator/intervals_icu/manual`，需迁移加入 `'agent'`。

## 5.4 课表提案校验器

把 `domain/workout/plan_generator.py` 中的约束抽成共享常量与函数，生成器与校验器共用，避免两套「生理规则」：

```python
# domain/workout/plan_constraints.py（从 plan_generator 原样移动，测试钉住数值）
HARD_WORKOUTS: Final[set[str]] = {LONG, TEMPO, INTERVALS}
PROGRESSION_STEP: Final = 0.025      # 周进度
PROGRESSION_CAP: Final = 1.2         # 相对基线上限
RECOVERY_WEEK_FACTOR: Final = 0.7
def has_hard_neighbor(day: int, workout_types: Mapping[int, str]) -> bool: …
```

```python
# domain/workout/proposal_rules.py（纯函数，无 DB）
@dataclass(frozen=True)
class ProposedSession:
    event_id: str | None; date: date; training_type: str; duration_min: int
    predicted_tss: float | None; touches_edited: bool

@dataclass(frozen=True)
class ProposalFacts:
    week_start: date; baseline_weekly_tss: float; baseline_weekly_distance_m: float
    max_intensity: str; max_session_duration_min: int; rest_days: int; race_date: date | None

@dataclass(frozen=True)
class RuleViolation:
    code: str; message: str; date: date | None; event_id: str | None; severity: Literal["error", "warning"]

def validate_proposal(sessions: Sequence[ProposedSession], facts: ProposalFacts) -> list[RuleViolation]: …
```

| 规则 | 判定 | 阈值来源 |
|---|---|---|
| `R001 weekly_volume_jump` | 周距离 > 基线 × `PROGRESSION_CAP` | 生成器常量 |
| `R002 hard_session_spacing` | 两节 `HARD_WORKOUTS` 间隔 < 48 h | 物理设计；与生成器 `_has_hard_neighbor` 同源（相邻日即违规） |
| `R003 readiness_cap` | `training_type` 强度 > `max_intensity`（low/moderate/high/none） | `contracts/v1/readiness-bands.yaml` |
| `R004 session_duration_cap` | 单次 > `max_session_duration_min` | `athletes` 设置 |
| `R005 rest_day_floor` | 周休息日 < `rest_days − 1` | 生成器休息日规则（warning） |
| `R006 race_week_hard` | 比赛前 7 天内有高强度课 | 周期化常识（warning） |
| `R007 edited_session_touched` | 修改 `athlete_edited=true` 的课且草稿未声明用户明确要求 | 保留语义（warning；`replace_locked=true` 时降为 info） |

`application/plan/proposal_validation.py` 读取事实（近 4 周距离与 TSS、当日 readiness、设置、目标日期、现行课表），构造 `ProposalFacts` 与受影响周的 `ProposedSession` 列表，调用域函数。

## 5.5 事件外箱与分发（Python → Agent）

复制 `WebhookEventStore` 的账本模式，方向相反：

```python
# application/events/outbox.py
async def record_domain_event(conn: AsyncConnection[DictRow], athlete_id: UUID,
                              event_type: DomainEventType, payload: dict[str, object]) -> None
# INSERT INTO domain_events (event_id, athlete_id, event_type, payload) VALUES (…)
```

| 事件 | 触发点（现有代码） | 载荷要点 |
|---|---|---|
| `workout_synced` | `orchestration.recompute_after_activity_change` 末尾 | `activity_ids`、`window_days`、`trigger` |
| `wellness_updated` | `infrastructure/integrations/intervals/wellness_sync.py::sync_wellness` 与 `repositories/wellness.py` 手动写入的提交之后 | `day`、`fields[]`；仅当含 sleep/hrv/rhr 时发 `morning_sleep_ready` |
| `plan_adjustment_proposed` | `adjustment_pipeline.maybe_detect_adjustments` 每创建一条 | `adjustment_id`、`event_id`、`triggers[]` |
| `notification_raised` | `notifications/scanner` 每触发一条 | `rule_type`、`severity`、`day` |
| `plan_committed` | `draft_commit` 成功后 | `draft_id`、`revision_id` |
| `account_deleted` | 账户删除用例（提交后） | 只有 `athlete_id`；Agent 据此清除该用户全部数据 |

- 事件 ID：能共用连接时用 `uuid4`；跨连接链路用 `uuid5(athlete_id, type, day, entity_id)` 保证确定性，Agent 侧 `inbound_events` 按 ID 幂等。
- 分发器 `application/events/dispatcher.py`：在 `main.py` 的 `lifespan` 任务组里启动（与 `start_recompute_worker` 同模式），轮询 pending 行 → `POST {AGENT_INTERNAL_URL}/internal/events`，Header `X-Event-Id` 与 `X-Signature: HMAC-SHA256(AGENT_EVENTS_SECRET, body)`，指数退避，20 次后标 `failed`。
- 账户删除：`z1a2b3c4d5e6_account_delete_cascade.py` 与 `tests/integration/test_account_deletion.py` 要求带 `athlete_id` 的表零残留——`domain_events` 必须加入级联清单；`account_deleted` 事件在删除前读出 ID、删除后写入（无外键）。

## 5.6 身份：Header 依赖与服务令牌

```python
# presentation/auth/bearer.py
async def get_current_athlete_from_headers(request: Request) -> Athlete:
    # Authorization: Bearer <access_token>（type=access）→ 复用 decode_token；缺失/无效 → 401
# application/auth/service_tokens.py
@dataclass(frozen=True)
class ServiceClaims: sub: UUID; act: str; scopes: frozenset[str]; exp: datetime
def verify_service_token(token: str, secret: str) -> ServiceClaims     # type=service, act 固定, exp ≤ 10 min
```

- 交互路径：Agent 转发用户令牌 + 服务令牌；Python 以用户令牌的 `sub` 为身份，服务令牌只证明调用方。
- 后台作业路径（无用户请求）：只有服务令牌，`sub` 为运动员、`scope` 显式列出（如 `mcp:read mcp:plan:validate`，不含 `mcp:plan:commit`）。
- `X-User-Id` 仅作日志关联，不参与授权。
- 五类错误码贯穿工具结果：`MISSING`（数据未记录）、`STALE`（基线变化/草稿过期）、`CONFLICT`（规则违规/重复决定）、`FORBIDDEN`（scope 不足/归属不符）、`TRANSIENT`（DB/上游暂时不可用，可重试）。`errors.py` 把现有 `AppError.code`（`NOT_FOUND`、`CONFLICT`…）映射到这五类，并以 JSON 信封写进 `ToolError` 文本，TS 侧按契约解析。

## 5.7 迁移清单（Alembic，`apps/api/alembic/versions/`）

| 迁移 | 内容 | 门禁 |
|---|---|---|
| `…_extend_plan_source_for_agent` | 重建 `ck_training_calendar_plan_source` 加入 `'agent'`；`plan_revisions.agent_draft_id UUID NULL UNIQUE`；`plan_adjustments.agent_draft_id UUID NULL` + 索引 | `verify_fresh_schema.sh`、`check_response_models.py`（新字段进响应模型） |
| `…_domain_event_outbox` | `domain_events(event_id UUID PK, athlete_id UUID, event_type TEXT, payload JSONB, status, attempts, next_attempt_at, last_error, created_at, delivered_at)` + `(status, next_attempt_at)` 索引；加入账户删除级联 | `test_account_deletion.py` |

## 5.8 测试（TDD，先写失败测试）

| 测试 | 断言 |
|---|---|
| `tests/mcp/test_snapshot_tool.py` | 用官方 SDK 的内存传输连接 `build_mcp_server()`；无 Principal → 拒绝；返回含 `max_intensity` 与 `algorithm_versions`；缺健康数据返回 `MISSING` 类别而非 0 |
| `tests/domain/test_proposal_rules.py` | 每条规则一正一反；阈值数值与生成器常量一致 |
| `tests/integration/test_draft_commit.py` | 重复提交返回同一 `revision_id` 且 `created=False`；基线漂移返回 `STALE` 且零写入；规则违规回滚后 `plan_revisions` 无新行；改过的课在重生成后被保留；`daily_adjust` 使 pending `plan_adjustments` 变 `applied` |
| `tests/integration/test_domain_events.py` | 外箱写入与业务写同事务；分发失败退避、成功标记；账户删除零残留 |
| `tests/test_service_tokens.py` | 过期、错 `act`、缺 scope 均拒绝 |
