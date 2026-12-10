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
): Promise<number[]> {
  const baseUrl = trimTrailingSlash(binding.base_url || "https://api.openai.com/v1");
  const response = await fetchFn(`${baseUrl}/embeddings`, {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${binding.api_key}`,
    },
    body: JSON.stringify({
      model: binding.model_id,
      input: text,
      ...(binding.dimensions ? { dimensions: binding.dimensions } : {}),
    }),
  });
  if (!response.ok) {
    throw new StoreValidationError(`OpenAI embedding probe failed with HTTP ${response.status}`);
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
): Promise<number[]> {
  const baseUrl = trimTrailingSlash(binding.base_url || "https://generativelanguage.googleapis.com");
  const modelPath = binding.model_id.startsWith("models/") ? binding.model_id : `models/${binding.model_id}`;
  const response = await fetchFn(`${baseUrl}/v1beta/${modelPath}:embedContent`, {
    method: "POST",
    signal: AbortSignal.timeout(8000),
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
): Promise<number[]> {
  if (binding.protocol === "anthropic") {
    throw new StoreValidationError("Anthropic protocol cannot execute embeddings");
  }
  if (binding.protocol === "gemini") {
    return embedGemini(binding, text, fetchFn);
  }
  return embedOpenAi(binding, text, fetchFn);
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
