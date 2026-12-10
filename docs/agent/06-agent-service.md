# 06 · TS Agent 服务（apps/agent）：L1 网关、L2 会话与状态、L3 内核

> **[Phase 1–3 代码与测试已实现]** `apps/agent` 已按 Phase 1–3 规格落地（Node `http` + SSE、手写 SQL 迁移 `001`–`008`、双层护栏与 `chat_fast` 复核、多维预算、导入式 RAG、长期记忆、`PgJobQueue` 原子防重入与删号共享锁入队、HITL 草案对账、主动频控、每小时 Horizon 巡检、`SteeringBus` 与规则型抽样筛查）。`compose.yaml` 默认在 `agent-api` 内启用 `AGENT_INLINE_WORKER=1` 运行队列与周期调度；独立多副本部署可设 `AGENT_INLINE_WORKER=0` 并单独运行 `entries/worker.ts`。

API 以 `@earendil-works/pi-agent-core@1.8.0` 的真实类型为准（`dist/agent.d.ts`、`dist/types.d.ts`）。所有「Manager」在代码里用领域名词命名。

## 6.1 包与配置

| 依赖 | 用途 |
|---|---|
| `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`、`@earendil-works/pi-schema` | 内核与多模型接入（旧 `@mariozechner/*` 已弃用） |
| `@modelcontextprotocol/sdk` | Streamable HTTP 客户端 |
| `node:http`（Phase 1 实装） | HTTP + SSE 服务端（零冗余依赖；`fastify` 不再作为 Phase 1 前置） |
| `pg`、`scripts/migrate.ts`、`PgJobQueue`（Phase 1–3） | 手写参数化 SQL、纯 SQL 迁移（`001`–`008`）、PG `SKIP LOCKED` 队列（含 `dedupe_key` 唯一索引）与共享锁防复活入队 |
| `zod` | 启动环境配置（`entries/config.ts`）与入站负载校验（与 web 同库） |
| `@opentelemetry/api`、`@opentelemetry/sdk-node` + OTLP 导出器 | 标准埋点与导出（ADR-0003） |

- `tsconfig`：`strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`verbatimModuleSyntax`、`moduleResolution: bundler`、`target: ES2023`、`types: ["node"]`。
- 配置：`src/entries/config.ts` 用 Zod（`AgentEnvSchema`）解析并在启动时校验环境参数，**违规即 fail-fast 启动失败**：`DATABASE_URL`（compose 默认从 `${AGENT_DATABASE_URL}` 注入 `running_man_agent` 库，缺失即拒启动）、`MCP_URL`（必须为合法 `http(s)` URL，默认 `http://127.0.0.1:31007/mcp`）、非 `FAKE_MODEL=1` 时必需 `AGENT_SECRETS_KEY`（AES-256-GCM 加密供应商 API Key）与 `AGENT_EVENTS_SECRET`（HMAC-SHA256 验签），以及按 [ADR-0010](../adr/0010-service-token-key-isolation.md) 成对配置的 `AGENT_SIGNING_KID`/`AGENT_SIGNING_PUBLIC_KEY` 与 `AGENT_ADMIN_SIGNING_KID`/`AGENT_ADMIN_SIGNING_PUBLIC_KEY`（单边缺失或公钥畸形立即启动失败）。模型供应商、每百万 Token 单价、路由绑定与运行预算/覆写存 `agent_model_providers` / `agent_model_bindings` / `agent_runtime_config` 表并由 `/console/agent` 动态管理（D6 补记）。

## 6.2 L1 网关

### 鉴权（`gateway/auth.ts`）

不读 Cookie。FastAPI（ADR-0007）代理请求时附带经隔离鉴权的调用凭证与用户身份（现行 [ADR-0005](../adr/0005-identity-passthrough.md) 共享 HS256 与转发 `JWT_SECRET` 存在伪造及凭据解密混用漏洞，须按 [ADR-0010](../adr/0010-service-token-key-isolation.md) 改造并验收后方可用于生产）。`gateway/auth.ts` 强制校验：`sub`（UUID）、`iss`、`aud`（精确等于 `agent-api`）、`act.sub`（精确等于 `api-server`）、`scope`（精确词表 `agent:chat` / `agent:draft:confirm` / `agent:profile:write` / `agent:admin:read` / `agent:admin:write`，禁止通配）、`type`、`iat`/`exp`（≤10 分钟）及高危路由 `jti`。写入请求上下文 `RequestContext{ userId, scopes, requestId, channel }`。错误走与 Python 相同的错误信封（`error.code/message/request_id`），FastAPI 代理原样透传并加 `X-API-Version: 1`。

