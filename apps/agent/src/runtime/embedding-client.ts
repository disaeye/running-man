import { StoreValidationError, type ResolvedModelBinding } from "../store/types.js";

export interface EmbeddingProbeResult {
  readonly ok: boolean;
  readonly dimensions: number;
  readonly latencyMs: number;
  readonly detail: string;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

async function embedOpenAi(
  binding: ResolvedModelBinding,
  text: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<number[]> {
  const baseUrl = trimTrailingSlash(binding.base_url || "https://api.openai.com/v1");
  const signal = AbortSignal.timeout(timeoutMs);
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${binding.api_key}` };
  const dimensions = binding.dimensions ? { dimensions: binding.dimensions } : {};
  const body = JSON.stringify({ model: binding.model_id, input: text, ...dimensions });
  const response = await fetchFn(`${baseUrl}/embeddings`, { method: "POST", signal, headers, body });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new StoreValidationError(`OpenAI embedding failed (HTTP ${response.status}): ${body.slice(0, 160)}`);
  }
  const payload = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
  const vector = payload.data?.[0]?.embedding;
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new StoreValidationError("Embedding response did not include a vector");
  }
  return vector;
}

async function embedGemini(
  binding: ResolvedModelBinding,
  text: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<number[]> {
  const baseUrl = trimTrailingSlash(binding.base_url || "https://generativelanguage.googleapis.com");
  const modelPath = binding.model_id.startsWith("models/") ? binding.model_id : `models/${binding.model_id}`;
  const response = await fetchFn(`${baseUrl}/v1beta/${modelPath}:embedContent`, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "Content-Type": "application/json", "x-goog-api-key": binding.api_key },
    body: JSON.stringify({
      content: { parts: [{ text }] },
      ...(binding.dimensions ? { outputDimensionality: binding.dimensions } : {}),
    }),
  });
  if (!response.ok) {
    throw new StoreValidationError(`Gemini embedding probe failed with HTTP ${response.status}`);
  }
  const payload = (await response.json()) as { embedding?: { values?: number[] } };
  const vector = payload.embedding?.values;
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new StoreValidationError("Gemini embedding response did not include values");
  }
  return vector;
}

export async function generateEmbedding(
  binding: ResolvedModelBinding,
  text: string,
  fetchFn: typeof fetch = globalThis.fetch,
  timeoutMs = 8000,
): Promise<number[]> {
  if (binding.protocol === "anthropic") {
    throw new StoreValidationError("Anthropic protocol cannot execute embeddings");
  }
  if (binding.protocol === "gemini") {
    return embedGemini(binding, text, fetchFn, timeoutMs);
  }
  return embedOpenAi(binding, text, fetchFn, timeoutMs);
}

const EMBED_COOLDOWN_MS = 60_000;
const EMBED_CHAT_TIMEOUT_MS = 2_500;
const cooldownUntilByEndpoint = new Map<string, number>();

/**
 * Latency-safe embedding for interactive chat turns: a failing or hanging
 * embedding endpoint is cooled down for 60s so each user message does not
 * stall 8–16s on timeouts. Admin probes use `generateEmbedding` directly.
 */
export async function tryEmbedForChat(
  binding: ResolvedModelBinding,
  text: string,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<number[] | null> {
  if (binding.protocol === "anthropic") return null;
  const key = `${binding.protocol}|${binding.base_url}|${binding.model_id}|${binding.dimensions ?? ""}`;
  if ((cooldownUntilByEndpoint.get(key) ?? 0) > Date.now()) return null;
  try {
    return await generateEmbedding(binding, text, fetchFn, EMBED_CHAT_TIMEOUT_MS);
  } catch {
    cooldownUntilByEndpoint.set(key, Date.now() + EMBED_COOLDOWN_MS);
    return null;
  }
}

export function clearEmbeddingCooldowns(): void {
  cooldownUntilByEndpoint.clear();
}

export async function probeEmbeddingBinding(
  binding: ResolvedModelBinding,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<EmbeddingProbeResult> {
  const startedAt = Date.now();
  const vector = await generateEmbedding(binding, "Running Man connectivity check", fetchFn);
  if (binding.dimensions && vector.length !== binding.dimensions) {
    throw new StoreValidationError(
      `Expected ${binding.dimensions} dimensions but provider returned ${vector.length}`,
    );
  }
  return {
    ok: true,
    dimensions: vector.length,
    latencyMs: Date.now() - startedAt,
    detail: `Verified ${binding.protocol}/${binding.model_id} (${vector.length} dims)`,
  };
}
