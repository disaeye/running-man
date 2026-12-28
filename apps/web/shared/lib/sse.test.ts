import { describe, expect, it, vi } from "vitest";
import { ApiContractError } from "@shared/lib/api";
import type { AgentSseEvent } from "@shared/config/generated/agent-events";
import { streamAgentSsePost, streamSsePost } from "./sse";

function chunkedStream(chunks: readonly string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

const VALID_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "X-API-Version": "1",
};

describe("streamSsePost & streamAgentSsePost", () => {
  it("validates API version, Content-Type, and split agent SSE chunks via Zod contract", async () => {
    const events: AgentSseEvent[] = [];
    const sid = "11111111-1111-4111-8111-111111111111";
    const rid = "22222222-2222-4222-8222-222222222222";
    const mid = "33333333-3333-4333-8333-333333333333";
    const aid = "44444444-4444-4444-8444-444444444444";

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        chunkedStream([
          `retry: 3000\n\nevent: session\ndata: {"session_id":"${sid}","run_id":"${rid}","message_id":"${mid}"}\n`,
          '\nevent: tool_status\ndata: {"call_id":"c1","label":"读取快照","status":"running"}\n\n',
          `event: text_delta\ndata: {"message_id":"${aid}","delta":"今天"}\n\n`,
          `event: done\ndata: {"usage":{"input":5,"output":3,"cache_read":0,"cost":0.0001},"message_ids":["${mid}","${aid}"]}\n\n`,
        ]),
        { status: 200, headers: VALID_HEADERS },
      ),
    );

    const res = await streamAgentSsePost(
      "/agent/chat",
      { client_message_id: mid, message: "hello" },
      { onEvent: (ev) => events.push(ev) },
    );

    expect(res.receivedDone).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agent/chat",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
    expect(events.map((e) => e.event)).toEqual(["session", "tool_status", "text_delta", "done"]);
    fetchMock.mockRestore();
  });

  it("rejects missing X-API-Version or invalid Content-Type with ApiContractError", async () => {
    const noVer = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(chunkedStream([]), { status: 200, headers: { "Content-Type": "text/event-stream" } }),
    );
    await expect(streamSsePost("/agent/chat", {}, { onEvent: () => undefined })).rejects.toThrow(ApiContractError);
    noVer.mockRestore();

    const wrongCt = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(chunkedStream([]), { status: 200, headers: { "Content-Type": "application/json", "X-API-Version": "1" } }),
    );
    await expect(streamSsePost("/agent/chat", {}, { onEvent: () => undefined })).rejects.toThrow(ApiContractError);
    wrongCt.mockRestore();
  });

  it("rejects schema-invalid frames (e.g. error tool_status missing duration_ms) and detects truncated streams", async () => {
    const badFrame = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        chunkedStream(['event: tool_status\ndata: {"call_id":"c1","label":"x","status":"error"}\n\n']),
        { status: 200, headers: VALID_HEADERS },
      ),
    );
    await expect(streamAgentSsePost("/agent/chat", {}, { onEvent: () => undefined })).rejects.toThrow(ApiContractError);
    badFrame.mockRestore();

    const truncated = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        chunkedStream(['event: text_delta\ndata: {"message_id":"m1","delta":"partial"}\n\n']),
        { status: 200, headers: VALID_HEADERS },
      ),
    );
    const out = await streamAgentSsePost("/agent/chat", {}, { onEvent: () => undefined });
    expect(out.receivedDone).toBe(false);
    truncated.mockRestore();

    const unknownAdditive = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        chunkedStream([
          'event: future_additive_event\ndata: {"note":"ignore me safely"}\n\n',
          'event: done\ndata: {"usage":{"input":1,"output":1,"cache_read":0,"cost":0},"message_ids":[]}\n\n',
        ]),
        { status: 200, headers: VALID_HEADERS },
      ),
    );
    const additiveEvents: AgentSseEvent[] = [];
    const additiveRes = await streamAgentSsePost("/agent/chat", {}, { onEvent: (ev) => additiveEvents.push(ev) });
    expect(additiveRes.receivedDone).toBe(true);
    expect(additiveEvents.map((e) => e.event)).toEqual(["done"]);
    unknownAdditive.mockRestore();
  });

  it("throws server message when response is not ok", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "服务已暂停" }), { status: 503 }),
    );
    await expect(streamSsePost("/agent/chat", {}, { onEvent: () => undefined })).rejects.toThrow("服务已暂停");
    fetchMock.mockRestore();
  });

  it("maps model_unconfigured error code into actionable Chinese guidance", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "model_unconfigured" }), { status: 503 }),
    );
    await expect(streamSsePost("/agent/chat", {}, { onEvent: () => undefined })).rejects.toThrow(
      /尚未配置对话模型/,
    );
    fetchMock.mockRestore();
  });
});
