import type { CalendarEvent } from "./types";

export type SegmentKind = "warmup" | "work" | "steady" | "recovery" | "cooldown";

export interface ProfileSegment {
  readonly id: string;
  readonly kind: SegmentKind;
  readonly label: string;
  readonly detailLabel: string;
  readonly durationMin: number;
  readonly startMin: number;
  readonly endMin: number;
  /** 0..1 relative intensity used for profile bar height. */
  readonly intensity: number;
  readonly pace?: string | null;
  readonly targetHr?: string | null;
  readonly repIndex?: number;
  readonly repTotal?: number;
}

interface RawStep {
  readonly phase?: string;
  readonly label?: string;
  readonly duration_min?: number | null;
  readonly target_pace?: string | null;
  readonly target_hr?: string | null;
}

const INTERVAL_PATTERN = /(\d+)\s*[×x*]\s*(\d+(?:\.\d+)?)\s*(分钟|min|m)?/i;
const REST_PATTERN = /休\s*(\d+(?:\.\d+)?)\s*(分钟|min|m)?/i;

function classifyStep(step: RawStep): SegmentKind {
  const text = `${step.phase ?? ""} ${step.label ?? ""}`.toLowerCase();
  if (/热身|warm/.test(text)) return "warmup";
  if (/冷身|放松|cool/.test(text)) return "cooldown";
  // Check work keywords BEFORE rest keywords: "3×10分钟 阈值间歇（休 2分钟）" is work, not recovery.
  if (/阈值|间歇|节奏|速度|主课|冲刺|无氧|threshold|interval|tempo|vo2/.test(text)) return "work";
  if (/休|恢复|recovery|jog|轻松/.test(text)) return "recovery";
  return "steady";
}

const KIND_LABEL: Record<SegmentKind, string> = {
  work: "强度",
  steady: "持续",
  warmup: "热身",
  cooldown: "冷身",
  recovery: "恢复",
};

function intensityForKind(kind: SegmentKind): number {
  switch (kind) {
    case "work":
      return 1;
    case "steady":
      return 0.62;
    case "warmup":
      return 0.4;
    case "cooldown":
      return 0.34;
    case "recovery":
      return 0.22;
  }
}

function toMin(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Convert raw prescription steps into a continuous, timed intensity profile. */
export function buildWorkoutProfile(workout: CalendarEvent | null | undefined): readonly ProfileSegment[] {
  const steps = workout?.prescription?.steps ?? [];
  if (!steps.length) return [];
  const segments: ProfileSegment[] = [];
  let cursor = 0;

  const push = (seg: Omit<ProfileSegment, "id" | "startMin" | "endMin">) => {
    const startMin = toMin(cursor);
    const endMin = toMin(cursor + seg.durationMin);
    cursor = endMin;
    segments.push({ ...seg, id: `seg-${segments.length}`, startMin, endMin });
  };

  for (const step of steps) {
    const label = step.label || step.phase || "分段";
    const totalMin = Math.max(1, step.duration_min ?? 10);
    const kind = classifyStep(step);
    const intervalMatch = label.match(INTERVAL_PATTERN);
    const reps = intervalMatch ? parseInt(intervalMatch[1]!, 10) : 0;
    const workMin = intervalMatch ? parseFloat(intervalMatch[2]!) : 0;

    if (kind === "work" && reps >= 2 && workMin > 0) {
      const restMatch = label.match(REST_PATTERN) ?? step.notes?.match(REST_PATTERN) ?? null;
      const explicitRest = restMatch ? parseFloat(restMatch[1]!) : null;
      // Scale rest proportionally when total duration is supplied and disagrees slightly.
      // Fit work and rest into totalMin so the profile always sums to the planned duration.
      const restGuess =
        explicitRest != null && totalMin - reps * workMin >= 0
          ? explicitRest
          : Math.max(0.5, (totalMin - reps * workMin) / Math.max(1, reps - 1));
      const effectiveWork = (totalMin - (reps - 1) * restGuess) / reps;

      for (let r = 0; r < reps; r++) {
        push({
          kind: "work",
          label: `第 ${r + 1}/${reps} 组 · 强度`,
          detailLabel: `${Math.round(effectiveWork * 10) / 10} 分钟强度`,
          durationMin: effectiveWork,
          intensity: intensityForKind("work"),
          pace: step.target_pace,
          targetHr: step.target_hr,
          repIndex: r + 1,
          repTotal: reps,
        });
        if (r < reps - 1 && restGuess > 0.2) {
          push({
            kind: "recovery",
            label: `组间恢复 ${r + 1}`,
            detailLabel: `${Math.round(restGuess * 10) / 10} 分钟慢走/慢跑`,
            durationMin: restGuess,
            intensity: intensityForKind("recovery"),
            pace: null,
            repIndex: r + 1,
            repTotal: reps - 1,
          });
        }
      }
      continue;
    }

    const restM = label.match(REST_PATTERN);
    if (kind === "recovery" && restM) {
      const restVal = parseFloat(restM[1]!);
      if (restVal > 0 && restVal < totalMin) {
        push({
          kind: "recovery",
          label,
          detailLabel: `${restVal} 分钟恢复`,
          durationMin: totalMin,
          intensity: intensityForKind("recovery"),
          pace: step.target_pace,
          targetHr: step.target_hr,
        });
        continue;
      }
    }

    push({
      kind,
      label,
      detailLabel: `${Math.round(totalMin * 10) / 10} 分钟${KIND_LABEL[kind]}`,
      durationMin: totalMin,
      intensity: intensityForKind(kind),
      pace: step.target_pace,
      targetHr: step.target_hr,
    });
  }

  return segments;
}
