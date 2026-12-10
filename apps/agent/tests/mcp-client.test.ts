import { expect, test } from "vitest";
import {
  callMcpWithRetry,
  extractMcpEnvelopeCode,
  isTransientMcpError,
  isTransientMcpResult,
  wrapMcpSession,
  type McpClientLike,
} from "../src/capabilities/mcp-client.js";
import { MCP_TOOL_TIMEOUT_MS } from "../src/generated/mcp-tools.js";

function fakeClient(
  onCall: (name: string, attempt: number) => Promise<Record<string, unknown>>,
): { readonly client: McpClientLike; readonly counts: Map<string, number> } {
  const counts = new Map<string, number>();
  return {
    counts,
    client: {
      listTools: () => Promise.resolve({ tools: [] }),
      callTool: ({ name }) => {
        const next = (counts.get(name) ?? 0) + 1;
        counts.set(name, next);
        return onCall(name, next);
      },
      close: () => Promise.resolve(),
    },
  };
}

test("isTransientMcpError and extractMcpEnvelopeCode classify transport and five-category envelopes", () => {
  expect(isTransientMcpError(new DOMException("aborted", "TimeoutError"))).toBe(true);
  expect(isTransientMcpError(new Error("HTTP 503 Service Unavailable"))).toBe(true);
  expect(isTransientMcpError(new Error("fetch failed ECONNRESET"))).toBe(true);
  expect(isTransientMcpError(new Error("HTTP 401 unauthorized"))).toBe(false);
  expect(isTransientMcpError(new Error("422 validation error"))).toBe(false);

  expect(extractMcpEnvelopeCode('{"error":{"code":"TRANSIENT","message":"db busy"}}')).toBe("TRANSIENT");
  expect(
    extractMcpEnvelopeCode('Error executing tool get_athlete_snapshot: {"error": {"code": "TRANSIENT", "message": "data temporarily unavailable"}}'),
  ).toBe("TRANSIENT");
  for (const code of ["MISSING", "STALE", "CONFLICT", "FORBIDDEN"] as const) {
    const text = `Error executing tool probe: {"error": {"code": "${code}", "message": "stop"}}`;
    expect(extractMcpEnvelopeCode(text)).toBe(code);
    expect(isTransientMcpResult({ text, isError: true })).toBe(false);
  }
  expect(isTransientMcpResult({ text: '{"error":{"code":"TRANSIENT","message":"retry"}}', isError: true })).toBe(true);
  expect(isTransientMcpResult({ text: '{"error":{"code":"TRANSIENT","message":"ok"}}', isError: false })).toBe(false);
});

test("callMcpWithRetry retries transient failures up to 3 attempts for read-only MCP tools", async () => {
  let attempts = 0;
  const delays: number[] = [];
  const res = await callMcpWithRetry({
    toolName: "get_athlete_snapshot",
    timeoutMs: MCP_TOOL_TIMEOUT_MS["get_athlete_snapshot"] ?? 8000,
    backoffMs: [15, 30],
    sleep: (ms) => {
      delays.push(ms);
      return Promise.resolve();
    },
    invoke: () => {
      attempts += 1;
      if (attempts < 3) return Promise.reject(new Error("503 TRANSIENT"));
      return Promise.resolve({ ok: true });
    },
  });
  expect(res).toEqual({ ok: true });
  expect(attempts).toBe(3);
  expect(delays).toEqual([15, 30]);
});

test("wrapMcpSession retries isError=true TRANSIENT envelopes (including FastMCP prefix) and skips non-transient/unexposed tools", async () => {
  const delays: number[] = [];
  const transientThenOk = fakeClient((_name, attempt) =>
    Promise.resolve(
      attempt < 3
        ? {
            isError: true,
            content: [{ type: "text", text: 'Error executing tool get_athlete_snapshot: {"error": {"code": "TRANSIENT", "message": "data temporarily unavailable"}}' }],
          }
        : { isError: false, content: [{ type: "text", text: '{"readiness":{"score":80}}' }], structuredContent: { readiness: { score: 80 } } },
    ),
  );
  const okSession = wrapMcpSession(transientThenOk.client, { backoffMs: [10, 20], sleep: (ms) => { delays.push(ms); return Promise.resolve(); } });
  const recovered = await okSession.callTool("get_athlete_snapshot", {});
  expect(recovered.isError).toBe(false);
  expect(recovered.structuredContent).toEqual({ readiness: { score: 80 } });
  expect(transientThenOk.counts.get("get_athlete_snapshot")).toBe(3);
  expect(delays).toEqual([10, 20]);

  const exhausted = fakeClient(() =>
    Promise.resolve({ isError: true, content: [{ type: "text", text: '{"error":{"code":"TRANSIENT","message":"still down"}}' }] }),
  );
  const exhaustedSession = wrapMcpSession(exhausted.client, { backoffMs: [5, 5], sleep: () => Promise.resolve() });
  const finalErr = await exhaustedSession.callTool("query_workouts", {});
  expect(finalErr.isError).toBe(true);
  expect(exhausted.counts.get("query_workouts")).toBe(3);

  const terminalCodes = ["MISSING", "STALE", "CONFLICT", "FORBIDDEN"] as const;
  for (const code of terminalCodes) {
    const terminal = fakeClient(() =>
      Promise.resolve({ isError: true, content: [{ type: "text", text: `Error executing tool query_workouts: {"error": {"code": "${code}", "message": "halt"}}` }] }),
    );
    const termSession = wrapMcpSession(terminal.client, { backoffMs: [5], sleep: () => Promise.resolve() });
    const out = await termSession.callTool("query_workouts", {});
    expect(out.isError).toBe(true);
    expect(terminal.counts.get("query_workouts")).toBe(1);
  }

  const writeTool = fakeClient(() =>
    Promise.resolve({ isError: true, content: [{ type: "text", text: '{"error":{"code":"TRANSIENT","message":"do not retry"}}' }] }),
  );
  const writeSession = wrapMcpSession(writeTool.client, { backoffMs: [5], sleep: () => Promise.resolve() });
  const writeOut = await writeSession.callTool("commit_plan_draft", {});
  expect(writeOut.isError).toBe(true);
  expect(writeTool.counts.get("commit_plan_draft")).toBe(1);
});

test("callMcpWithRetry aborts hung invocations on timeout and skips retries for non-transient or non-exposed tools", async () => {
  let slowAttempts = 0;
  await expect(
    callMcpWithRetry({
      toolName: "query_workouts",
      timeoutMs: 20,
      maxAttempts: 2,
      backoffMs: [5],
      sleep: () => Promise.resolve(),
      invoke: () => {
        slowAttempts += 1;
        return new Promise(() => undefined);
      },
    }),
  ).rejects.toThrow();
  expect(slowAttempts).toBe(2);

  let authAttempts = 0;
  await expect(
    callMcpWithRetry({
      toolName: "get_athlete_snapshot",
      timeoutMs: 500,
      sleep: () => Promise.resolve(),
      invoke: () => {
        authAttempts += 1;
        return Promise.reject(new Error("HTTP 401 unauthorized"));
      },
    }),
  ).rejects.toThrow("401");
  expect(authAttempts).toBe(1);

  let writeToolAttempts = 0;
  await expect(
    callMcpWithRetry({
      toolName: "commit_plan_draft",
      timeoutMs: 500,
      sleep: () => Promise.resolve(),
      invoke: () => {
        writeToolAttempts += 1;
        return Promise.reject(new Error("503 TRANSIENT"));
      },
    }),
  ).rejects.toThrow("TRANSIENT");
  expect(writeToolAttempts).toBe(1);
});
