import type { ProviderProtocol } from "../store/types.js";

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

type ModelsDevModel = {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly description?: unknown;
  readonly canonical_model_id?: unknown;
  readonly limit?: { readonly context?: unknown; readonly output?: unknown };
  readonly modalities?: { readonly input?: unknown; readonly output?: unknown };
  readonly reasoning?: unknown;
  readonly tool_call?: unknown;
  readonly cost?: { readonly input?: unknown; readonly output?: unknown; readonly cache_read?: unknown };
};
type ModelsDevProvider = { readonly id?: unknown; readonly name?: unknown; readonly models?: unknown };
type ModelsDevCatalog = Readonly<Record<string, ModelsDevProvider>>;

let cache: { expiresAt: number; catalog: ModelsDevCatalog } | null = null;
const CACHE_MS = 60 * 60_000;
const API_URL = "https://models.dev/api.json";

function text(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}
function number(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}
function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function clearModelsDevCache(): void {
  cache = null;
}

async function readCatalog(fetchFn: typeof fetch): Promise<ModelsDevCatalog> {
  if (cache && cache.expiresAt > Date.now()) return cache.catalog;
  const response = await fetchFn(API_URL, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`models.dev returned HTTP ${response.status}`);
  const json: unknown = await response.json();
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw new Error("models.dev returned an invalid catalog");
  cache = { expiresAt: Date.now() + CACHE_MS, catalog: json as ModelsDevCatalog };
  return cache.catalog;
}

const PROTOCOL_SLUGS: Record<ProviderProtocol, ReadonlyArray<string>> = {
  openai: ["openai"],
  anthropic: ["anthropic"],
  gemini: ["google"],
};

function searchSlugs(query: string, protocol: ProviderProtocol): { slugs: string[]; term: string } {
  const trimmed = query.trim();
  const slash = trimmed.indexOf("/");
  if (slash > 0) {
    const providerSlug = trimmed.slice(0, slash).toLowerCase();
    const channelAllowed = PROTOCOL_SLUGS[protocol].includes(providerSlug);
    return channelAllowed ? { slugs: [providerSlug], term: trimmed.slice(slash + 1).toLowerCase() } : { slugs: [], term: "" };
  }
  return { slugs: [...PROTOCOL_SLUGS[protocol]], term: trimmed.toLowerCase() };
}

function providerModels(slug: string, provider: ModelsDevProvider): ReadonlyArray<[string, ModelsDevModel]> {
  if (typeof provider.models !== "object" || provider.models === null || Array.isArray(provider.models)) return [];
  return Object.entries(provider.models as Record<string, ModelsDevModel>);
}

function toMatch(providerId: string, provider: ModelsDevProvider, modelId: string, model: ModelsDevModel): ModelsDevMatch {
  const costs = model.cost;
  return {
    provider_id: providerId,
    provider_name: text(provider.name, providerId),
    model_id: modelId,
    canonical_model_id: text(model.canonical_model_id, `${providerId}/${modelId}`),
    display_name: text(model.name, modelId),
    description: text(model.description, ""),
    context_length: number(model.limit?.context),
    max_output_tokens: number(model.limit?.output),
    input_modalities: strings(model.modalities?.input),
    output_modalities: strings(model.modalities?.output),
    reasoning: bool(model.reasoning),
    tool_call: bool(model.tool_call),
    input_cost_per_mtok: number(costs?.input),
    output_cost_per_mtok: number(costs?.output),
    cache_read_cost_per_mtok: number(costs?.cache_read),
  };
}

export async function searchModelsDev(
  query: string,
  protocol: ProviderProtocol,
  fetchFn: typeof fetch = fetch,
): Promise<ReadonlyArray<ModelsDevMatch>> {
  const parsed = searchSlugs(query, protocol);
  if (!parsed.term) return [];
  const catalog = await readCatalog(fetchFn);
  const out: ModelsDevMatch[] = [];
  for (const slug of parsed.slugs) {
    const provider = catalog[slug];
    if (!provider) continue;
    for (const [key, model] of providerModels(slug, provider)) {
      const fullId = text(model.id, key);
      const canonicalId = text(model.canonical_model_id, `${slug}/${fullId}`);
      const haystack = `${key} ${fullId} ${canonicalId} ${text(model.name, "")}`.toLowerCase();
      if (haystack.includes(parsed.term)) out.push(toMatch(slug, provider, fullId, model));
      if (out.length >= 30) return out;
    }
  }
  return out;
}

export function modelEntryFromMatch(match: ModelsDevMatch, enabledCapabilities: ReadonlyArray<string>) {
  const caps = new Set(enabledCapabilities);
  const supportsText = match.input_modalities.includes("text");
  const supportsEmbedding = match.output_modalities.some((modality) => /embedding|vector/i.test(modality));
  const capabilities = [
    ...(supportsText && caps.has("chat") ? ["chat"] : []),
    ...(supportsText && caps.has("decision") ? ["decision"] : []),
    ...(supportsEmbedding && caps.has("embedding") ? ["embedding"] : []),
  ];
  return {
    model_id: match.model_id,
    display_name: match.display_name,
    canonical_model_id: match.canonical_model_id,
    source: "models.dev" as const,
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