### 控制面管理端点（`gateway/admin.ts`）

- 路由前缀 `/v1/admin/*`（由 FastAPI `/api/v1/agent/admin/*` 校验 `AGENT_ADMIN_EMAILS` 后代理，强制校验 `agent:admin:read` / `agent:admin:write` 精确作用域）：
  - `GET/PUT/POST/DELETE /v1/admin/models`：管理 `openai` / `anthropic` / `gemini`（对话）与 `openai` 兼容 / `gemini`（嵌入）供应商与槽位绑定，支持连通性/维度校验（不回显明文密钥）。
  - `GET/PATCH /v1/admin/config`：热更新 `agent_runtime_config`（`AGENT_ENABLED` 总开关、预算上限、追加红线词条、Phase 3 频控）并发 `PG NOTIFY` 刷新缓存。
  - `GET /v1/admin/runs`、`/v1/admin/jobs`、`/v1/admin/evals`、`/v1/admin/knowledge/*`：运行轨迹、作业/死信重试、导入式知识库管理与在线召回调试。

### 双层护栏与保守降级（`gateway/guardrails.ts`）

```ts
export type GuardrailVerdict =
  | { action: "allow" }
  | { action: "short_circuit"; category: GuardrailCategory; response: string }
  | { action: "conservative_degrade"; category: GuardrailCategory; response: string };

export async function screen(text: string, deps: { fastModel?: FastReviewer }): Promise<GuardrailVerdict> {
  const hit = matchLexicon(text, LEXICON);            // 生成自 contracts/agent/v1/guardrails.yaml
  if (hit?.mode === "short_circuit") return { action: "short_circuit", ... };
  if (hit?.mode === "review") {
    if (!deps.fastModel) return { action: "conservative_degrade", ... }; // 不可用不得放行
    try {
      const verdict = await deps.fastModel(text);
      if (verdict.status === "allow") return { action: "allow" };
      return { action: verdict.status === "blocked" ? "short_circuit" : "conservative_degrade", ... };
    } catch {
      return { action: "conservative_degrade", ... }; // 超时/异常保守降级，绝不 fall-through 放行
    }
  }
  return { action: "allow" };
}
```

- 词典类别（`guardrails.yaml`）：`chest_pain`、`syncope`、`dyspnea`、`fracture_ligament`、`cardiac_symptom` 等；每类含中英词、`mode`、标准就医提示文案与保守降级文案。
- **边界声明**：`evals/golden/redline.yaml` 100% 命中仅证明已知测试样本无回归，**无法保证任意医疗/口语场景零漏报**。`review` 类复核器不可用、超时、报错或返回不确定结论时**不得放行**，须保守降级（提示暂停高强度并就医评估，且不进入排课/强度推荐）；须由独立审校样本定期评估漏报（FN）与误报（FP）率。
- 命中短路或保守降级时，直接以 SSE 返回固定安全文案 `text_delta` + `done`，并记 `guardrail_check` Span（只记类别与决策，不记原文）。

### SSE 适配器（`gateway/sse-adapter.ts`）

`agent.subscribe` 事件 → 强类型 SSE（由 `contracts/agent/v1/events.yaml` 同时生成 `apps/agent/src/generated/agent-events.ts` 与 `apps/web/shared/config/generated/agent-events.ts` Zod 契约）。单次推理实时流与重放共用预分配的 `assistantMessageId` 与标准 `{input, output, cache_read, cost}` 用量格式。`sourcingRequired` 的 Phase 2 RAG 引用支持校验将于 Phase 2A 知识库上线时接入。

| `AgentEvent` | SSE `event:` | `data:` 要点 |
|---|---|---|
| `message_update` 且 `type === "thinking_delta"` | **默认不发射** | 契约保留 `thinking_delta`（v1 兼容），适配器拦截丢弃；只通过 `tool_status` 展示阶段进度 |
| `message_update` 且 `type === "text_delta"` | `text_delta` | `message_id`、`delta`；**若当前为 `sourcingRequired` 轮次，须先缓冲并在输出前完成引用支持校验后再放行**（见 `06b` §6.5） |
| `tool_execution_start` | `tool_status` | `call_id`、`label`、`status: "running"`，省略 `duration_ms`（不透传原始参数） |
| `tool_execution_end` | `tool_status` | `call_id`、`label`、`status` 为 `done` 或 `error`、`duration_ms`（非负整数） |
| `tool_execution_end` 且 `result.details.uiCard` | `ui_card` | `call_id`、`card{kind, payload, source_refs}` |
| `tool_execution_end` 且 `result.details.draft` | `hitl_request` | `call_id`、`draft_id`、`scope`、`diff`、`expires_at`、`actions["approve","reject"]` |
| HITL 裁决完成 | `hitl_resolved` | `draft_id`、`status`、`revision_id`（仅 `applied` 为 UUID；`rejected`/`expired` 省略该字段） |
| `message_end` 且 `stopReason ∈ {error, aborted}` | `error` | `message_id`、`code`（五类）、`message`、`request_id` |
| `agent_end` 后已完成终态持久化 | `done` | `usage{input, output, cache_read, cost}`、`message_ids` |

