# Phase 1 Agent 验收与发布基线

> **状态**：Phase 1（1A / 1B / 1C）代码与门禁已落地；Phase 2–3（导入式 RAG、长期记忆、HITL 草案提交、`horizon_evaluator` 主动通知）待后续分期交付。

## 1. 四大核心发布门禁核验

| 门禁 | 覆盖实现 | 验证方式 |
|---|---|---|
| **ADR-0010 密钥隔离与鉴权** | `apps/api/src/application/auth/agent_tokens.py` + `apps/agent/src/gateway/auth.ts` + `INTEGRATION_SECRETS_KEY` 与 `JWT_SECRET` 强分离 | `test_agent_key_config.py`、`test_agent_service_identity.py`、`apps/agent/tests/auth.test.ts` |
| **医疗红线与 `review` 保守降级** | `contracts/agent/v1/guardrails.yaml` + `guardrails.ts` + `guardrail-reviewer.ts` | `evals/golden/redline.yaml`（20 条 100% 命中）+ `guardrails.test.ts`（含 `allow`/`degrade`/`uncertain`/超时/异常/不可用） |
| **SSE 契约与客户端校验** | `contracts/agent/v1/events.yaml` + `generate_agent_contract.py` + `shared/lib/sse.ts` + `useAgentChat.ts` | `agent-events.ts` Zod 校验、`assertApiVersion`、`Content-Type` 检查、同 `client_message_id` 断线重连重放 |
| **删号墓碑与反复活** | `tombstone.ts`（单事务写 `deleted_accounts` + 清空 `agent_runs`/`agent_messages`/`agent_sessions`/`inbound_events`）+ `store/events.ts` 共享锁查墓碑 | `session-protocol.test.ts` |

## 2. 自动化门禁清单

- 静态与契约门：`make check`（涵盖 `lint-api` + `check_agent_contract_drift.py`、`lint-web`、`lint-agent`、`file-size`、`contracts` + `validate_skills.py`、`check-design`、`check-openapi`）
- 单元与集成：`make test-agent`（7 suites / 20 tests）、`make test-web`、`apps/api` MCP/Proxy/Domain `pytest`
- 发布清单：`python scripts/release_check.py`（输出 `events_yaml_sha256`、`mcp_tools_yaml_sha256`、`guardrails_yaml_sha256`、`agent_http_yaml_sha256`、`skills_index_sha256`）

## 3. PIM 无模型基线对照记录

- Phase 1 不改变现有 Python 日历/恢复/推荐确定性管线（`/api/v1/insights/coach-context`、`/api/v1/plan/active`）；无模型模式下 `FAKE_MODEL=1` 仅运行确定性工具快照读取验证协议连通性。
- Phase 1 涉及伤病诊断、临床康复处方或医学补剂剂量提问时，通过 `agent_base.md` 与 `workout_analysis.md` 执行 fail-closed 拒答（`kb_unavailable_refusal`）。
