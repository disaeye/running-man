import { Client } from "@modelcontextprotocol/sdk/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MCP_TOOL_TIMEOUT_MS, RETRYABLE_MCP_TOOLS } from "../generated/mcp-tools.js";

export interface McpRequestAuth {
  readonly userToken: string;
  readonly mcpToken: string;
}

export interface McpToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface McpCallResult {
  readonly text: string;
  readonly structuredContent?: Record<string, unknown>;
  readonly isError: boolean;
}

export interface McpSessionHandle {
  listTools(): Promise<ReadonlyArray<McpToolDefinition>>;
  callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult>;
  close(): Promise<void>;
}

export interface McpClientLike {
  listTools(
    params?: undefined,
    options?: { readonly timeout?: number | undefined; readonly signal?: AbortSignal | undefined },
  ): Promise<{
    readonly tools: ReadonlyArray<{
      readonly name: string;
      readonly description?: string | undefined;
      readonly inputSchema: Record<string, unknown>;
    }>;
  }>;
  callTool(
    params: { readonly name: string; readonly arguments: Record<string, unknown> },
    resultSchema?: undefined,
    options?: { readonly timeout?: number | undefined; readonly signal?: AbortSignal | undefined },
  ): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}

export interface McpRetryOptions<T> {
  readonly toolName: string;
  readonly timeoutMs: number;
  readonly maxAttempts?: number;
  readonly backoffMs?: ReadonlyArray<number>;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly shouldRetryResult?: (result: T) => boolean;
  readonly invoke: (signal: AbortSignal, timeoutMs: number) => Promise<T>;
}

export interface McpSessionRetryOptions {
  readonly backoffMs?: ReadonlyArray<number>;
  readonly sleep?: (ms: number) => Promise<void>;
}

export type McpConnector = (auth: McpRequestAuth) => Promise<McpSessionHandle>;

const DEFAULT_CONNECT_TIMEOUT_MS = 8000;
const DEFAULT_TOOL_TIMEOUT_MS = 8000;
const RETRY_BACKOFF_MS: ReadonlyArray<number> = [200, 500];
const NON_TRANSIENT_RE = /\b(400|401|403|404|409|422)\b|unauthorized|forbidden|validation|-32601|-32602/i;
const TRANSIENT_RE =
  /AbortError|TimeoutError|RequestTimeout|-32001|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|fetch failed|UND_ERR|TRANSIENT|\b(502|503|504)\b|timed? ?out/i;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null ? (val as Record<string, unknown>) : null;
}

function tryParseEnvelopeCode(raw: string): string | null {
  try {
    const root = asRecord(JSON.parse(raw));
    const err = root ? asRecord(root["error"]) : null;
    const code = err?.["code"];
    return typeof code === "string" ? code.toUpperCase() : null;
  } catch {
    return null;
  }
}

/** Extract the five-category error code even when FastMCP prefixes ToolError text. */
export function extractMcpEnvelopeCode(text: string): string | null {
  const direct = tryParseEnvelopeCode(text.trim());
  if (direct) return direct;
  const start = text.search(/\{\s*"error"\s*:/);
  const end = text.lastIndexOf("}");
  return start >= 0 && end > start ? tryParseEnvelopeCode(text.slice(start, end + 1)) : null;
}

export function isTransientMcpResult(result: McpCallResult): boolean {
  return result.isError && extractMcpEnvelopeCode(result.text) === "TRANSIENT";
}

export function isTransientMcpError(error: unknown): boolean {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : String(error);
  const combined = `${name} ${message}`;
  if (NON_TRANSIENT_RE.test(combined)) {
    return false;
  }
  return TRANSIENT_RE.test(combined);
}

async function runWithAbortTimeout<T>(timeoutMs: number, invoke: (signal: AbortSignal, timeoutMs: number) => Promise<T>): Promise<T> {
  const signal = AbortSignal.timeout(timeoutMs);
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(signal.reason instanceof Error ? signal.reason : new Error(`MCP request timed out after ${timeoutMs}ms`));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    invoke(signal, timeoutMs).then(
      (res) => { signal.removeEventListener("abort", onAbort); resolve(res); },
      (err: unknown) => { signal.removeEventListener("abort", onAbort); reject(err instanceof Error ? err : new Error(String(err))); },
    );
  });
}

function retryDelayMs(backoff: ReadonlyArray<number>, attempt: number): number {
  return backoff[attempt - 1] ?? backoff[backoff.length - 1] ?? 500;
}

interface ResolvedRetryConfig {
  readonly canRetry: boolean;
  readonly maxAttempts: number;
  readonly backoff: ReadonlyArray<number>;
  readonly sleep: (ms: number) => Promise<void>;
}

