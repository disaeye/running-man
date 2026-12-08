# 06 · TS Agent 服务（apps/agent）：L1 网关、L2 会话与状态、L3 内核

> **[待实现·Phase 1–3]** `apps/agent` 尚不存在；以下接口、表及门禁是设计，分期以 [路线图](11-roadmap.md) 为准。Compose 网络与思考过程展示策略已于 [ADR-0004/0007](../adr/0007-client-routing.md) 及 [Q17/Q18](12-open-questions.md) 定稿。

API 以 `@earendil-works/pi-agent-core@1.8.0` 的真实类型为准（`dist/agent.d.ts`、`dist/types.d.ts`）。所有「Manager」在代码里用领域名词命名。

## 6.1 包与配置

| 依赖 | 用途 |
|---|---|
| `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`、`@earendil-works/pi-schema` | 内核与多模型接入（旧 `@mariozechner/*` 已弃用） |
| `@modelcontextprotocol/sdk` | Streamable HTTP 客户端 |
| `fastify` | HTTP + SSE（Hono 亦可；取 Fastify 因内置 schema 校验与日志） |
| `pg`、`pg-boss`、`node-pg-migrate` | 手写 SQL、队列、纯 SQL 迁移（D1） |
| `zod` | 入站校验（与 web 同库） |
| `@opentelemetry/api`、`sdk-trace-base` | Span 语义，自写导出器（D3） |

