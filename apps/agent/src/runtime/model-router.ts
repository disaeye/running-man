import { streamSimple as streamAnthropic } from "@earendil-works/pi-ai/api/anthropic-messages";
import { streamSimple as streamGemini } from "@earendil-works/pi-ai/api/google-generative-ai";
import { streamSimple as streamOpenAI } from "@earendil-works/pi-ai/api/openai-completions";
import { typesafeSystemOneApi } from "@earendil-works/pi-ai/api/typesafe-system-one.lazy";
import type { Api, ClassifierModel, ClassifierContext, ClassifierResult, Model, SimpleStreamOptions, TranscriptContext } from "@earendil-works/pi-ai";
import type pg from "pg";
import { resolveBindingWithSecret } from "../store/models.js";
import type { ModelPurpose, ProviderProtocol, ResolvedModelBinding } from "../store/types.js";
import { resolveBindingCostRates } from "./model-cost.js";
import type { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";

const DEFAULT_BASE_URLS: Record<ProviderProtocol, string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
  gemini: "https://generativelanguage.googleapis.com",
};

const PROTOCOL_API: Record<ProviderProtocol, Api> = {
  openai: "openai-completions",
  anthropic: "anthropic-messages",
  gemini: "google-generative-ai",
};

export const REASONING_MODEL_RE = /(?:^|[/._-])(o1|o3|o4|reasoner|thinking|r1)(?:$|[/._-])|claude-(?:3\.7|4)|gemini-(?:2\.5|3)/i;

/**
 * Only native System One classifier endpoints speak the `/systemone` wire
 * protocol (TypeSafe native or OpenRouter `*decider*` / `pplx-decider*` models).
 * Ordinary chat LLMs bound to the `decision` slot must use JSON chat prompts.
 */
export function isNativeSystemOneModel(modelId: string): boolean {
  return /(?:^|[/_.:-])(?:pplx-)?decider(?:$|[/_.:-])|system-?one|typesafe/i.test(modelId.trim());
}

export interface RoutedChatModel {
  readonly binding: ResolvedModelBinding;
  readonly model: Model<Api>;
  readonly routeKind: "chat_primary" | "chat_fast" | "decision";
}

export function bindingToPiModel(binding: ResolvedModelBinding): Model<Api> {
  return {
    id: binding.model_id,
    name: `${binding.provider_name}/${binding.model_id}`,
    api: PROTOCOL_API[binding.protocol],
    provider: binding.provider_name,
    baseUrl: binding.base_url || DEFAULT_BASE_URLS[binding.protocol],
    reasoning: REASONING_MODEL_RE.test(binding.model_id),
    input: ["text"],
    cost: resolveBindingCostRates(binding),
    contextWindow: 128_000,
    maxTokens: 4096,
  };
}

export type DecisionClassifierModel = ClassifierModel<"typesafe-system-one">;

export function bindingToClassifierModel(binding: ResolvedModelBinding): DecisionClassifierModel {
  return {
    id: binding.model_id,
    name: `${binding.provider_name}/${binding.model_id}`,
    api: "typesafe-system-one",
    provider: binding.provider_name,
    baseUrl: binding.base_url || DEFAULT_BASE_URLS[binding.protocol],
    type: "classifier",
    input: ["text"],
    cost: resolveBindingCostRates(binding),
    contextWindow: 262_144,
  };
}

export async function classifyDecision(
  binding: ResolvedModelBinding,
  context: ClassifierContext,
  options?: Parameters<ReturnType<typeof typesafeSystemOneApi>["classify"]>[2],
): Promise<ClassifierResult> {
  return typesafeSystemOneApi().classify(bindingToClassifierModel(binding), context, {
    ...options,
    apiKey: binding.api_key,
  });
}

export function createProtocolStreamFn(): (
  model: Model<Api>,
  context: TranscriptContext,
  options?: SimpleStreamOptions,
) => AssistantMessageEventStream {
  return (model, context, options) => {
    if (model.api === "anthropic-messages") {
      return streamAnthropic(model as Model<"anthropic-messages">, context, options);
    }
    if (model.api === "google-generative-ai") {
      return streamGemini(model as Model<"google-generative-ai">, context, options);
    }
    return streamOpenAI(model as Model<"openai-completions">, context, options);
  };
}

export class ModelRouterCache {
  private readonly cache = new Map<ModelPurpose, { expiresAt: number; value: ResolvedModelBinding | null }>();
  private readonly ttlMs: number;

  constructor(
    private readonly pool: pg.Pool,
    private readonly secretsKey: string,
    ttlMs = 15_000,
  ) {
    this.ttlMs = ttlMs;
  }

  invalidate(): void {
    this.cache.clear();
  }

  async resolvePurpose(purpose: ModelPurpose): Promise<ResolvedModelBinding | null> {
    const now = Date.now();
    const cached = this.cache.get(purpose);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
    const fresh = await resolveBindingWithSecret(this.pool, this.secretsKey, purpose);
    this.cache.set(purpose, { expiresAt: now + this.ttlMs, value: fresh });
    return fresh;
  }

  async resolveChatRoute(preferFast: boolean): Promise<RoutedChatModel | null> {
    if (preferFast) {
      const fast = await this.resolvePurpose("chat_fast");
      if (fast) {
        return { binding: fast, model: bindingToPiModel(fast), routeKind: "chat_fast" };
      }
    }
    const primary = await this.resolvePurpose("chat_primary");
    if (primary) {
      return { binding: primary, model: bindingToPiModel(primary), routeKind: "chat_primary" };
    }
    const fallbackFast = await this.resolvePurpose("chat_fast");
    return fallbackFast ? { binding: fallbackFast, model: bindingToPiModel(fallbackFast), routeKind: "chat_fast" } : null;
  }

  async resolveDecisionRoute(opts?: { readonly fallbackToPrimary?: boolean }): Promise<RoutedChatModel | null> {
    const decision = await this.resolvePurpose("decision");
    if (decision) {
      return { binding: decision, model: bindingToPiModel(decision), routeKind: "decision" };
    }
    const fast = await this.resolvePurpose("chat_fast");
    if (fast) {
      return { binding: fast, model: bindingToPiModel(fast), routeKind: "chat_fast" };
    }
    if (opts?.fallbackToPrimary) {
      const primary = await this.resolvePurpose("chat_primary");
      if (primary) {
        return { binding: primary, model: bindingToPiModel(primary), routeKind: "chat_primary" };
      }
    }
    return null;
  }
}