function resolveRetryConfig<T>(opts: McpRetryOptions<T>): ResolvedRetryConfig {
  const canRetry = RETRYABLE_MCP_TOOLS.has(opts.toolName);
  return {
    canRetry,
    maxAttempts: canRetry ? (opts.maxAttempts ?? 3) : 1,
    backoff: opts.backoffMs ?? RETRY_BACKOFF_MS,
    sleep: opts.sleep ?? defaultSleep,
  };
}

function canRetryResult<T>(cfg: ResolvedRetryConfig, attempt: number, res: T, check?: (r: T) => boolean): boolean {
  return cfg.canRetry && attempt < cfg.maxAttempts && Boolean(check?.(res));
}

function canRetryRejection(cfg: ResolvedRetryConfig, attempt: number, err: unknown): boolean {
  return cfg.canRetry && attempt < cfg.maxAttempts && isTransientMcpError(err);
}

export async function callMcpWithRetry<T>(opts: McpRetryOptions<T>): Promise<T> {
  const cfg = resolveRetryConfig(opts);
  for (let attempt = 1; attempt <= cfg.maxAttempts; attempt += 1) {
    try {
      const result = await runWithAbortTimeout(opts.timeoutMs, opts.invoke);
      if (!canRetryResult(cfg, attempt, result, opts.shouldRetryResult)) return result;
    } catch (error) {
      if (!canRetryRejection(cfg, attempt, error)) throw error;
    }
    await cfg.sleep(retryDelayMs(cfg.backoff, attempt));
  }
  throw new Error(`MCP call failed unexpectedly for ${opts.toolName}`);
}

function extractTextBlocks(content: ReadonlyArray<unknown>): string {
  const chunks: string[] = [];
  for (const item of content) {
    if (typeof item === "object" && item !== null && "type" in item && item.type === "text" && "text" in item && typeof item.text === "string") {
      chunks.push(item.text);
    }
  }
  return chunks.join("\n");
}

export function normalizeToolResult(raw: Record<string, unknown>): McpCallResult {
  if ("toolResult" in raw) {
    return { text: JSON.stringify(raw["toolResult"]), isError: false };
  }
  const content = Array.isArray(raw["content"]) ? (raw["content"] as unknown[]) : [];
  const structured =
    typeof raw["structuredContent"] === "object" && raw["structuredContent"] !== null
      ? (raw["structuredContent"] as Record<string, unknown>)
      : undefined;
  const text = extractTextBlocks(content) || (structured ? JSON.stringify(structured) : "");
  return { text, ...(structured ? { structuredContent: structured } : {}), isError: Boolean(raw["isError"]) };
}

function sessionRetryFields(retryOpts?: McpSessionRetryOptions): Partial<McpSessionRetryOptions> {
  return {
    ...(retryOpts?.backoffMs ? { backoffMs: retryOpts.backoffMs } : {}),
    ...(retryOpts?.sleep ? { sleep: retryOpts.sleep } : {}),
  };
}

export function wrapMcpSession(client: McpClientLike, retryOpts?: McpSessionRetryOptions): McpSessionHandle {
  return {
    listTools: async () => {
      const signal = AbortSignal.timeout(DEFAULT_CONNECT_TIMEOUT_MS);
      const res = await client.listTools(undefined, { timeout: DEFAULT_CONNECT_TIMEOUT_MS, signal });
      return res.tools.map((tool) => ({ name: tool.name, description: tool.description ?? "", inputSchema: tool.inputSchema }));
    },
    callTool: async (name: string, args: Record<string, unknown>) => callMcpWithRetry({
      toolName: name,
      timeoutMs: MCP_TOOL_TIMEOUT_MS[name] ?? DEFAULT_TOOL_TIMEOUT_MS,
      ...sessionRetryFields(retryOpts),
      shouldRetryResult: isTransientMcpResult,
      invoke: async (signal, ms) => normalizeToolResult(
        await client.callTool({ name, arguments: args }, undefined, { timeout: ms, signal }),
      ),
    }),
    close: async () => {
      await client.close();
    },
  };
}

export function createHttpMcpConnector(mcpUrl: string): McpConnector {
  return async (auth: McpRequestAuth): Promise<McpSessionHandle> => {
    const client = new Client({ name: "running-man-agent", version: "0.1.0" });
    const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${auth.userToken}`,
          "X-Agent-Service": auth.mcpToken,
        },
      },
    });
    const signal = AbortSignal.timeout(DEFAULT_CONNECT_TIMEOUT_MS);
    await client.connect(transport, { timeout: DEFAULT_CONNECT_TIMEOUT_MS, signal });
    return wrapMcpSession(client);
  };
}
