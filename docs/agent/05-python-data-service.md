# 05 · Python 数据服务改造（apps/api）

目标：在不重写数据服务的前提下，把它变成 Agent 的「领域端口」——只读事实、确定性校验、经确认的写入、事件外发。全部改动落在既有四层内，MCP 是与 `presentation/webhooks` 同级的一个新适配层。

> **[部分实现 · 含待修补与验收项]** Phase 0 已收紧草案校验，串行化同运动员草案提交，并保存权威回执与变更前数据。全写路径保护及服务令牌隔离仍是发布门；Agent 草稿、MCP 入口与消费方尚未实现。§5.1–§5.2 属 Phase 1，课表物化/并发/HITL 修订细节见 [05b-plan-concurrency-and-hitl.md](05b-plan-concurrency-and-hitl.md)，阶段以 [路线图](11-roadmap.md) 为准。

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
- `AGENT_INTERNAL_URL` 是**完整投递端点**：Compose 生产环境设为 `http://agent-api:31005/internal/events`，本地直跑设为 `http://127.0.0.1:31005/internal/events`；代理端口另外通过 `AGENT_API_URL=http://agent-api:31005`（本地 `http://127.0.0.1:31005`）配置（见 [ADR-0007 补记](../adr/0007-client-routing.md)）。`AGENT_EVENTS_SECRET` 是事件签名密钥；跨服务鉴权密钥方案（现行 `AGENT_SERVICE_SECRET` 存在共享 HS256 漏洞，改用按签发者隔离的 Ed25519）见 [ADR-0010](../adr/0010-service-token-key-isolation.md)。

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
| `validate_plan_proposal` | validate | `application/plan/proposal_validation.py` → `domain/workout/proposal_rules.py`（见 `05b`） | 不写库；须先经过确定性候选物化再返回 `violations[]`（待修补验收） |
| `commit_plan_draft` | write(plan) | `application/plan/draft_commit.py`（见 `05b`） | `exposed_to_model: false`；仅 `api-server` 授权（`mcp:plan:commit`）可调；本地已有回执和内容指纹；跨服务审批绑定、截止收口和全写路径保护待实现 |
| `get_draft_commit_receipt` | read | `PlanRevisionRepo.find_by_agent_draft` + 审计回执（待实现·Phase 2） | `exposed_to_model: false`；供 Agent 超时/崩溃后查询权威提交结果并对账 |
| `record_session_rpe` | write(non-plan) | `application/activities/changes.py::set_reported_rpe`（`activity_summary.rpe`，1–10，`null` 清除） | **受限调用（Phase 2）**：只接受当前用户明确指认的 `activity_id` 与明确分值，含糊疲劳须追问澄清；须补来源（`source`、`session_id`）与 `idempotency_key`（待实现与验收） |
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

## 5.3 课表物化、并发控制与 HITL 提交（概要；详规见 [05b](05b-plan-concurrency-and-hitl.md)）

