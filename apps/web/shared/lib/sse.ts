import { isKnownAgentSseEvent, parseAgentSseEvent, type AgentSseEvent } from "@shared/config/generated/agent-events";
import { ApiContractError, assertApiVersion } from "@shared/lib/api";

export interface SseFrame {
  readonly event: string;
  readonly data: string;
}

export interface StreamSseOptions {
  readonly signal?: AbortSignal;
  readonly onEvent: (event: string, data: unknown) => void;
}

export interface StreamAgentSseOptions {
  readonly signal?: AbortSignal;
  readonly onEvent: (event: AgentSseEvent) => void;
}

function parseSseBlock(block: string): SseFrame | null {
  const lines = block.split(/\r?\n/);
  let event = "message";
  const dataLines: string[] = [];
  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join("\n") };
}

function emitParsedBlock(block: string, onEvent: (event: string, data: unknown) => void): void {
  const frame = parseSseBlock(block);
  if (!frame) return;
  try {
    onEvent(frame.event, JSON.parse(frame.data) as unknown);
  } catch {
    onEvent(frame.event, frame.data);
  }
}

const AGENT_ERROR_MESSAGES: Record<string, string> = {
  model_unconfigured: "尚未配置对话模型，请在「智能体控制台 → 模型与策略」添加模型提供商并绑定主对话模型。",
  agent_disabled: "AI 教练当前已暂停，请在「智能体控制台」开启后再试。",
  budget_exceeded: "今日 Agent Token / 费用额度已用完，可在「智能体控制台 → 模型与策略」调整额度。",
  run_in_progress: "上一条消息仍在处理中，请稍候再发。",
  internal_error: "教练服务处理出现异常，请稍后重试。",
};

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      message?: unknown;
      detail?: unknown;
      error?: unknown;
    };
    if (typeof body.message === "string" && body.message) return body.message;
    if (typeof body.detail === "string" && body.detail) return body.detail;
    if (body.error && typeof body.error === "object") {
      const nested = body.error as { message?: unknown };
      if (typeof nested.message === "string" && nested.message) return nested.message;
    }
    if (typeof body.error === "string" && body.error) {
      return AGENT_ERROR_MESSAGES[body.error] ?? body.error;
    }
  } catch {
    // ignore non-JSON body
  }
  return `请求失败（HTTP ${response.status}）`;
}

export async function streamSsePost(
  endpoint: string,
  payload: Record<string, unknown>,
  options: StreamSseOptions,
): Promise<void> {
  const path = endpoint.startsWith("/api/") ? endpoint : `/api/v1${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
  const response = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }
  assertApiVersion(response);
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("text/event-stream")) {
    throw new ApiContractError(`Expected text/event-stream, got: ${contentType || "<missing>"}`);
  }
  if (!response.body) {
    throw new Error("未收到流式响应正文");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replaceAll("\r\n", "\n");
    let splitIdx = buffer.indexOf("\n\n");
    while (splitIdx >= 0) {
      emitParsedBlock(buffer.slice(0, splitIdx), options.onEvent);
      buffer = buffer.slice(splitIdx + 2);
      splitIdx = buffer.indexOf("\n\n");
    }
  }
  const tail = buffer + decoder.decode();
  if (tail.trim()) {
    emitParsedBlock(tail, options.onEvent);
  }
}

export async function streamAgentSsePost(
  endpoint: string,
  payload: Record<string, unknown>,
  options: StreamAgentSseOptions,
): Promise<{ readonly receivedDone: boolean }> {
  let receivedDone = false;
  await streamSsePost(endpoint, payload, {
    signal: options.signal,
    onEvent: (event, data) => {
      if (!isKnownAgentSseEvent(event)) {
        return;
      }
      const validated = parseAgentSseEvent(event, data);
      if (!validated) {
        throw new ApiContractError(`Invalid agent SSE frame for event: ${event}`);
      }
      if (validated.event === "done") {
        receivedDone = true;
      }
      options.onEvent(validated);
    },
  });
  return { receivedDone };
}
