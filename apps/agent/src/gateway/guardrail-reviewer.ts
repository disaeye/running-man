import { normalizeContext, type AssistantMessage } from "@earendil-works/pi-ai";
import { z } from "zod";
import {
  bindingToPiModel,
  createProtocolStreamFn,
  type ModelRouterCache,
} from "../runtime/model-router.js";
import type { ResolvedModelBinding } from "../store/types.js";
import type { GuardrailReviewDecision, GuardrailReviewer } from "./guardrails.js";

const ReviewDecisionSchema = z.object({
  decision: z.enum(["allow", "degrade", "uncertain"]),
});

const REVIEW_SYSTEM_PROMPT = [
  "You are a sports medicine safety classifier. Do NOT give medical advice.",
  "Given a runner message that matched a cautious symptom keyword, decide if it describes active/recent concerning symptoms requiring conservative training pause (`degrade`), clearly non-symptom metaphorical/historical mention (`allow`), or unclear context (`uncertain`).",
  'Respond ONLY with strict JSON: {"decision":"allow"} or {"decision":"degrade"} or {"decision":"uncertain"}.',
].join(" ");

function extractAssistantText(msg: AssistantMessage): string {
  return msg.content
    .filter((block): block is Extract<(typeof msg.content)[number], { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("");
}

export function parseReviewDecision(raw: string): GuardrailReviewDecision {
  const match = /\{[\s\S]*\}/.exec(raw.trim());
  if (!match) return "uncertain";
  try {
    const parsed = ReviewDecisionSchema.safeParse(JSON.parse(match[0]));
    return parsed.success ? parsed.data.decision : "uncertain";
  } catch {
    return "uncertain";
  }
}

function buildReviewerCallback(fastBinding: ResolvedModelBinding): GuardrailReviewer {
  const model = bindingToPiModel(fastBinding);
  const streamFn = createProtocolStreamFn();
  return async (input): Promise<GuardrailReviewDecision> => {
    const context = normalizeContext({
      systemPrompt: REVIEW_SYSTEM_PROMPT,
      messages: [{ role: "user", content: `category=${input.categoryKey}\nmessage=${input.message.slice(0, 600)}`, timestamp: Date.now() }],
    });
    const stream = streamFn(model, context, { apiKey: fastBinding.api_key, maxTokens: 48, signal: input.signal });
    const msg = await stream.result();
    if (msg.stopReason === "error" || msg.stopReason === "aborted") return "uncertain";
    return parseReviewDecision(extractAssistantText(msg));
  };
}

export async function createFastModelReviewer(
  routerCache: ModelRouterCache,
  fakeModel: boolean,
): Promise<GuardrailReviewer | undefined> {
  if (fakeModel) return undefined;
  const fastBinding = await routerCache.resolvePurpose("chat_fast");
  return fastBinding ? buildReviewerCallback(fastBinding) : undefined;
}