- **已落地**：[`draft_commit.py`](../../apps/api/src/application/plan/draft_commit.py) 与 [`proposal_validation.py`](../../apps/api/src/application/plan/proposal_validation.py) 已拒绝不完整候选、保留距离精度、串行化草案间提交并同连接读取恢复度。被替代调整用 `cancelled`；版本同时保存内容指纹、警告、校验说明及受影响既有行的变更前数据。
- **已落地（Phase 1）**：`presentation/mcp/` 提供四个只读工具（快照、活动、睡眠恢复、生效计划），不注册任何写入或 `commit_plan_draft`。纯 ASGI 中间件在调用任何工具前同时验证用户 `access_token` 与 Ed25519 服务令牌（受众 `mcp`、作用域 `mcp:read`），并强制两枚凭据 `sub` 一致；无免鉴权路由。日期窗口上限 90 天，错误以五类信封返回。
- **实现约束**：MCP SDK 的 `FastMCP(lifespan=...)` 不会被 `streamable_http_app()` 采用，连接池生命周期必须挂到实际 Starlette 应用；`scope["state"]` 不能假定已存在。依赖 `mcp>=1.21,<2`（2.x 重命名了 FastMCP）。
- **测试**：`tests/mcp/test_server.py` 以内存传输走完整协议，覆盖工具面无身份入参、缺凭据 401/403、主体错配、跨账户隔离、窗口与作用域拒绝。
- **密钥配置（已有）**：`infrastructure/auth/agent_keys.py` 从 `AGENT_SIGNING_KID` / `AGENT_SIGNING_SEED`（API 私钥）与 `AGENT_WORKER_KID` / `AGENT_WORKER_PUBLIC_SEED`（Agent 公钥）构造签发方与信任表；未配置时不签发、不信任，现有行为不变。API 仅能签发 `agent-api` 的 `agent:chat` 与 `mcp` 的 `mcp:read`；后台 worker 信任表只含 `mcp:read`，永不包含 `mcp:plan:commit`。种子为 32 字节 Ed25519，base64 编码，格式错误即拒绝。`tests/domain/test_agent_key_config.py` 覆盖签发/验签往返、越权拒绝与未配置关闭。
- **Phase 1 发布门**：Python 确定性处方物化、缺证据的安全策略、全写路径并发、跨服务审批内容绑定、到期终态与回执查询；分别见 [05b](05b-plan-concurrency-and-hitl.md) 与 [06c](06c-session-and-hitl-protocol.md)。
- `generator_service.generate_plan` 当前自行提交；若周期重排纳入同一事务须先设计可控提交边界，不假定已存在。

## 5.4 RPE 写入契约边界（`record_session_rpe`）

现行 `set_reported_rpe`（`application/activities/changes.py`）接收 `(athlete_id, activity_id, rpe)` 并每次触发 `write_and_invalidate`，尚无来源字段与幂等键。面向 Agent 开放 `record_session_rpe`（Phase 2）时须满足：
1. **严格显式归因**：仅当当前用户在当前上下文明确指出目标活动（或从 `query_workouts` 唯一确认）及明确 `1..10` 整数（或明确要求清除为 `null`）时才可调用；“今天跑得很累”等含糊表达必须追问澄清，严禁模型估算或替填数值。
2. **来源与幂等（待实现与验收）**：扩展入参携带 `source`（`agent_chat`）、`session_id`/`message_id` 与 `idempotency_key`；重复工具调用幂等返回既有结果而不重复失效/写审计日志；覆盖非空旧值或清除为 `null` 前须获用户明确确认。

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

- 事件 ID 由数据库生成；Agent 消费方须按 `event_id` 去重，且**可靠事实消费不得受推送频控丢弃**：`account_deleted` 须在 **Phase 1** 由 Agent 持久清除并落墓碑后再返回 2xx ACK；`plan_manually_changed`、`plan_adjustment_applied/rejected`、`plan_committed` 须在 **Phase 2**（HITL 上线同阶段）必达消费以作废旧草案与对账。
- 分发器轮询 pending 行，直接 `POST AGENT_INTERNAL_URL`（完整 URL，不追加路径），以 `X-Event-Id` 和 `X-Signature` 签名；指数退避，20 次后标 `failed`。URL 或密钥为空时空闲。

## 5.6 身份：Header 依赖与服务令牌（存在待修补安全漏洞）

> **警示**：现行代码已落地初版，但**不得视为安全完成**（详见 [ADR-0005 警示](../adr/0005-identity-passthrough.md) 与 [ADR-0010](../adr/0010-service-token-key-isolation.md)）。

```python
# presentation/auth/bearer.py & application/auth/service_tokens.py（现行初版）
async def get_current_athlete_from_headers(request: Request) -> Athlete: ...
def verify_service_token(token: str, secret: str, *, now: datetime | None = None,
                         expected_actor: str | None = None) -> ServiceClaims  # 缺 iss/aud/jti 校验
```

