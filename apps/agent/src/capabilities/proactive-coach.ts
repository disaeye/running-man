import type pg from "pg";
import { evaluateProactivePacing } from "../store/pacing-policy.js";
import {
  appendProactiveAssistantMessage,
  countDeliveredToday,
  getLastDeliveredAt,
  recordProactiveDelivery,
} from "../store/proactive.js";
import { getRuntimeConfig } from "../store/runtime-config.js";
import { isAccountDeleted } from "../store/tombstone.js";

export interface ProactiveCoachJobInput {
  readonly athleteId: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly severity: string;
  readonly summary: string;
  readonly localHour?: number | undefined;
  readonly nowMs?: number | undefined;
}

export type ProactiveCoachOutcome =
  | { readonly action: "deleted" }
  | { readonly action: "suppressed"; readonly reason: string }
  | { readonly action: "delivered"; readonly sessionId: string; readonly messageId: string };

const EVENT_COPY: Record<string, string> = {
  notification_raised: "训练与恢复风险提醒",
  plan_adjustment_proposed: "课表待确认微调建议",
  workout_synced: "最新训练同步复盘提示",
  wellness_updated: "恢复指标变化提示",
  horizon_missed_session: "昨日计划课表未完成跟进",
  horizon_sync_stale: "运动设备同步确认提醒",
  horizon_race_countdown: "赛前关键倒计时节点提醒",
};

function buildFallbackMessage(input: ProactiveCoachJobInput): string {
  const title = EVENT_COPY[input.eventType] ?? "训练动态提醒";
  const detail = input.summary.trim() || "检测到新的训练与恢复状态变化，建议前往今日页面查看具体负荷与课表建议。";
  return `【${title}】\n\n${detail}`;
}

async function resolveMessageText(
  input: ProactiveCoachJobInput,
  generateCopy?: (prompt: string) => Promise<string | null>,
): Promise<string> {
  if (!generateCopy) return buildFallbackMessage(input);
  try {
    const generated = await generateCopy(
      `请用简洁、克制的中文向跑者发送一条主动训练提示（不超过120字，不要编造任何未给出的数字）：\n类型：${input.eventType}\n事件说明：${input.summary}`,
    );
    return generated?.trim() || buildFallbackMessage(input);
  } catch {
    return buildFallbackMessage(input);
  }
}

async function persistSuppressedDelivery(pool: pg.Pool, input: ProactiveCoachJobInput, reason: string): Promise<void> {
  await recordProactiveDelivery(pool, {
    athleteId: input.athleteId,
    eventId: input.eventId,
    eventType: input.eventType,
    status: "suppressed",
    suppressionReason: reason,
    summaryText: input.summary.slice(0, 240),
  });
}

async function deliverProactiveCopy(
  deps: { readonly pool: pg.Pool; readonly generateCopy?: (prompt: string) => Promise<string | null> },
  input: ProactiveCoachJobInput,
): Promise<ProactiveCoachOutcome> {
  const contentText = await resolveMessageText(input, deps.generateCopy);
  const posted = await appendProactiveAssistantMessage(deps.pool, {
    athleteId: input.athleteId,
    title: EVENT_COPY[input.eventType] ?? "主动教练提醒",
    contentText,
  });
  await recordProactiveDelivery(deps.pool, {
    athleteId: input.athleteId, eventId: input.eventId, eventType: input.eventType,
    status: "delivered", channel: "in_app", sessionId: posted.sessionId, messageId: posted.messageId,
    summaryText: contentText.slice(0, 240),
  });
  return { action: "delivered", sessionId: posted.sessionId, messageId: posted.messageId };
}

export async function runProactiveCoachJob(
  deps: { readonly pool: pg.Pool; readonly generateCopy?: (prompt: string) => Promise<string | null> },
  input: ProactiveCoachJobInput,
): Promise<ProactiveCoachOutcome> {
  if (await isAccountDeleted(deps.pool, input.athleteId)) return { action: "deleted" };
  const nowMs = input.nowMs ?? Date.now();
  const sinceIso = new Date(nowMs - 24 * 3600 * 1000).toISOString();
  const [config, deliveredToday, lastDeliveredAt] = await Promise.all([
    getRuntimeConfig(deps.pool),
    countDeliveredToday(deps.pool, input.athleteId, sinceIso),
    getLastDeliveredAt(deps.pool, input.athleteId),
  ]);
  const decision = evaluateProactivePacing({
    agentEnabled: config.agent_enabled, eventType: input.eventType, severity: input.severity,
    localHour: input.localHour ?? new Date(nowMs).getUTCHours(),
    deliveredToday, lastDeliveredAt, nowMs, ...(config.pacing_json ? { override: config.pacing_json } : {}),
  });
  if (decision.action === "drop") {
    await persistSuppressedDelivery(deps.pool, input, decision.reason);
    return { action: "suppressed", reason: decision.reason };
  }
  return deliverProactiveCopy(deps, input);
}