- 响应头：`Content-Type: text/event-stream`、`Cache-Control: no-store`、`X-Accel-Buffering: no`（经 FastAPI 代理与 openresty 时禁缓冲）。
- 落库：`agent_end` 时在有效的 `lock_epoch` 校验下把新增消息写 `agent_messages`（`content_json` 给模型，`ui_card_json` 给 App），Phase 2 起再投递记忆抽取任务（需先校验无删号墓碑）。

### 可靠事实事件消费 vs 主动触达频控（`gateway/internal-events.ts` & `gateway/pacing.ts`）

```ts
export interface PacingPolicy { dailyCap: number; quietHours: [number, number]; minGapMinutes: number }
export async function consumeFactEvent(evt: InboundEvent): Promise<"applied" | "duplicate">   // Phase 1/2 必达，绝不丢弃
export async function admitProactiveOutreach(evt: InboundEvent): Promise<"enqueue" | "drop">  // Phase 3 触达频控
```

- **职责严格分离**：所有 `/internal/events` 入站事件先按 `event_id` 幂等落库 `inbound_events`（`account_deleted` 特殊：执行事务清除并写入墓碑、取消在途作业后再回 2xx ACK，不留存 PII）。
- **可靠事实消费（`internal-events.ts`，永不受静默时段或日上限丢弃）**：
  - **Phase 1**：消费 `account_deleted`（同步清除 + `deleted_accounts` 墓碑 + 取消在途作业/运行）。
  - **Phase 2（与 HITL 同阶段上线）**：消费 `plan_manually_changed`、`plan_adjustment_applied`、`plan_adjustment_rejected`、`plan_committed`，立即作废受影响待确认 `plan_drafts` 并对账 `committing` 状态。
- **主动触达频控（`pacing.ts`，Phase 3）**：仅决定是否触发 `proactive-coach` 向用户发主动消息；静默时段/达上限时丢弃的是**主动推送动作**，绝不丢弃上述状态/删除事实。

## 6.3 L2 会话与状态（详规见 [06c](06c-session-and-hitl-protocol.md)）

- **Fencing 租约与流重试协议（Phase 1）**：`agent_sessions` 使用 `lock_owner` + 单调 `lock_epoch BIGINT` + `lock_expires_at`，`acquire`/`renew`/`release` 与所有会话写操作均校验 `lock_epoch`（CAS），防止旧节点僵死后覆盖新节点或误释放租约；`POST /v1/chat` 先按 `(session_id, client_message_id)` 落盘用户消息与 `agent_runs` 再调用模型，断线重试或重放时在既有剩余预算与 `checkpoint_json` 上恢复，不重置预算且尊重 `replay: "never"`。
- **跨库 HITL 状态机与权威对账（Phase 2）**：`plan_drafts` 增设 `committing` 过渡态与不可变 `payload_sha256` 校验；`approve` 抢占 `pending -> committing` CAS 后若遇超时或崩溃，必须经 MCP `get_draft_commit_receipt`（及 `plan_committed` 事件）向 Python 查询权威回执并对账，`hitl-reconciler` 兜底修复滞留草稿，杜绝 `rejected`/`expired` 与已应用矛盾。
- **运行表（`agent_runs`）**：`agent_runs(run_id, session_id, user_id, client_message_id, lock_epoch, skill_name, skill_version, channel, status: accepted|running|awaiting_input|produced|blocked|failed|cancelled, budget_json, spent_json, checkpoint_json, started_at, ended_at)`；预算超限 → `finishTurn` 返回 `{ action: "end" }` 并记 `blocked`。
- **Steering**：`POST /v1/chat/steer` 校验归属 → `SteeringBus.publish` → 持有有效 `lock_epoch` 的节点调用 `agent.steer(msg)`（当前工具结束后注入，前端不承诺「立即中断」）。

