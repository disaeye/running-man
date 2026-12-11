import { decryptSecret, encryptSecret, maskSecret } from "./crypto.js";
import {
  INSERT_PROVIDER_SQL,
  PROVIDER_COLUMNS,
  PROVIDER_SECRET_SQL,
  RESOLVE_BINDING_SQL,
  UPDATE_PROVIDER_SQL,
  UPSERT_BINDING_SQL,
} from "./models-sql.js";
import { notifyConfigChanged, type QueryExecutor } from "./pg.js";
import type { ModelsDevMatch } from "../capabilities/models-dev.js";
import {
  StoreConflictError,
  StoreNotFoundError,
  StoreValidationError,
  type ModelBindingRecord,
  type ModelCapability,
  type ModelPurpose,
  type ProviderProtocol,
  type ProviderModelEntry,
  type PublicProviderSummary,
  type ResolvedModelBinding,
} from "./types.js";

export interface UpsertProviderInput {
  readonly id?: string | undefined;
  readonly name: string;
  readonly protocol: ProviderProtocol;
  readonly base_url: string;
  readonly api_key?: string | undefined;
  readonly capabilities: ReadonlyArray<ModelCapability>;
  readonly enabled?: boolean | undefined;
  readonly input_cost_per_mtok?: number | null | undefined;
  readonly output_cost_per_mtok?: number | null | undefined;
  readonly cache_read_cost_per_mtok?: number | null | undefined;
  readonly models?: ReadonlyArray<ProviderModelEntry> | undefined;
}

export interface UpsertBindingInput {
  readonly purpose: ModelPurpose;
  readonly provider_id: string;
  readonly model_id: string;
  readonly dimensions?: number | null | undefined;
  readonly enabled?: boolean | undefined;
}

function normalizeCapabilities(
  protocol: ProviderProtocol,
  caps: ReadonlyArray<ModelCapability>,
): ModelCapability[] {
  const unique = [...new Set(caps)];
  if (unique.length === 0) {
    throw new StoreValidationError("Provider must declare at least one capability");
  }
  if (protocol === "anthropic" && unique.includes("embedding")) {
    throw new StoreValidationError("Anthropic protocol does not support embedding models");
  }
  return unique;
}

export async function listProviders(db: QueryExecutor): Promise<ReadonlyArray<PublicProviderSummary>> {
  const res = await db.query<PublicProviderSummary>(
    `SELECT ${PROVIDER_COLUMNS} FROM agent_model_providers ORDER BY name ASC`,
  );
  return res.rows;
}

async function updateExistingProvider(
  db: QueryExecutor,
  secretsKey: string,
  input: UpsertProviderInput,
  capabilities: ModelCapability[],
): Promise<PublicProviderSummary> {
  const params = [
    input.id, input.name.trim(), input.protocol, input.base_url.trim(),
    input.api_key ? encryptSecret(input.api_key, secretsKey) : null,
    input.api_key ? maskSecret(input.api_key) : null,
    capabilities, input.enabled ?? null,
    input.input_cost_per_mtok ?? null,
    input.output_cost_per_mtok ?? null,
    input.cache_read_cost_per_mtok ?? null,
    JSON.stringify(input.models ?? []),
  ];
  const res = await db.query<PublicProviderSummary>(UPDATE_PROVIDER_SQL, params);
  if (!res.rows[0]) {
    throw new StoreNotFoundError(`Provider ${input.id} not found`);
  }
  await notifyConfigChanged(db, "providers");
  return res.rows[0];
}

export function makeModelCatalogEntry(match: ModelsDevMatch, capabilities: ReadonlyArray<ModelCapability>): ProviderModelEntry {
  return {
    model_id: match.model_id,
    display_name: match.display_name,
    canonical_model_id: match.canonical_model_id,
    source: "models.dev",
    context_length: match.context_length,
    max_output_tokens: match.max_output_tokens,
    input_modalities: match.input_modalities,
    output_modalities: match.output_modalities,
    reasoning: match.reasoning,
    tool_call: match.tool_call,
    input_cost_per_mtok: match.input_cost_per_mtok,
    output_cost_per_mtok: match.output_cost_per_mtok,
    cache_read_cost_per_mtok: match.cache_read_cost_per_mtok,
    capabilities,
  };
}

