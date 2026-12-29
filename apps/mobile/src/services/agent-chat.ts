import { parseAgentSseText, type AgentChatResult } from "../core/agent-sse";
import { rawRequest } from "./api-client";

export { parseAgentSseText, type AgentChatResult };

export async function sendAgentChatMessage(params: {
  readonly message: string;
  readonly sessionId?: string | null;
}): Promise<AgentChatResult> {
  const body = {
    ...(params.sessionId ? { session_id: params.sessionId } : {}),
    client_message_id: `mob_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    message: params.message,
  };

  const res = await rawRequest("/agent/chat", {
    method: "POST",
    headers: {
      Accept: "text/event-stream, application/json",
    },
    body: JSON.stringify(body),
  });

  const contentType = res.headers.get("content-type") ?? "";
  const text = await res.text();
  if (!res.ok) {
    let detail = `请求失败 (${res.status})`;
    try {
      const errJson = JSON.parse(text) as { detail?: string; error?: { message?: string }; message?: string };
      detail = errJson.error?.message || errJson.detail || errJson.message || detail;
    } catch {
      if (text.trim()) detail = text.trim().slice(0, 160);
    }
    throw new Error(detail);
  }

  if (contentType.includes("application/json")) {
    const data = JSON.parse(text) as {
      session_id?: string;
      reply?: string;
      content?: string;
      message?: string;
      draft_id?: string | null;
    };
    return {
      sessionId: data.session_id ?? params.sessionId ?? null,
      reply: data.reply || data.content || data.message || "教练已完成分析。",
      draftId: data.draft_id ?? null,
    };
  }

  return parseAgentSseText(text);
}
