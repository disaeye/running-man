import type { ModelCapability } from "./types.js";

export interface ModelsDevMatch {
  readonly provider_id: string;
  readonly provider_name: string;
  readonly model_id: string;
  readonly canonical_model_id: string;
  readonly display_name: string;
  readonly description: string;
  readonly context_length: number | null;
  readonly max_output_tokens: number | null;
  readonly input_modalities: ReadonlyArray<string>;
  readonly output_modalities: ReadonlyArray<string>;
  readonly reasoning: boolean | null;
  readonly tool_call: boolean | null;
  readonly input_cost_per_mtok: number | null;
  readonly output_cost_per_mtok: number | null;
  readonly cache_read_cost_per_mtok: number | null;
}

export interface ProviderModelEntry {
  readonly model_id: string;
  readonly display_name: string;
  readonly canonical_model_id: string;
  readonly source: "manual" | "models.dev";
  readonly context_length?: number | null | undefined;
  readonly max_output_tokens?: number | null | undefined;
  readonly input_modalities?: ReadonlyArray<string> | undefined;
  readonly output_modalities?: ReadonlyArray<string> | undefined;
  readonly reasoning?: boolean | null | undefined;
  readonly tool_call?: boolean | null | undefined;
  readonly input_cost_per_mtok?: number | null | undefined;
  readonly output_cost_per_mtok?: number | null | undefined;
  readonly cache_read_cost_per_mtok?: number | null | undefined;
  readonly capabilities: ReadonlyArray<ModelCapability>;
}