export function makeManualModelEntry(input: { readonly model_id: string; readonly display_name: string; readonly capabilities: ReadonlyArray<ModelCapability>; readonly dimensions?: number | null }): ProviderModelEntry {
  return {
    model_id: input.model_id.trim(), display_name: input.display_name.trim() || input.model_id.trim(),
    canonical_model_id: input.model_id.trim(), source: "manual", capabilities: input.capabilities,
    ...(input.dimensions != null ? { dimensions: input.dimensions } : {}),
  };
}

export function parseModelIdPrefix(modelId: string): { readonly channel: string | null; readonly name: string } {
  const slash = modelId.indexOf("/");
  return slash > 0 ? { channel: modelId.slice(0, slash), name: modelId.slice(slash + 1) } : { channel: null, name: modelId };
}

export async function upsertProvider(
  db: QueryExecutor,
  secretsKey: string,
  input: UpsertProviderInput,
): Promise<PublicProviderSummary> {
  const caps = normalizeCapabilities(input.protocol, input.capabilities);
  if (input.id) {
    return updateExistingProvider(db, secretsKey, input, caps);
  }
  if (!input.api_key?.trim()) {
    throw new StoreValidationError("api_key is required when creating a provider");
  }
  const params = [
    input.name.trim(), input.protocol, input.base_url.trim(),
    encryptSecret(input.api_key, secretsKey), maskSecret(input.api_key),
    caps, input.enabled ?? true,
    input.input_cost_per_mtok ?? null,
    input.output_cost_per_mtok ?? null,
    input.cache_read_cost_per_mtok ?? null,
    JSON.stringify(input.models ?? []),
  ];
  const res = await db.query<PublicProviderSummary>(INSERT_PROVIDER_SQL, params);
  await notifyConfigChanged(db, "providers");
  if (!res.rows[0]) {
    throw new Error("Failed to insert model provider");
  }
  return res.rows[0];
}

export async function deleteProvider(db: QueryExecutor, id: string): Promise<void> {
  const inUse = await db.query<{ purpose: string }>(
    "SELECT purpose FROM agent_model_bindings WHERE provider_id = $1 LIMIT 1",
    [id],
  );
  if (inUse.rows[0]) {
    throw new StoreConflictError(`Provider ${id} is still bound to ${inUse.rows[0].purpose}`);
  }
  const res = await db.query("DELETE FROM agent_model_providers WHERE id = $1", [id]);
  if ((res.rowCount ?? 0) === 0) {
    throw new StoreNotFoundError(`Provider ${id} not found`);
  }
  await notifyConfigChanged(db, "providers");
}

export async function listBindings(db: QueryExecutor): Promise<ReadonlyArray<ModelBindingRecord>> {
  const res = await db.query<ModelBindingRecord>(
    `SELECT purpose, provider_id::text AS provider_id, model_id, dimensions, enabled,
            updated_at::text AS updated_at
       FROM agent_model_bindings
      ORDER BY purpose ASC`,
  );
  return res.rows;
}

function supportsNonEmbeddingPurpose(
  provider: PublicProviderSummary,
  purpose: Exclude<ModelPurpose, "embedding">,
): boolean {
  return purpose === "decision"
    ? provider.capabilities.includes("decision") || provider.capabilities.includes("chat")
    : provider.capabilities.includes("chat");
}

function validateBindingShape(provider: PublicProviderSummary, input: UpsertBindingInput): number | null {
  if (input.purpose === "embedding") {
    if (provider.protocol === "anthropic" || !provider.capabilities.includes("embedding")) {
      throw new StoreValidationError("Embedding binding requires an OpenAI or Gemini provider");
    }
    if (!input.dimensions || !Number.isInteger(input.dimensions) || input.dimensions <= 0) {
      throw new StoreValidationError("Embedding binding requires positive integer dimensions");
    }
    return input.dimensions;
  }
  if (!supportsNonEmbeddingPurpose(provider, input.purpose)) {
    throw new StoreValidationError(`Provider ${provider.name} does not support ${input.purpose}`);
  }
  if (input.dimensions != null) {
    throw new StoreValidationError("dimensions is only allowed on embedding bindings");
  }
  return null;
}

