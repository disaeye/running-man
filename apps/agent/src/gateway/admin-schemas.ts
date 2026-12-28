import { normalizeContext } from "@earendil-works/pi-ai";
import { z } from "zod";
import { bindingToPiModel, classifyDecision, createProtocolStreamFn, isNativeSystemOneModel } from "../runtime/model-router.js";
import { StoreValidationError, type ResolvedModelBinding } from "../store/types.js";

export const AGENT_JOBS_CATALOG = [
  {
    key: "outbox_event_consumer",
    label: "领域事件出站消费者",
    mode: "event_driven",
    status: "active",
    description: "接收 Python 出站投递的训练/健康/计划事件，幂等入库 inbound_events。",
  },
  {
    key: "account_deleted_purge",
    label: "销户墓碑原子清理",
    mode: "synchronous_tx",
    status: "active",
    description: "收到 account_deleted 后在同一事务内写入 deleted_accounts 并清空该账户会话与运行记录。",
  },
  {
    key: "config_reload_listener",
    label: "模型与策略热重载监听",
    mode: "pg_notify",
    status: "active",
    description: "监听 PG NOTIFY agent_config_changed / agent_steering，实时刷新配置与跨节点纠偏。",
  },
  {
    key: "hitl-reconciler",
    label: "HITL 草案权威对账",
    mode: "scheduled",
    status: "active",
    description: "对账 committing 态课表草案并清理过期 pending 草案。",
  },
  {
    key: "horizon-evaluator",
    label: "时间窗口巡检作业",
    mode: "scheduled",
    status: "active",
    description: "每小时按运动员本地时区巡检漏练、未同步与赛前倒计时（CIM 第4类时间信号）。",
  },
  {
    key: "proactive-coach",
    label: "主动训练教练触达",
    mode: "event_driven",
    status: "active",
    description: "经 pacing 频控与静默时段校验后投递主动训练提醒（每日上限与最小间隔保护）。",
  },
  {
    key: "macro-planner",
    label: "长周期异步排课作业",
    mode: "on_demand",
    status: "active",
    description: "带时间/成本预算保护的多周课表物化校验，产成待确认 macro_cycle 草案。",
  },
  {
    key: "eval-sampler",
    label: "规则型抽样筛查作业",
    mode: "scheduled",
    status: "active",
    description: "每小时按运行元数据（工具调用、护栏终态、耗时）筛查低分样本入黄金候选队列，非模型裁判。",
  },
];

export const PHASE1_JOBS = AGENT_JOBS_CATALOG;

const ProviderModelSchema = z.object({
  model_id: z.string().trim().min(1).max(160),
  display_name: z.string().trim().min(1).max(160),
  canonical_model_id: z.string().trim().min(1).max(200),
  source: z.enum(["manual", "models.dev"]),
  context_length: z.number().int().positive().nullable().optional(),
  max_output_tokens: z.number().int().positive().nullable().optional(),
  input_modalities: z.array(z.string()).optional(),
  output_modalities: z.array(z.string()).optional(),
  reasoning: z.boolean().nullable().optional(),
  tool_call: z.boolean().nullable().optional(),
  input_cost_per_mtok: z.number().nonnegative().nullable().optional(),
  output_cost_per_mtok: z.number().nonnegative().nullable().optional(),
  cache_read_cost_per_mtok: z.number().nonnegative().nullable().optional(),
  capabilities: z.array(z.enum(["chat", "decision", "embedding"])).min(1),
});

export const ProviderInputSchema = z.object({
  name: z.string().min(1).max(80),
  protocol: z.enum(["openai", "anthropic", "gemini"]),
  base_url: z.string().max(300).default(""),
  api_key: z.string().max(400).optional(),
  capabilities: z.array(z.enum(["chat", "decision", "embedding"])).min(1),
  enabled: z.boolean().optional(),
  input_cost_per_mtok: z.number().nonnegative().max(1000).nullable().optional(),
  output_cost_per_mtok: z.number().nonnegative().max(1000).nullable().optional(),
  cache_read_cost_per_mtok: z.number().nonnegative().max(1000).nullable().optional(),
  // Omitted on partial edits (e.g. renaming provider) keeps stored catalog;
  // explicit [] clears it. Admin UI omits it unless catalog picker sends it.
  models: z.array(ProviderModelSchema).optional(),
});

export const BindingPurposeSchema = z.enum(["chat_primary", "chat_fast", "decision", "embedding"]);

export const BindingInputSchema = z.object({
  purpose: BindingPurposeSchema,
  provider_id: z.uuid(),
  model_id: z.string().min(1).max(120),
  dimensions: z.number().int().positive().nullable().optional(),
  enabled: z.boolean().optional(),
});

