import type { AgentOptions } from "@earendil-works/pi-agent-core";
import type { Api, Model } from "@earendil-works/pi-ai";
import { createFauxCore, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import type { RoutedChatModel } from "./model-router.js";

const FAUX_MODEL: Model<"openai-completions"> = {
  id: "faux-model",
  name: "faux-model",
  api: "openai-completions",
  provider: "faux",
  baseUrl: "https://example.invalid",
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128_000,
  maxTokens: 4096,
};

export const FAKE_CHAT_ROUTE: RoutedChatModel = {
  routeKind: "chat_primary",
  binding: {
    purpose: "chat_primary",
    provider_id: "faux",
    provider_name: "faux",
    protocol: "openai",
    base_url: "https://example.invalid",
    api_key: "faux-key",
    model_id: "faux-model",
    dimensions: null,
    input_cost_per_mtok: null,
    output_cost_per_mtok: null,
    cache_read_cost_per_mtok: null,
    enabled: true,
  },
  model: FAUX_MODEL,
};

export function createFauxRuntime(hasTools: boolean): { model: Model<Api>; streamFn: AgentOptions["streamFn"] } {
  const faux = createFauxCore({ provider: "faux", api: "openai-completions" });
  const firstStep = hasTools
    ? fauxAssistantMessage(fauxToolCall("get_athlete_snapshot", {}), { stopReason: "toolUse" })
    : fauxAssistantMessage("已完成当前状态的模拟检查（FAKE_MODEL=1）。");
  faux.setResponses(hasTools ? [firstStep, fauxAssistantMessage("已核对最新训练与恢复快照（FAKE_MODEL=1 模拟响应）。")] : [firstStep]);
  return { model: faux.getModel(), streamFn: faux.streamSimple };
}
