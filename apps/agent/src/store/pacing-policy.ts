import {
  DEFAULT_PACING_POLICY,
  PROACTIVE_EVENT_RULES,
  type PacingPolicyConfig,
  type ProactiveEventRule,
  type ProactiveSeverity,
} from "../generated/pacing.js";
import type { PacingConfigOverride } from "./types.js";

/**
 * Reliable domain facts & account lifecycle events NEVER go through proactive pacing.
 */
export const FACT_EVENT_TYPES: ReadonlySet<string> = new Set([
  "account_deleted",
  "plan_committed",
  "plan_manually_changed",
  "plan_adjustment_applied",
  "plan_adjustment_rejected",
]);

export interface MergedPacingPolicy extends PacingPolicyConfig {
  readonly enabled_events: Readonly<Record<string, boolean>>;
}

export type PacingSuppressionReason =
  | "disabled"
  | "quiet_hours"
  | "daily_cap"
  | "min_gap"
  | "low_value";

export type PacingDecision =
  | { readonly action: "enqueue" }
  | { readonly action: "drop"; readonly reason: PacingSuppressionReason };

const SEVERITY_RANK: Record<ProactiveSeverity, number> = {
  info: 0,
  warning: 1,
  high: 2,
};

const RULE_MAP = new Map<string, ProactiveEventRule>(
  PROACTIVE_EVENT_RULES.map((rule) => [rule.event_type, rule]),
);

function parseSeverity(raw: string): number {
  if (raw === "high" || raw === "critical") return SEVERITY_RANK.high;
  if (raw === "warning" || raw === "medium") return SEVERITY_RANK.warning;
  return SEVERITY_RANK.info;
}

export function mergePacingPolicy(override?: PacingConfigOverride): MergedPacingPolicy {
  return {
    daily_cap: override?.daily_cap ?? DEFAULT_PACING_POLICY.daily_cap,
    quiet_hours: override?.quiet_hours ?? DEFAULT_PACING_POLICY.quiet_hours,
    min_gap_minutes: override?.min_gap_minutes ?? DEFAULT_PACING_POLICY.min_gap_minutes,
    enabled_events: override?.enabled_events ?? {},
  };
}

export function isQuietHour(hour: number, quietHours: readonly [number, number]): boolean {
  const [start, end] = quietHours;
  if (start === end) return false;
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}

function passesEventValueRule(
  eventType: string,
  severity: string,
  enabledMap: Readonly<Record<string, boolean>>,
): boolean {
  const rule = RULE_MAP.get(eventType);
  if (!rule) return false;
  const enabled = enabledMap[eventType] ?? rule.default_enabled;
  if (!enabled) return false;
  return parseSeverity(severity) >= SEVERITY_RANK[rule.min_severity];
}

function withinMinGap(lastDeliveredAt: string | null, minGapMinutes: number, nowMs: number): boolean {
  if (!lastDeliveredAt) return false;
  const lastMs = Date.parse(lastDeliveredAt);
  if (!Number.isFinite(lastMs)) return false;
  return nowMs - lastMs < minGapMinutes * 60_000;
}

export function evaluateProactivePacing(input: {
  readonly agentEnabled: boolean;
  readonly eventType: string;
  readonly severity: string;
  readonly localHour: number;
  readonly deliveredToday: number;
  readonly lastDeliveredAt: string | null;
  readonly nowMs?: number;
  readonly override?: PacingConfigOverride;
}): PacingDecision {
  if (!input.agentEnabled) return { action: "drop", reason: "disabled" };
  const policy = mergePacingPolicy(input.override);
  if (!passesEventValueRule(input.eventType, input.severity, policy.enabled_events)) {
    return { action: "drop", reason: "low_value" };
  }
  if (isQuietHour(input.localHour, policy.quiet_hours)) {
    return { action: "drop", reason: "quiet_hours" };
  }
  if (input.deliveredToday >= policy.daily_cap) {
    return { action: "drop", reason: "daily_cap" };
  }
  if (withinMinGap(input.lastDeliveredAt, policy.min_gap_minutes, input.nowMs ?? Date.now())) {
    return { action: "drop", reason: "min_gap" };
  }
  return { action: "enqueue" };
}
