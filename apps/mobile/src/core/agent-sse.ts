export interface AgentChatResult {
  readonly sessionId: string | null;
  readonly reply: string;
  readonly draftId: string | null;
}

export function parseAgentSseText(rawText: string): AgentChatResult {
  let sessionId: string | null = null;
  let draftId: string | null = null;
  let reply = "";
  let errorMsg: string | null = null;

  const blocks = rawText.replace(/\r\n/g, "\n").split("\n\n");
  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) continue;
    try {
      const parsed = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
      if (eventName === "session" && typeof parsed.session_id === "string") {
        sessionId = parsed.session_id;
      } else if (eventName === "text_delta" && typeof parsed.delta === "string") {
        reply += parsed.delta;
      } else if (eventName === "hitl_request" && typeof parsed.draft_id === "string") {
        draftId = parsed.draft_id;
      } else if (eventName === "error" && typeof parsed.message === "string") {
        errorMsg = parsed.message;
      }
    } catch {
      // Ignore malformed SSE comment or keepalive frames.
    }
  }

  if (errorMsg && !reply) {
    throw new Error(errorMsg);
  }
  return {
    sessionId,
    reply: reply.trim() || "教练已完成分析。",
    draftId,
  };
}
