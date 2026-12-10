import type { ProviderProtocol } from "../store/types.js";

/** USD price per 1M tokens for Pi Model cost metadata and fallback accounting. */
export interface ModelCostRates {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

const KNOWN_RATE_RULES: ReadonlyArray<{ readonly pattern: RegExp; readonly rates: ModelCostRates }> = [
  { pattern: /gpt-4o-mini|gpt-4\.1-mini|gpt-5-mini/i, rates: { input: 0.15, output: 0.6, cacheRead: 0.075, cacheWrite: 0 } },
  { pattern: /gpt-4o|gpt-4\.1|gpt-5/i, rates: { input: 2.5, output: 10, cacheRead: 1.25, cacheWrite: 0 } },
  { pattern: /o3|o4-mini/i, rates: { input: 1.1, output: 4.4, cacheRead: 0.275, cacheWrite: 0 } },
  { pattern: /claude-.*haiku/i, rates: { input: 0.8, output: 4, cacheRead: 0.08, cacheWrite: 1 } },
  { pattern: /claude-.*(sonnet|opus)/i, rates: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } },
  { pattern: /gemini-.*flash/i, rates: { input: 0.15, output: 0.6, cacheRead: 0.0375, cacheWrite: 0 } },
  { pattern: /gemini-.*pro/i, rates: { input: 1.25, output: 10, cacheRead: 0.3125, cacheWrite: 0 } },
  { pattern: /deepseek/i, rates: { input: 0.27, output: 1.1, cacheRead: 0.07, cacheWrite: 0 } },
];

const PROTOCOL_DEFAULT_RATES: Record<ProviderProtocol, ModelCostRates> = {
  openai: { input: 0.5, output: 1.5, cacheRead: 0.25, cacheWrite: 0 },
  anthropic: { input: 1.0, output: 5.0, cacheRead: 0.1, cacheWrite: 1.25 },
  gemini: { input: 0.2, output: 0.8, cacheRead: 0.05, cacheWrite: 0 },
};

export interface BindingCostSource {
  readonly protocol: ProviderProtocol;
  readonly model_id: string;
  readonly input_cost_per_mtok?: number | null;
  readonly output_cost_per_mtok?: number | null;
  readonly cache_read_cost_per_mtok?: number | null;
}

export function resolveModelCostRates(protocol: ProviderProtocol, modelId: string): ModelCostRates {
  if (modelId === "faux-model") {
    return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  }
  const matched = KNOWN_RATE_RULES.find((rule) => rule.pattern.test(modelId));
  return matched ? matched.rates : PROTOCOL_DEFAULT_RATES[protocol];
}

/** Prefer DB-configured provider pricing and fall back per-field to static rate table. */
export function resolveBindingCostRates(binding: BindingCostSource): ModelCostRates {
  const fallback = resolveModelCostRates(binding.protocol, binding.model_id);
  return {
    input: binding.input_cost_per_mtok ?? fallback.input,
    output: binding.output_cost_per_mtok ?? fallback.output,
    cacheRead: binding.cache_read_cost_per_mtok ?? fallback.cacheRead,
    cacheWrite: fallback.cacheWrite,
  };
}

export function estimateUsageCostUsd(
  rates: ModelCostRates,
  usage: { readonly input: number; readonly output: number; readonly cacheRead: number },
): number {
  const raw =
    (usage.input * rates.input +
      usage.output * rates.output +
      usage.cacheRead * rates.cacheRead) /
    1_000_000;
  return Math.round(raw * 1_000_000) / 1_000_000;
}
