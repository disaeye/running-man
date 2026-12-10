import { createHash } from "node:crypto";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";

export interface TelemetryHandle {
  shutdown(): Promise<void>;
}

const TRACER_NAME = "running-man-agent";

export function initTelemetry(otlpEndpoint: string, serviceName: string): TelemetryHandle {
  const endpoint = otlpEndpoint.trim();
  if (!endpoint) {
    // ADR-0003: no external telemetry when OTEL_EXPORTER_OTLP_ENDPOINT is unset.
    return { shutdown: () => Promise.resolve() };
  }
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: serviceName }),
    traceExporter: new OTLPTraceExporter({ url: endpoint }),
  });
  sdk.start();
  return {
    shutdown: async () => {
      await sdk.shutdown();
    },
  };
}

export function hashIdentifier(raw: string): string {
  return createHash("sha256").update(raw).digest("hex").slice(0, 16);
}

export interface RunSpanAttributes {
  readonly runId: string;
  readonly sessionId: string;
  readonly athleteId: string;
  readonly routeKind: string;
  readonly skillName?: string | null;
}

export async function withRunSpan<T>(
  attrs: RunSpanAttributes,
  work: (traceId: string | null) => Promise<T>,
): Promise<T> {
  const tracer = trace.getTracer(TRACER_NAME);
  return tracer.startActiveSpan("agent.turn", async (span) => {
    span.setAttributes({
      "agent.run_id": attrs.runId,
      "agent.session_id": attrs.sessionId,
      "agent.athlete_hash": hashIdentifier(attrs.athleteId),
      "agent.route_kind": attrs.routeKind,
      ...(attrs.skillName ? { "agent.skill_name": attrs.skillName } : {}),
    });
    const traceId = span.spanContext().traceId || null;
    try {
      const result = await work(traceId);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: error instanceof Error ? error.message : "unknown_error",
      });
      throw error;
    } finally {
      span.end();
    }
  });
}

export function recordGuardrailSpan(input: {
  readonly sessionId: string;
  readonly athleteId: string;
  readonly mode: string;
  readonly categoryKey: string | null;
  readonly reviewOutcome: string;
}): void {
  const span = trace.getTracer(TRACER_NAME).startSpan("guardrail_check");
  span.setAttributes({
    "agent.session_id": input.sessionId,
    "agent.athlete_hash": hashIdentifier(input.athleteId),
    "guardrail.mode": input.mode,
    "guardrail.category": input.categoryKey ?? "none",
    "guardrail.review_outcome": input.reviewOutcome,
  });
  span.setStatus({ code: SpanStatusCode.OK });
  span.end();
}

export function recordSkillLoadSpan(input: {
  readonly sessionId: string;
  readonly skillName: string;
  readonly skillVersion: number;
  readonly source: "initial" | "load_skill";
}): void {
  const span = trace.getTracer(TRACER_NAME).startSpan("skill_load");
  span.setAttributes({
    "agent.session_id": input.sessionId,
    "skill.name": input.skillName,
    "skill.version": input.skillVersion,
    "skill.source": input.source,
  });
  span.setStatus({ code: SpanStatusCode.OK });
  span.end();
}

export async function withMcpToolSpan<T>(
  toolName: string,
  work: () => Promise<{ readonly result: T; readonly isError: boolean; readonly errorCategory?: string }>,
): Promise<T> {
  const started = Date.now();
  return trace.getTracer(TRACER_NAME).startActiveSpan("mcp_tool_call", async (span) => {
    try {
      const out = await work();
      span.setAttributes({
        "mcp.tool_name": toolName,
        "mcp.duration_ms": Math.max(0, Date.now() - started),
        "mcp.is_error": out.isError,
        ...(out.errorCategory ? { "mcp.error_category": out.errorCategory } : {}),
      });
      span.setStatus({ code: out.isError ? SpanStatusCode.ERROR : SpanStatusCode.OK });
      return out.result;
    } catch (error) {
      span.setAttributes({
        "mcp.tool_name": toolName,
        "mcp.duration_ms": Math.max(0, Date.now() - started),
        "mcp.is_error": true,
        "mcp.error_category": "transport",
      });
      span.setStatus({ code: SpanStatusCode.ERROR, message: "mcp_call_failed" });
      throw error;
    } finally {
      span.end();
    }
  });
}

export interface KbSearchSpanMeta {
  readonly mode: "hybrid" | "keyword_only";
  readonly hitCount: number;
  readonly topScore: number;
  readonly chunkIds: ReadonlyArray<string>;
}

export async function withKbSearchSpan<T>(
  work: () => Promise<{ readonly result: T; readonly meta: KbSearchSpanMeta }>,
): Promise<T> {
  const started = Date.now();
  return trace.getTracer(TRACER_NAME).startActiveSpan("kb_rag_search", async (span) => {
    try {
      const out = await work();
      span.setAttributes({
        "kb.mode": out.meta.mode,
        "kb.hit_count": out.meta.hitCount,
        "kb.top_score": out.meta.topScore,
        "kb.chunk_ids": out.meta.chunkIds.join(","),
        "kb.duration_ms": Math.max(0, Date.now() - started),
      });
      span.setStatus({ code: SpanStatusCode.OK });
      return out.result;
    } catch (error) {
      span.setAttributes({ "kb.duration_ms": Math.max(0, Date.now() - started) });
      span.setStatus({ code: SpanStatusCode.ERROR, message: "kb_search_failed" });
      throw error;
    } finally {
      span.end();
    }
  });
}

export interface MemoryRetrieveSpanMeta {
  readonly memoryCount: number;
  readonly hasSummary: boolean;
  readonly hasPreferences: boolean;
}

export async function withMemoryRetrieveSpan<T>(
  work: () => Promise<{ readonly result: T; readonly meta: MemoryRetrieveSpanMeta }>,
): Promise<T> {
  const started = Date.now();
  return trace.getTracer(TRACER_NAME).startActiveSpan("memory_retrieve", async (span) => {
    try {
      const out = await work();
      span.setAttributes({
        "memory.count": out.meta.memoryCount,
        "memory.has_summary": out.meta.hasSummary,
        "memory.has_preferences": out.meta.hasPreferences,
        "memory.duration_ms": Math.max(0, Date.now() - started),
      });
      span.setStatus({ code: SpanStatusCode.OK });
      return out.result;
    } catch (error) {
      span.setAttributes({ "memory.duration_ms": Math.max(0, Date.now() - started) });
      span.setStatus({ code: SpanStatusCode.ERROR, message: "memory_retrieve_failed" });
      throw error;
    } finally {
      span.end();
    }
  });
}

export function recordLlmGenerationSpan(input: {
  readonly sessionId: string;
  readonly modelId: string;
  readonly thinkingLevel: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly costUsd: number;
}): void {
  const span = trace.getTracer(TRACER_NAME).startSpan("llm_generation");
  span.setAttributes({
    "agent.session_id": input.sessionId,
    "llm.model_id": input.modelId,
    "llm.thinking_level": input.thinkingLevel,
    "llm.input_tokens": input.inputTokens,
    "llm.output_tokens": input.outputTokens,
    "llm.cache_read_tokens": input.cacheReadTokens,
    "llm.cost_usd": input.costUsd,
  });
  span.setStatus({ code: SpanStatusCode.OK });
  span.end();
}