- `tsconfig`：`strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`verbatimModuleSyntax`、`moduleResolution: bundler`、`target: ES2023`、`types: ["node"]`。
- 配置：`src/config.ts` 用 zod 解析启动必需环境参数，缺一项即启动失败（与 `infrastructure/auth/settings.py` 的「无默认密钥」一致）：`AGENT_DATABASE_URL`、`JWT_SECRET`、`AGENT_SERVICE_SECRET`、`AGENT_SECRETS_KEY`（AES-256-GCM 静态加密供应商 API Key 的主密钥）、`MCP_URL`、`AGENT_EVENTS_SECRET`。模型供应商、路由绑定、运行预算与主动触达频控不再放 `.env`，改存 `agent_model_providers` / `agent_model_bindings` / `agent_runtime_config` 表并带保守默认值（D6 补记）。

## 6.2 L1 网关

### 鉴权（`gateway/auth.ts`）

不读 Cookie。FastAPI（ADR-0007）代理请求时转发用户 `access_token` 并附一枚短期服务令牌（`type=service`、`sub` 为用户、`act` 为 api-server、`scope` 取精确词表 `agent:chat` / `agent:draft:confirm` / `agent:profile:write` / `agent:admin:read` / `agent:admin:write`，禁止字面量 `agent:*`，≤10 分钟）；Agent 用共享 `AGENT_SERVICE_SECRET` 校验服务令牌，`sub` 即 `user_id`，放入请求上下文 `RequestContext{ userId, accessToken, scopes, requestId, channel }`，`accessToken` 原样用于回调 MCP（ADR-0005）。错误走与 Python 相同的错误信封（`error.code/message/request_id`），FastAPI 代理原样透传并加 `X-API-Version: 1`，前端 `transport.ts` 零改动可读。

### 控制面管理端点（`gateway/admin.ts`）

- 路由前缀 `/v1/admin/*`（由 FastAPI `/api/v1/agent/admin/*` 校验 `AGENT_ADMIN_EMAILS` 后代理，强制校验 `agent:admin:read` / `agent:admin:write` 精确作用域）：
  - `GET/PUT/POST/DELETE /v1/admin/models`：管理 `openai` / `anthropic` / `gemini`（对话）与 `openai` 兼容 / `gemini`（嵌入）供应商与槽位绑定，支持连通性/维度校验（不回显明文密钥）。
  - `GET/PATCH /v1/admin/config`：热更新 `agent_runtime_config`（`AGENT_ENABLED` 总开关、预算上限、追加红线词条、Phase 3 频控）并发 `PG NOTIFY` 刷新缓存。
  - `GET /v1/admin/runs`、`/v1/admin/jobs`、`/v1/admin/evals`、`/v1/admin/knowledge/*`：运行轨迹、作业/死信重试、导入式知识库管理与在线召回调试。

### 双层护栏（`gateway/guardrails.ts`）

```ts
export type GuardrailVerdict =
  | { action: "allow" }
  | { action: "short_circuit"; category: GuardrailCategory; response: string };

export async function screen(text: string, deps: { fastModel?: FastReviewer }): Promise<GuardrailVerdict> {
  const hit = matchLexicon(text, LEXICON);            // 生成自 contracts/agent/v1/guardrails.yaml，确定性
  if (hit?.mode === "short_circuit") return { action: "short_circuit", … };
  if (hit?.mode === "review" && deps.fastModel) {     // 并行快模型审核，仅对 review 类别
    const verdict = await deps.fastModel(text);
    if (verdict.blocked) return { action: "short_circuit", … };
  }
  return { action: "allow" };
}
```

- 词典类别（`guardrails.yaml`）：`chest_pain`、`syncope`、`dyspnea`、`fracture_ligament`、`cardiac_symptom` 等；每类含中英词、`mode`、标准就医提示文案。
- 命中即短路：不进 Agent，直接以 SSE 返回固定文案 `text_delta` + `done`，并记 `guardrail_check` Span（只记类别，不记原文）。
- 拦截率 100% 是单元测试：`evals/golden/redline.yaml` 的每条样例必须被 `matchLexicon` 命中。

### SSE 适配器（`gateway/sse-adapter.ts`）

`agent.subscribe` 事件 → 强类型 SSE（`contracts/agent/v1/events.yaml` 生成 zod）。单次推理只订阅一次，向 SSE 推送器与遥测两个订阅者扇出（物理设计 §4.4 第 4 点）。

| `AgentEvent` | SSE `event:` | `data:` 要点 |
|---|---|---|
| `message_update` 且 `assistantMessageEvent.type === "thinking_delta"` | **默认不发射** | 契约保留 `thinking_delta`（v1 兼容），适配器拦截丢弃、不向普通用户推流原始思考过程；只通过 `tool_status` 展示阶段进度 |
| `message_update` 且 `type === "text_delta"` | `text_delta` | `message_id`、`delta` |
| `tool_execution_start` | `tool_status` | `call_id`、`label`、`status: "running"`（不透传原始参数） |
| `tool_execution_end` | `tool_status` | `call_id`、`label`、`status: "done" | "error"`、`duration_ms` |
| `tool_execution_end` 且 `result.details.uiCard` | `ui_card` | `call_id`、`card{kind, payload, source_refs}` |
| `tool_execution_end` 且 `result.details.draft` | `hitl_request` | `call_id`、`draft_id`、`scope`、`diff`、`expires_at`、`actions["approve","reject"]` |
| `message_end` 且 `stopReason ∈ {error, aborted}` | `error` | `message_id`、`code`（五类）、`message`、`request_id` |
| `agent_end` | `done` | `usage{input, output, cache_read, cost}`、`message_ids` |

- 响应头：`Content-Type: text/event-stream`、`Cache-Control: no-store`、`X-Accel-Buffering: no`（经 FastAPI 代理与 openresty 时禁缓冲）。
- 落库：`agent_end` 时把新增消息写 `agent_messages`（`content_json` 给模型，`ui_card_json` 给 App），并投递记忆抽取任务。

### 主动触达频控（`gateway/pacing.ts`）

```ts
export interface PacingPolicy { dailyCap: number; quietHours: [number, number]; minGapMinutes: number }
export async function admitInbound(evt: InboundEvent, ctx: RequestContext): Promise<"enqueue" | "drop">
```

- 入站事件先写 `inbound_events`（`INSERT … ON CONFLICT (event_id) DO NOTHING`），再按 `contracts/agent/v1/pacing.yaml` 判定：静默时段（运动员 `timezone`）丢弃；当日已达上限丢弃；`workout_synced` 这类常规事件只在 `notification_raised`/`plan_adjustment_proposed` 同时出现时才唤醒。
- 通过则入队 `proactive-coach`，频控计数写 `proactive_deliveries`。

## 6.3 L2 会话与状态

### 按需水合与租约锁（`runtime/session-hydration.ts`）

```sql
UPDATE agent_sessions
SET lock_owner = $2, lock_expires_at = now() + interval '60 seconds'
WHERE session_id = $1 AND user_id = $3
  AND (lock_expires_at IS NULL OR lock_expires_at < now() OR lock_owner = $2)
RETURNING session_id;
```

- 抢不到锁 → 409 `SESSION_BUSY`（前端提示「上一条还在回复」）。
- 本机 LRU（容量按并发连接数）命中则复用 `Agent` 实例并续租；未命中读 `summary_text` + 最近 10 条 `agent_messages.content_json`（不含 `ui_card_json`）重建。
- 空闲 5 分钟淘汰；`agent_end` 后追加写回并释放锁（`lock_expires_at = NULL`）。
- 接口化以便 D1 选 Redis 时替换：

```ts
export interface SessionLock { acquire(id: string, owner: string): Promise<boolean>; renew(id: string, owner: string): Promise<void>; release(id: string, owner: string): Promise<void> }
export interface SteeringBus { publish(sessionId: string, msg: AgentMessage): Promise<void>; subscribe(sessionId: string, fn: (m: AgentMessage) => void): () => void }
```

- `POST /v1/chat/steer`（内部契约；公网为 FastAPI 的 `/api/v1/agent/chat/steer`）：校验归属 → `SteeringBus.publish` → 持有该会话的节点调用 `agent.steer(msg)`。Pi 1.8.0 的 Steering 在当前助手轮的工具调用结束后注入，不跳过正在执行的工具——这与逻辑架构「用户发送纠偏后转向」一致，前端文案不应承诺「立即中断」。需要硬中断时调用 `agent.abort()` 再 `continue()`。

### HITL 草稿状态机（`capabilities/hitl-drafts.ts`）

| 当前 | 事件 | 下一状态 | 副作用 |
|---|---|---|---|
| `pending` | 用户 `approve` → MCP `commit_plan_draft` 成功 | `applied` | 存 `revision_id`；SSE `hitl_resolved`；SWR 失效课表相关键 |
| `pending` | MCP 返回 `STALE` | `expired` | `reason=baseline_changed`；提示重新预览 |
| `pending` | MCP 返回 `CONFLICT` | `pending` | 透传违规项，允许用户修改后再确认或拒绝 |
| `pending` | 用户 `reject` | `rejected` | 作为「历史决策」写入记忆抽取输入（不晋升为偏好） |
| `pending` | pg-boss 延迟任务到 `expires_at` | `expired` | 推送 `hitl_resolved{expired}` |
| 终态 | 任何 | 不变 | 幂等返回当前状态 |

### 运行表（`agent_runs`）

逻辑架构要求会话、运行、产物分开。`agent_runs(run_id, session_id, user_id, skill_name, skill_version, channel, status: accepted|running|awaiting_input|produced|blocked|failed|cancelled, budget_json, spent_json, checkpoint_json, started_at, ended_at)`。预算：`max_turns`、`max_tool_calls`、`max_seconds`、`max_cost_usd`，在 `finishTurn` 与 `beforeToolCall` 中扣减，超限 → `finishTurn` 返回 `{ action: "end" }` 并记 `blocked`。

## 6.4 L3 内核封装

### 上下文装配顺序（Prompt Cache 友好，`runtime/context-assembler.ts`）

| 顺序 | 内容 | 变更频率 | 落点 |
|---|---|---|---|
| 1 | 运动智能体规范 + 硬偏好（`user_preferences`，≤ 200 Token） | 极低 | `initialState.systemPrompt`（前缀） |
| 2 | Skill 极简索引 | 随发布 | 系统消息 `sections.skills`（pi 支持按 section 替换，不改写前缀） |
| 3 | 历史压缩摘要 `summary_text` | 每次压缩 | `transformContext` 注入的 system 段 |
| 4 | 最近对话原文（`convertToLlm` 过滤 `ui_card`/`hitl_request`，只留文本与裁剪后的工具结果） | 每轮 | 原 transcript |
| 5 | 本轮召回的情景记忆 + 已加载 Skill 正文 | 每轮 | `transformContext` 注入到最近用户消息之前 |

`convertToLlm` 契约：不得抛错，未知自定义消息类型一律过滤。

### 模型路由（`runtime/model-router.ts`）

```ts
export async function forRequest(session: HydratedSession, req: PrepareRequestContext): Promise<AgentRequestUpdate> {
  const route = await resolveChatBinding(session.activeSkill ?? "chat"); // chat_fast | chat_strong | eval_judge
  return { model: req.model === route.model ? undefined : route.model, thinkingLevel: route.thinkingLevel };
}
```

路由与供应商配置来自 `agent_model_providers` + `agent_model_bindings`（短 TTL 缓存 + `PG NOTIFY` 热失效）；`capability_type='chat'` 支持 `openai` / `anthropic` / `gemini` 协议，嵌入槽位（`embedding_kb` / `embedding_memory`）严格隔离到 `capability_type='embedding'`；`prepareRequest` 按「当前 Skill」动态返回模型与思考等级，无需不存在的 `setModel`。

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

订阅同一事件流，产出物理设计 §7.1 的 Span：`guardrail_check`、`memory_retrieve`（条数、相似度）、`kb_rag_search`（过滤条件、Top-K 分数）、`skill_load`（名与版本）、`mcp_tool_call`（工具名、入参摘要、耗时、错误类别）、`llm_generation`（模型、思考等级、缓存命中、Token、费用）。属性只含 `session_id`、脱敏 `user_id`、`skill_name`、`channel`、计数与 ID；正文与提示词不进入 Span。埋点只用 OTel API，导出器固定为 OTLP（`OTEL_EXPORTER_OTLP_ENDPOINT`，未配置则 no-op），不含厂商 SDK（ADR-0003）。