- **现行漏洞（待按 ADR-0010 改造验收）**：
  1. `infrastructure/integrations/crypto.py` 使用 `JWT_SECRET` 派生 AES-GCM 密钥解密 `user_integrations` 凭据；若 Agent 持有 `JWT_SECRET`，妥协将同时暴露用户伪造与集成凭据解密。
  2. `api`、`agent`、`mcp` 共持 HS256 `AGENT_SERVICE_SECRET` 时，任一持钥方均可伪造其他 `act`（含 `api-server`）、`sub` 与 `mcp:plan:commit` / `agent:admin:write` 等高危作用域；且 `verify_service_token` 默认 `expected_actor=None`、未校验 `iss` 与 `aud`。
- **目标校验基线（待实现）**：采用按签发者隔离的 Ed25519，须强制校验 `sub`、`iss`、`aud`（区分 `agent-api` 与 `mcp`）、`act`、`scope`（`KNOWN_SCOPES` 精确词表）及高危操作 `jti`/短 TTL，并拆分 `INTEGRATION_SECRETS_KEY`。
- 转发两枚令牌时分别验证并强制 `sub` 一致；后台身份与用户确认凭据不得互换。`X-User-Id` 不参与授权，也不作为可信审计身份。五类错误码贯穿工具结果：`MISSING`、`STALE`、`CONFLICT`、`FORBIDDEN`、`TRANSIENT`，由 `errors.py` 映射为 JSON 信封写入 `ToolError`。

## 5.7 迁移清单（Alembic，`apps/api/alembic/versions/`）

| 迁移 | 内容 | 门禁 |
|---|---|---|
| `a2b3c4d5e6f7` | `plan_source` 加 `'agent'`；`plan_revisions.agent_draft_id` 唯一；`plan_adjustments.agent_draft_id` | 已有 |
| `b3c4d5e6f7a8` | `domain_events` 外箱，含 `subject_id`、`data_class`、状态和重试字段；账户删除处理 | `tests/integration/test_account_deletion.py` |
| `aa8f7e6d5c4b` | `plan_revisions.agent_receipt`、`agent_before_rows` | 已有；只在测试库验收 |
| 待定（ADR-0011） | 全路径并发所需版本结构与跨服务权威终态记录 | 待实施与验收 |

## 5.8 测试（TDD，含待补充验收项）

| 测试 | 断言 |
|---|---|
| `tests/mcp/test_snapshot_tool.py`（待实现） | 用内存传输连接 `build_mcp_server()`；无 Principal → 拒绝；缺健康数据返回 `MISSING` 而非 0 |
| `tests/domain/test_proposal_rules.py`（已有基础，待补边界） | 每条规则正反例；缺省/NULL/非有限/负数物化边界（见 `05b`） |
| `tests/integration/test_draft_*.py`（已有） | 基线漂移返回 `STALE`；替代调整标 `cancelled`；同内容重试保持版本、警告和说明；不同内容拒绝；已有草案间并发验收，全写路径用例待补 |
| `tests/integration/test_domain_events.py`（已有） | 同连接事件写入、退避与账户删除；`workout_synced` 非原子例外见 §5.5 |
| `tests/auth/test_service_tokens.py`（已有初版，待扩充） | 过期、错 `act`/`iss`/`aud`、未知 scope 与防伪造隔离验收 |
| `tests/domain/test_agent_service_identity.py`（已有） | Ed25519 签发者/受众/主体/actor/scope/TTL 与高权限请求绑定；HS256、他钥签名与后台越权均拒绝 |
| `tests/domain/test_integration_key_rotation.py`、`tests/integration/test_integration_key_rotation.py`（已有） | 独立 `INTEGRATION_SECRETS_KEY` 的 v2 密文、旧行双向转换、幂等与无密钥拒绝；测试库验证落库行往返 |