export const SkillBudgetOverrideSchema = z.object({
  maxTurns: z.number().int().min(1).max(6).optional(),
  maxToolCalls: z.number().int().min(1).max(10).optional(),
  maxSeconds: z.number().int().min(1).max(120).optional(),
  maxCostUsd: z.number().positive().max(0.3).optional(),
});

export const PacingPatchSchema = z.object({
  daily_cap: z.number().int().min(1).max(10).optional(),
  quiet_hours: z.tuple([z.number().int().min(0).max(23), z.number().int().min(0).max(23)]).optional(),
  min_gap_minutes: z.number().int().min(1).max(1440).optional(),
  enabled_events: z.record(z.string().min(1), z.boolean()).optional(),
});

export const ConfigPatchSchema = z.object({
  agent_enabled: z.boolean().optional(),
  default_daily_budget_tokens: z.number().int().min(1000).optional(),
  daily_cost_cap_usd: z.number().positive().max(500).optional(),
  max_tool_calls_per_turn: z.number().int().min(1).max(20).optional(),
  q12_daily_window_days: z.number().int().min(1).max(90).optional(),
  custom_redline_terms: z.array(z.string().max(80)).optional(),
  budgets_json: z.record(z.string().min(1).max(60), SkillBudgetOverrideSchema).optional(),
  pacing_json: PacingPatchSchema.optional(),
  updated_by_email: z.string().max(120).optional(),
});

export const TestProviderSchema = z.object({
  purpose: z.enum(["chat", "decision", "embedding"]).default("chat"),
  model_id: z.string().min(1).max(120),
  dimensions: z.number().int().positive().optional(),
});

export function parseAdminBody<T>(schema: z.ZodType<T>, rawBody: Buffer): T {
  let json: unknown;
  try {
    json = rawBody.length > 0 ? (JSON.parse(rawBody.toString("utf-8")) as unknown) : {};
  } catch {
    throw new StoreValidationError("Malformed JSON request body");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new StoreValidationError(parsed.error.issues[0]?.message ?? "Invalid payload");
  }
  return parsed.data;
}

export function parseIntQuery(query: URLSearchParams, name: string, fallback: number): number {
  const raw = query.get(name);
  const parsed = raw ? Number.parseInt(raw, 10) : fallback;
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 100) : fallback;
}

export async function probeDecisionBinding(binding: ResolvedModelBinding, fetchFn?: typeof fetch): Promise<Record<string, unknown>> {
  if (!isNativeSystemOneModel(binding.model_id)) {
    const chatProbe = await probeChatBinding(binding, fetchFn);
    return {
      ...chatProbe,
      detail: `决策对话模型连通测试通过：${binding.model_id}（${chatProbe.latencyMs}ms，护栏/核验将使用 JSON 对话协议）`,
    };
  }
  const started = Date.now();
  const result = await classifyDecision(binding, {
    state: { number: 2 },
    questions: {
      even: { type: "bool", instructions: "Is the number even?", criteria: { true: "Even", false: "Odd" } },
    },
  }, { signal: AbortSignal.timeout(8000), maxRetries: 0, ...(fetchFn ? { fetch: fetchFn } : {}) });
  const answer = result.answers["even"];
  if (result.stopReason !== "stop" || answer?.type !== "bool") {
    throw new StoreValidationError("决策连通性测试失败：请检查网关 /systemone 路由、密钥及模型 ID。");
  }
  return { ok: true, latencyMs: Date.now() - started, detail: `System One 连通性测试通过：${binding.model_id}` };
}

export interface ChatProbeResult {
  readonly ok: true;
  readonly latencyMs: number;
  readonly detail: string;
}

export async function probeChatBinding(binding: ResolvedModelBinding, fetchFn?: typeof fetch): Promise<ChatProbeResult> {
  const started = Date.now();
  const model = bindingToPiModel(binding);
  const stream = createProtocolStreamFn()(
    model,
    normalizeContext({ messages: [{ role: "user", content: "ping", timestamp: started }] }),
    { apiKey: binding.api_key, maxTokens: 64, signal: AbortSignal.timeout(8000), ...(fetchFn ? { fetch: fetchFn } : {}) },
  );
  const msg = await stream.result();
  if (msg.stopReason === "error") {
    throw new StoreValidationError(msg.errorMessage ?? "Chat connectivity test failed");
  }
  return { ok: true, latencyMs: Date.now() - started, detail: `Verified ${binding.protocol}/${binding.model_id}` };
}