## 6.4 L3 内核封装

### 上下文装配顺序（Prompt Cache 友好，`runtime/context-assembler.ts`）

| 顺序 | 内容 | 变更频率 | 落点 |
|---|---|---|---|
| 1 | 运动智能体规范 +（**Phase 1 静态默认风格；Phase 2 起注入 `user_preferences`，≤ 200 Token**） | 极低 | `initialState.systemPrompt`（前缀） |
| 2 | Skill 极简索引 | 随发布 | 系统消息 `sections.skills` |
| 3 | 历史压缩摘要 `summary_text`（Phase 2 起） | 每次压缩 | `transformContext` 注入的 system 段 |
| 4 | 最近对话原文（`convertToLlm` 过滤 `ui_card`/`hitl_request`，只留文本与裁剪后的工具结果） | 每轮 | 原 transcript |
| 5 | 本轮召回的情景记忆（**Phase 2 起**） + 已加载 Skill 正文 | 每轮 | `transformContext` 注入到最近用户消息之前 |

`convertToLlm` 契约：不得抛错，未知自定义消息类型一律过滤；Phase 1 严禁查询尚未建表的 `user_preferences` / `user_memories`。

### 模型路由（`runtime/model-router.ts`）

```ts
export async function forRequest(session: HydratedSession, req: PrepareRequestContext): Promise<AgentRequestUpdate> {
  const route = await resolveChatBinding(session.activeSkill ?? "chat"); // chat_fast | chat_strong | eval_judge
  return { model: req.model === route.model ? undefined : route.model, thinkingLevel: route.thinkingLevel };
}
```

路由与供应商配置来自 `agent_model_providers` + `agent_model_bindings`（短 TTL 缓存 + `PG NOTIFY` 热失效，支持 `DELETE /admin/models/bindings/{purpose}` 随时解绑）；提供商按 `capabilities` 区分 `chat` / `decision` / `embedding`（均支持 `openai` / `anthropic` / `gemini`，其中 `embedding` 不支持 `anthropic`），`resolveDecisionRoute()` 用于护栏复核、引用核验与记忆抽取等判定场景——配置了 `decision` 槽位即优先走 `decision`，未绑定或解绑时自动回退至 `chat_fast`；`prepareRequest` 按「当前 Skill」动态返回模型与思考等级。

### 工具网关（`runtime/tool-gateway.ts`）

```ts
export function installToolGateway(agent: Agent, deps: GatewayDeps): void {
  agent.beforeToolCall = async ({ toolCall, args }) => {
    const a = args as Record<string, unknown>;
    if ("user_id" in a || "athlete_id" in a) return { block: true, reason: "身份由系统注入，不可作为参数", terminate: true };
    if (PLAN_WRITE_TOOLS.has(toolCall.name)) return { block: true, reason: "课表只能以草稿形式修改", terminate: true };
    return undefined;                                           // 身份由 mcp-client 从 RequestContext 注入 Header
  };
  agent.afterToolCall = async ({ toolCall, result }) => {
    const trimmed = await trimToolResult(toolCall.name, result);   // Post-Hook：超长结果裁剪/摘要
    emitCardsFromDetails(trimmed.details);                          // ui_card / hitl_request 走 details，不进模型上下文
    return trimmed;
  };
}
```

- `PLAN_WRITE_TOOLS` 来自契约中 `write_class: plan` 的工具名；这些工具根本不注册到 `agent.state.tools`，Pre-Hook 是第二道防线。
- 工具的 `details` 是 UI 通道，`content` 是模型通道；`AgentTool.replay: "never"` 用于 `create_plan_draft`（重复执行会产生重复草稿）。

### 遥测（`runtime/telemetry.ts`，D3）

订阅同一事件流，产出物理设计 §7.1 的 Span：`guardrail_check`、`memory_retrieve`（条数、相似度）、`kb_rag_search`（过滤条件、Top-K 分数）、`skill_load`（名与版本）、`mcp_tool_call`（工具名、耗时、错误类别（不含入参））、`llm_generation`（模型、思考等级、缓存命中、Token、费用）。属性只含 `session_id`、脱敏 `user_id`、`skill_name`、`channel`、计数与 ID；正文与提示词不进入 Span。埋点只用 OTel API，导出器固定为 OTLP（`OTEL_EXPORTER_OTLP_ENDPOINT`，未配置则 no-op），不含厂商 SDK（ADR-0003）。
