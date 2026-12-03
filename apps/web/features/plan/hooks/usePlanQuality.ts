"use client";

import useSWR from "swr";
import { callOrvalValidated } from "@shared/api/orval-adapter";
import { getPlanQualityApiV1InsightsPlanQualityGet } from "@shared/api/generated/clients";
import * as Generated from "@shared/api/generated/model";

export interface PlanQualityResponse {
  grade: "A" | "B" | "C" | "D" | "F" | null;
  score: number;
  message: string;
  actualTss: number | null;
  plannedTss: number | null;
  actualSessions: number;
  plannedSessions: number;
  concerns: string[];
}

export interface PlanQualityRange {
  readonly from: string;
  readonly to: string;
}

interface UsePlanQualityResult {
  data: PlanQualityResponse | null;
  loading: boolean;
  error: string | null;
}

function mapGrade(grade: string): PlanQualityResponse["grade"] {
  switch (grade) {
    case "A":
    case "B":
    case "C":
    case "D":
    case "F":
      return grade;
    case "B+":
      return "B";
    default:
      return null;
  }
}

function mapPlanQuality(raw: Generated.PlanQualityResponseOutput): PlanQualityResponse {
  return {
    grade: mapGrade(raw.grade),
    score: raw.score,
    message: raw.message,
    // Older servers only report partial sums. Do not use them as period totals.
    actualTss: raw.load_comparison?.actual_tss ?? null,
    plannedTss: raw.load_comparison?.planned_tss ?? null,
    // Legacy API names count all activities and plan entries, not matched key workouts.
    actualSessions: raw.key_sessions_completed,
    plannedSessions: raw.key_sessions_total,
    concerns: raw.concerns,
  };
}

export function usePlanQuality(range?: PlanQualityRange): UsePlanQualityResult {
  const swrKey = range
    ? (["/insights/plan-quality", range.from, range.to] as const)
    : (["/insights/plan-quality"] as const);

  const { data, error, isLoading } = useSWR<PlanQualityResponse>(
    swrKey,
    {
      fetcher: () =>
        callOrvalValidated(
          (f) =>
            getPlanQualityApiV1InsightsPlanQualityGet(
              range ? { from: range.from, to: range.to } : {},
              {},
              f,
            ),
          Generated.PlanQualityResponse,
        ).then(mapPlanQuality),
    },
  );

  return { data: data ?? null, loading: isLoading, error: error?.message ?? null };
}
