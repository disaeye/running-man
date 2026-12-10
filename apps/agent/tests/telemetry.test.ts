import { trace, type Attributes, type Span, type SpanContext, type SpanOptions, type Tracer, type TracerProvider } from "@opentelemetry/api";
import { expect, test } from "vitest";
import {
  recordGuardrailSpan,
  recordLlmGenerationSpan,
  recordSkillLoadSpan,
  withMcpToolSpan,
  withRunSpan,
} from "../src/runtime/telemetry.js";

interface CapturedSpan {
  readonly name: string;
  readonly attributes: Attributes;
}

class MemorySpan {
  readonly attributes: Attributes = {};

  constructor(
    readonly name: string,
    private readonly onEnd: (s: CapturedSpan) => void,
    initialAttrs?: Attributes,
  ) {
    if (initialAttrs) Object.assign(this.attributes, initialAttrs);
  }

  spanContext(): SpanContext {
    return { traceId: "0123456789abcdef0123456789abcdef", spanId: "0123456789abcdef", traceFlags: 1 };
  }
  setAttribute(k: string, v: unknown): this {
    (this.attributes as Record<string, unknown>)[k] = v;
    return this;
  }
  setAttributes(attrs: Attributes): this {
    Object.assign(this.attributes, attrs);
    return this;
  }
  addEvent(): this { return this; }
  addLink(): this { return this; }
  addLinks(): this { return this; }
  setStatus(): this { return this; }
  updateName(): this { return this; }
  recordException(): void { /* noop */ }
  isRecording(): boolean { return true; }
  end(): void {
    this.onEnd({ name: this.name, attributes: { ...this.attributes } });
  }
}

test("telemetry emits expected OTel spans without leaking raw user or PII strings (I4)", async () => {
  trace.disable();
  const captured: CapturedSpan[] = [];
  const tracer: Tracer = {
    startSpan(name: string, options?: SpanOptions): Span {
      return new MemorySpan(name, (s) => { captured.push(s); }, options?.attributes);
    },
    startActiveSpan<F extends (span: Span) => unknown>(
      name: string,
      optsOrFn: SpanOptions | F,
      ctxOrFn?: unknown,
      maybeFn?: F,
    ): ReturnType<F> {
      const fn = (
        typeof optsOrFn === "function"
          ? optsOrFn
          : typeof ctxOrFn === "function"
            ? ctxOrFn
            : maybeFn
      ) as (span: Span) => ReturnType<F>;
      const span: Span = new MemorySpan(name, (s) => { captured.push(s); });
      return fn(span);
    },
  };
  const provider: TracerProvider = { getTracer: () => tracer };
  trace.setGlobalTracerProvider(provider);

  const SENTINEL_EMAIL = "sentinel-athlete@secret.example";
  const SENTINEL_MSG = "RAW_PROMPT_SENTINEL_CHEST_PAIN_TEXT";

  try {
    await withRunSpan(
      { runId: "r1", sessionId: "s1", athleteId: SENTINEL_EMAIL, routeKind: "chat_primary", skillName: "workout_analysis" },
      async () => {
        recordGuardrailSpan({ sessionId: "s1", athleteId: SENTINEL_EMAIL, mode: "allow", categoryKey: null, reviewOutcome: "none" });
        recordSkillLoadSpan({ sessionId: "s1", skillName: "workout_analysis", skillVersion: 1, source: "initial" });
        await withMcpToolSpan("get_athlete_snapshot", () => Promise.resolve({ result: { ok: true }, isError: false }));
        recordLlmGenerationSpan({
          sessionId: "s1", modelId: "gpt-4o-mini", thinkingLevel: "off",
          inputTokens: 120, outputTokens: 45, cacheReadTokens: 20, costUsd: 0.0001,
        });
      },
    );
  } finally {
    trace.disable();
  }

  expect(captured.map((s) => s.name)).toEqual([
    "guardrail_check",
    "skill_load",
    "mcp_tool_call",
    "llm_generation",
    "agent.turn",
  ]);
  const serialized = JSON.stringify(captured);
  expect(serialized).not.toContain(SENTINEL_EMAIL);
  expect(serialized).not.toContain(SENTINEL_MSG);
});
