# Python MCP 只读数据服务（apps/api/mcp_main.py）

> **契约真源**：[`contracts/agent/v1/mcp-tools.yaml`](../contracts/agent/v1/mcp-tools.yaml)（由 `scripts/check_agent_contract_drift.py` 与 `scripts/generate_agent_contract.py` 协同检查零漂移）。

## 1. 部署与网络隔离（ADR-0004 / ADR-0007 / ADR-0010）

- 入口：`apps/api/mcp_main.py` (`create_app()`)，使用 `FastMCP(stateless_http=True, json_response=True)` 与 DNS rebinding 防护（`MCP_ALLOWED_HOSTS`）。
- 拓扑：`compose.yaml` 私有网 `mcp:31007`（不发布宿主机端口，仅通过 Compose 内网互访）。
- 鉴权中间件（`presentation/mcp/server.py` + `context.py`）：纯 ASGI 拦截，强制要求双重凭据 `Authorization: Bearer <user_jwt>` 与 `X-Agent-Service: <mcp:read EdDSA JWT>` 且主体 `sub` 严格匹配，拒绝 `user_id`/`athlete_id` 工具入参。

## 2. Phase 1 注册工具面（仅限 4 个只读工具）

| 工具名 | 实现模块 | 返回要点 |
|---|---|---|
| `get_athlete_snapshot` | `presentation/mcp/tools/snapshot.py` | `CoachContextResponse`、`scheduling_constraints`（`timezone`/`weekly_training_days`/`max_session_duration_min`/`long_run_day`）与 `algorithm_versions` |
| `query_workouts` | `presentation/mcp/tools/workouts.py` | 最多 90 天 / 50 条摘要、可选单活动 `activity_id`、`classification`、`source_refs` 与（单次或 `<= 3` 条时）`laps` 分段 |
| `query_sleep_recovery` | `presentation/mcp/tools/recovery.py` | 每日睡眠/HRV/静息心率/酸痛（缺失严格为 `null`）、7 日均值 `baseline_7d` 与每日偏差 `delta_vs_7d` |
| `get_active_plan` | `presentation/mcp/tools/plan.py` | `ActivePlanResponse`、当前最新 `revision_id` 与待确认 `pending_adjustments` |

> **写工具隔离**：`commit_plan_draft`（`write_class: plan`, `exposed_to_model: false`）在契约中显式禁止进入模型工具集与 Phase 1 MCP 服务器；`agent/src/generated/mcp-tools.ts` 与 `tool-gateway.ts` 提供双重阻断。
