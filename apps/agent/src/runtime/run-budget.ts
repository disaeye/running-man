import type { SkillBudget } from "../capabilities/skill-loader.js";
import { EXPOSED_MCP_TOOLS } from "../generated/mcp-tools.js";
import { estimateUsageCostUsd, resolveBindingCostRates } from "./model-cost.js";
import type { ProviderProtocol } from "../store/types.js";

export const ALWAYS_ON_TOOL_NAMES: ReadonlySet<string> = new Set(["load_skill", "search_sports_kb"]);

export class RunBudgetTracker {
  private turnsUsed = 0;
  private toolCallsUsed = 0;
  private inputTokens = 0;
  private outputTokens = 0;
  private cacheReadTokens = 0;
  private costUsd = 0;
  private readonly startedAtMs = Date.now();
  readonly invokedTools: string[] = [];
  private readonly limits: SkillBudget;
  private readonly initialAllowedTools: ReadonlySet<string> | null = null;
  private allowedTools: ReadonlySet<string> | null = null;

  constructor(limits: SkillBudget, initialAllowedTools?: ReadonlyArray<string>) {
    this.limits = { ...limits };
    if (initialAllowedTools !== undefined) {
      this.initialAllowedTools = new Set(initialAllowedTools);
      this.allowedTools = new Set(initialAllowedTools);
    }
  }

  setAllowedTools(tools: ReadonlyArray<string>): void {
    const requested = new Set(tools);
    const initial = this.initialAllowedTools;
    this.allowedTools = initial === null ? requested : new Set([...requested].filter((t) => initial.has(t)));
  }

  updateFromSkill(nextBudget: SkillBudget): void {
    Object.assign(this.limits, {
      maxTurns: Math.min(this.limits.maxTurns, nextBudget.maxTurns),
      maxToolCalls: Math.min(this.limits.maxToolCalls, nextBudget.maxToolCalls),
      maxSeconds: Math.min(this.limits.maxSeconds, nextBudget.maxSeconds),
      maxCostUsd: Math.min(this.limits.maxCostUsd, nextBudget.maxCostUsd),
    });
  }

  private checkToolAuthorization(toolName: string): { allowed: true } | { allowed: false; reason: string } {
    if (toolName === "load_skill") return { allowed: true };
    if (toolName === "create_plan_draft") {
      return this.allowedTools?.has("validate_plan_proposal")
        ? { allowed: true }
        : { allowed: false, reason: "当前技能未授权创建课表调整草案" };
    }
    if (ALWAYS_ON_TOOL_NAMES.has(toolName)) return { allowed: true };
    if (!EXPOSED_MCP_TOOLS.has(toolName)) return { allowed: false, reason: `工具 ${toolName} 未获白名单授权` };
    if (this.allowedTools !== null && !this.allowedTools.has(toolName)) {
      return { allowed: false, reason: `当前技能未授权调用工具 ${toolName}` };
    }
    return { allowed: true };
  }

  tryConsumeToolCall(toolName: string): { allowed: true } | { allowed: false; reason: string } {
    const auth = this.checkToolAuthorization(toolName);
    if (!auth.allowed) return auth;
    if (toolName === "load_skill") return { allowed: true };
    if (this.toolCallsUsed >= this.limits.maxToolCalls) {
      return { allowed: false, reason: `已达到单轮最大工具调用次数（${this.limits.maxToolCalls} 次）` };
    }
    this.toolCallsUsed += 1;
    this.invokedTools.push(toolName);
    return { allowed: true };
  }

  recordAssistantUsage(
    usage: { readonly input: number; readonly output: number; readonly cacheRead: number; readonly costTotal?: number },
    fallbackModel: {
      readonly protocol: ProviderProtocol;
      readonly modelId: string;
      readonly input_cost_per_mtok?: number | null | undefined;
      readonly output_cost_per_mtok?: number | null | undefined;
      readonly cache_read_cost_per_mtok?: number | null | undefined;
    },
  ): number {
    this.turnsUsed += 1;
    this.inputTokens += usage.input;
    this.outputTokens += usage.output;
    this.cacheReadTokens += usage.cacheRead;
    const providerCost = usage.costTotal && usage.costTotal > 0 ? usage.costTotal : 0;
    const rates = resolveBindingCostRates({
      protocol: fallbackModel.protocol,
      model_id: fallbackModel.modelId,
      input_cost_per_mtok: fallbackModel.input_cost_per_mtok ?? null,
      output_cost_per_mtok: fallbackModel.output_cost_per_mtok ?? null,
      cache_read_cost_per_mtok: fallbackModel.cache_read_cost_per_mtok ?? null,
    });
    const turnCost = providerCost > 0 ? providerCost : estimateUsageCostUsd(rates, usage);
    this.costUsd = Math.round((this.costUsd + turnCost) * 1_000_000) / 1_000_000;
    return turnCost;
  }

  elapsedSeconds(): number {
    return Math.max(0, Math.floor((Date.now() - this.startedAtMs) / 1000));
  }

  exceededReason(): string | null {
    if (this.turnsUsed >= this.limits.maxTurns) return "max_turns";
    if (this.toolCallsUsed >= this.limits.maxToolCalls && this.elapsedSeconds() >= this.limits.maxSeconds) return "max_tool_and_time";
    if (this.elapsedSeconds() >= this.limits.maxSeconds) return "max_seconds";
    if (this.costUsd >= this.limits.maxCostUsd) return "max_cost_usd";
    return null;
  }

  get callsUsed(): number {
    return this.toolCallsUsed;
  }

  get spentSummary(): {
    readonly turns: number;
    readonly toolCalls: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cacheReadTokens: number;
    readonly costUsd: number;
    readonly elapsedSeconds: number;
  } {
    return {
      turns: this.turnsUsed,
      toolCalls: this.toolCallsUsed,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      cacheReadTokens: this.cacheReadTokens,
      costUsd: this.costUsd,
      elapsedSeconds: this.elapsedSeconds(),
    };
  }

  toBudgetJson(): Record<string, unknown> {
    return { ...this.limits };
  }

  toSpentJson(): Record<string, unknown> {
    return {
      turns: this.turnsUsed,
      tool_calls: this.toolCallsUsed,
      seconds: this.elapsedSeconds(),
      cost_usd: this.costUsd,
    };
  }
}