export async function deleteBinding(db: QueryExecutor, purpose: ModelPurpose): Promise<void> {
  const res = await db.query("DELETE FROM agent_model_bindings WHERE purpose = $1", [purpose]);
  if ((res.rowCount ?? 0) === 0) {
    throw new StoreNotFoundError(`Binding ${purpose} not found`);
  }
  await notifyConfigChanged(db, "bindings");
}

export async function upsertBinding(db: QueryExecutor, input: UpsertBindingInput): Promise<ModelBindingRecord> {
  const providerRes = await db.query<PublicProviderSummary>(`SELECT ${PROVIDER_COLUMNS} FROM agent_model_providers WHERE id = $1`, [input.provider_id]);
  const provider = providerRes.rows[0];
  if (!provider) {
    throw new StoreNotFoundError(`Provider ${input.provider_id} not found`);
  }
  if (!provider.models.some((model) => model.model_id === input.model_id)) {
    throw new StoreValidationError(`Model ${input.model_id} is not configured for provider ${provider.name}`);
  }
  if (!provider.models.some((model) => model.model_id === input.model_id && model.capabilities.includes(input.purpose === "embedding" ? "embedding" : input.purpose === "decision" ? "decision" : "chat"))) {
    throw new StoreValidationError(`Model ${input.model_id} is not configured for provider ${provider.name} and purpose ${input.purpose}`);
  }
  const dims = validateBindingShape(provider, input);
  const res = await db.query<ModelBindingRecord>(UPSERT_BINDING_SQL, [
    input.purpose, input.provider_id, input.model_id.trim(), dims, input.enabled ?? true,
  ]);
  await notifyConfigChanged(db, "bindings");
  if (!res.rows[0]) {
    throw new Error("Failed to save model binding");
  }
  return res.rows[0];
}

interface BindingRow {
  purpose: ModelPurpose;
  provider_id: string;
  provider_name: string;
  protocol: ProviderProtocol;
  base_url: string;
  encrypted_api_key: string;
  model_id: string;
  dimensions: number | null;
  enabled: boolean;
  input_cost_per_mtok: number | null;
  output_cost_per_mtok: number | null;
  cache_read_cost_per_mtok: number | null;
}

export async function resolveBindingWithSecret(
  db: QueryExecutor,
  secretsKey: string,
  purpose: ModelPurpose,
): Promise<ResolvedModelBinding | null> {
  const res = await db.query<BindingRow>(RESOLVE_BINDING_SQL, [purpose]);
  const row = res.rows[0];
  if (!row) {
    return null;
  }
  return {
    purpose: row.purpose, provider_id: row.provider_id, provider_name: row.provider_name,
    protocol: row.protocol, base_url: row.base_url,
    api_key: decryptSecret(row.encrypted_api_key, secretsKey),
    model_id: row.model_id, dimensions: row.dimensions, enabled: row.enabled,
    input_cost_per_mtok: row.input_cost_per_mtok ?? null,
    output_cost_per_mtok: row.output_cost_per_mtok ?? null,
    cache_read_cost_per_mtok: row.cache_read_cost_per_mtok ?? null,
  };
}

interface ProviderSecretRow {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  base_url: string;
  encrypted_api_key: string;
  capabilities: ReadonlyArray<ModelCapability>;
  models: ReadonlyArray<ProviderModelEntry>;
}

export async function getProviderWithSecret(
  db: QueryExecutor,
  secretsKey: string,
  providerId: string,
): Promise<{
  readonly id: string;
  readonly name: string;
  readonly protocol: ProviderProtocol;
  readonly base_url: string;
  readonly api_key: string;
  readonly capabilities: ReadonlyArray<ModelCapability>;
  readonly models: ReadonlyArray<ProviderModelEntry>;
}> {
  const res = await db.query<ProviderSecretRow>(PROVIDER_SECRET_SQL, [providerId]);
  const row = res.rows[0];
  if (!row) {
    throw new StoreNotFoundError(`Provider ${providerId} not found`);
  }
  return {
    id: row.id, name: row.name, protocol: row.protocol, base_url: row.base_url,
    api_key: decryptSecret(row.encrypted_api_key, secretsKey), capabilities: row.capabilities, models: row.models,
  };
}
