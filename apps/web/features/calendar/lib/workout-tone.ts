import type { BadgeVariant } from "@shared/ui/Badge";
import type { ActivitySummary } from "@shared/types/activity";
import type { CalendarEventDTO } from "@features/calendar/components/types";
import type { WeekDay } from "@features/calendar/lib/training-week";
import { getSportConfig } from "@shared/config/sport-config";

export type WorkoutDomain = "strain" | "warm" | "recovery" | "sleep" | "neutral";

export interface WorkoutToneStyle {
  readonly domain: WorkoutDomain;
  readonly badge: BadgeVariant;
  readonly dotClass: string;
  readonly barClass: string;
  readonly cardWash: string;
}

const DOMAIN_STYLE: Record<WorkoutDomain, WorkoutToneStyle> = {
  strain: {
    domain: "strain",
    badge: "info",
    dotClass: "bg-fill-strain",
    barClass: "bg-fill-strain",
    cardWash: "bg-tint-strain/55",
  },
  warm: {
    domain: "warm",
    badge: "warm",
    dotClass: "bg-fill-warm",
    barClass: "bg-fill-warm",
    cardWash: "bg-tint-warm/65",
  },
  recovery: {
    domain: "recovery",
    badge: "success",
    dotClass: "bg-fill-recovery",
    barClass: "bg-fill-recovery",
    cardWash: "bg-tint-recovery/50",
  },
  sleep: {
    domain: "sleep",
    badge: "sleep",
    dotClass: "bg-fill-sleep",
    barClass: "bg-fill-sleep",
    cardWash: "bg-tint-sleep/50",
  },
  neutral: {
    domain: "neutral",
    badge: "neutral",
    dotClass: "bg-text-muted",
    barClass: "bg-fill-strain",
    cardWash: "bg-surface-subtle/85",
  },
};

function classifyKeyword(text: string): WorkoutDomain | null {
  const lower = text.toLowerCase();
  if (
    lower.includes("interval") ||
    lower.includes("vo2") ||
    lower.includes("threshold") ||
    lower.includes("tempo") ||
    lower.includes("repetition") ||
    lower.includes("race") ||
    lower.includes("质量") ||
    lower.includes("间歇") ||
    lower.includes("阈值") ||
    lower.includes("节奏") ||
    lower.includes("比赛") ||
    lower.includes("冲刺")
  ) {
    return "warm";
  }
  if (
    lower.includes("recovery") ||
    lower.includes("walk") ||
    lower.includes("恢复") ||
    lower.includes("散步")
  ) {
    return "recovery";
  }
  if (
    lower.includes("weight") ||
    lower.includes("strength") ||
    lower.includes("workout") ||
    lower.includes("力量")
  ) {
    return "warm";
  }
  if (
    lower.includes("long") ||
    lower.includes("easy") ||
    lower.includes("endurance") ||
    lower.includes("marathon") ||
    lower.includes("run") ||
    lower.includes("轻松") ||
    lower.includes("长距离") ||
    lower.includes("有氧") ||
    lower.includes("耐力")
  ) {
    return "strain";
  }
  return null;
}

export function toneStyle(domain: WorkoutDomain): WorkoutToneStyle {
  return DOMAIN_STYLE[domain];
}

export function workoutDomainFromActivity(
  activity: Pick<ActivitySummary, "sport" | "name" | "is_race">,
  classificationName?: string | null,
): WorkoutDomain {
  if (activity.is_race) return "warm";
  const cfg = getSportConfig(activity.sport);
  if (cfg.isStrength) return "warm";
  const fromCls = classificationName ? classifyKeyword(classificationName) : null;
  if (fromCls) return fromCls;
  const fromName = activity.name ? classifyKeyword(activity.name) : null;
  if (fromName) return fromName;
  if (cfg.isRun || cfg.family === "cycling") return "strain";
  return "neutral";
}

export function workoutDomainFromEvent(event: Pick<CalendarEventDTO, "name" | "training_type" | "sport_type" | "workout_prescription">): WorkoutDomain {
  const probe = `${event.training_type ?? ""} ${event.workout_prescription?.type ?? ""} ${event.name ?? ""} ${event.sport_type ?? ""}`;
  return classifyKeyword(probe) ?? "strain";
}

export function workoutDomainFromDay(day: WeekDay): WorkoutDomain {
  const race = day.activities.some((a) => a.is_race);
  if (race) return "warm";
  for (const act of day.activities) {
    const dom = workoutDomainFromActivity(act);
    if (dom === "warm") return "warm";
  }
  if (day.activities.length > 0) return workoutDomainFromActivity(day.activities[0]!);
  if (day.events.length > 0) return workoutDomainFromEvent(day.events[0]!);
  return "neutral";
}
