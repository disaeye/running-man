# Agent SSE 与入站领域事件契约

> **唯一真源**：[`contracts/agent/v1/events.yaml`](../contracts/agent/v1/events.yaml)（由 `scripts/generate_agent_contract.py` 同步生成 Python `domain/generated/agent_events.py` 与 TS/Web Zod 契约 `apps/agent/src/generated/agent-events.ts`、`apps/web/shared/config/generated/agent-events.ts`）。

## 1. outbound SSE 流（`POST /api/v1/agent/chat`）

| 事件名 | 载荷字段 | 说明 |
|---|---|---|
| `session` | `session_id` (uuid), `run_id` (uuid), `message_id` (uuid) | 首帧返回持久化会话与用户消息标识 |
| `thinking_delta` | `message_id`, `delta` | v1 兼容保留；`sse-adapter.ts` 默认拦截丢弃（Q18） |
| `tool_status` | `call_id`, `label`, `status` (`running`/`done`/`error`), `duration_ms?` | `running` 省略 `duration_ms`；`done`/`error` 必含非负整数 `duration_ms` |
| `ui_card` | `call_id`, `card` (`kind`: `readiness`/`workout_review`/`load_summary`/`sources`/...) | 结构化指标/图表卡片；未知 `kind` 降级通用卡 |
| `text_delta` | `message_id`, `delta` | 流式 `message_id` 与持久化助手消息 `id` 及重放严格一致 |
| `error` | `message_id`, `code`, `message`, `request_id` | 终态错误码（`MISSING`/`STALE`/`CONFLICT`/`FORBIDDEN`/`TRANSIENT`） |
| `done` | `usage` (`{input, output, cache_read, cost}`), `message_ids` | 回合终结帧 |

Web 消费端通过 `apps/web/shared/lib/sse.ts` (`streamAgentSsePost`) 校验 `X-API-Version: 1`、`Content-Type: text/event-stream` 与每帧 Zod Schema；未收到 `done` 中断时保留同一 `client_message_id` 供一键重放。

## 2. inbound 领域事件（`POST /internal/events`）

- 鉴权：HMAC-SHA256 (`X-Signature`) + 强制校验 `X-Event-Id` 请求头与 JSON 正文 `event_id` 一致（不一致返回 `400 event_id_mismatch`）。
- 防复活：所有入库写路径在事务内获取 `pg_advisory_xact_lock_shared(hashtextextended(subject_id, 0))` 并核验 `deleted_accounts`。
- `account_deleted`：在单事务内获取排他锁 → 写入 `deleted_accounts` → 删除 `agent_runs`/`agent_messages`/`agent_sessions`/`inbound_events`，不在 `inbound_events` 留存 PII。
