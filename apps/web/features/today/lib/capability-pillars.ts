import { NO_VALUE } from "@shared/lib/use-data-state";
import type { Goal } from "@shared/types/goals";
import type { IntensityPoint } from "@features/performance/components/PerformanceIntensity";
import type { PlanQualityResponse } from "@features/plan/hooks/usePlanQuality";
import { vdotFromPerformance, type DistanceEquivalenceRow } from "./vdot-equivalence";

export interface KineticChainSummaryInput {
  readonly chains: readonly {
    readonly key: string;
    readonly label: string;
    readonly hard_sets: number;
    readonly target_sets: number;
  }[];
}

export interface CapabilityPillarItem {
  readonly key: "aerobic" | "endurance" | "polarization" | "strength" | "adherence";
  readonly title: string;
  readonly valueText: string;
  readonly targetText: string;
  readonly pct: number | null;
  readonly status: "ok" | "warn" | "missing";
  readonly isBottleneck: boolean;
}

export interface BuildCapabilityPillarsInput {
  readonly vdot: number | null | undefined;
  readonly primaryGoal: Goal | null;
  readonly equivalenceRows: readonly DistanceEquivalenceRow[];
  readonly intensityPoints28d: readonly IntensityPoint[];
  readonly kineticChains14d: KineticChainSummaryInput | null;
  readonly planQuality28d: PlanQualityResponse | null;
}

export function buildCapabilityPillars({
  vdot,
  primaryGoal,
  equivalenceRows,
  intensityPoints28d,
  kineticChains14d,
  planQuality28d,
}: BuildCapabilityPillarsInput): CapabilityPillarItem[] {
  const goalVdot =
    primaryGoal?.race_distance_m != null && primaryGoal?.race_target_time_s != null
      ? vdotFromPerformance(primaryGoal.race_distance_m, primaryGoal.race_target_time_s)
      : null;

  const aerobic: Omit<CapabilityPillarItem, "isBottleneck"> =
    vdot != null && Number.isFinite(vdot)
      ? (() => {
          const pct = goalVdot != null && goalVdot > 0
            ? Math.min(100, Math.round((vdot / goalVdot) * 100))
            : Math.min(100, Math.max(25, Math.round((vdot / 70) * 100)));
          const warn = goalVdot != null && goalVdot - vdot > 3;
          return {
            key: "aerobic",
            title: "有氧跑力 · VDOT",
            valueText: vdot.toFixed(1),
            targetText: goalVdot != null ? `目标 ${goalVdot.toFixed(1)}` : "已建立阈值跑力",
            pct,
            status: warn ? "warn" : "ok",
          };
        })()
      : {
          key: "aerobic",
          title: "有氧跑力 · VDOT",
          valueText: NO_VALUE,
          targetText: "需阈值配速或近期实测",
          pct: null,
          status: "missing",
        };

  const shortVdots = equivalenceRows
    .filter((r) => (r.key === "5k" || r.key === "10k") && r.pbVdot != null)
    .map((r) => r.pbVdot!);
  const longVdots = equivalenceRows
    .filter((r) => (r.key === "hm" || r.key === "fm") && r.pbVdot != null)
    .map((r) => r.pbVdot!);

  const endurance: Omit<CapabilityPillarItem, "isBottleneck"> =
    shortVdots.length > 0 && longVdots.length > 0
      ? (() => {
          const shortBest = Math.max(...shortVdots);
          const longBest = Math.max(...longVdots);
          const retentionPct = Math.max(0, Math.min(105, Math.round((longBest / shortBest) * 100)));
          return {
            key: "endurance",
            title: "长距离耐力 · 保留率",
            valueText: `${retentionPct}%`,
            targetText: retentionPct < 92 ? "耐力略逊于速度基准" : "短长距离结构均衡",
            pct: Math.min(100, retentionPct),
            status: retentionPct < 92 ? "warn" : "ok",
          };
        })()
      : {
          key: "endurance",
          title: "长距离耐力 · 保留率",
          valueText: NO_VALUE,
          targetText: "需短长距离实测对照",
          pct: null,
          status: "missing",
        };

  const totals = intensityPoints28d.reduce(
    (acc, p) => {
      const z12 = (p.zoneSeconds[0] ?? 0) + (p.zoneSeconds[1] ?? 0);
      const sum = p.zoneSeconds.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
      return { low: acc.low + z12, total: acc.total + sum };
    },
    { low: 0, total: 0 },
  );

  const polarization: Omit<CapabilityPillarItem, "isBottleneck"> =
    totals.total > 0
      ? (() => {
          const lowPct = Math.round((totals.low / totals.total) * 100);
          return {
            key: "polarization",
            title: "强度极化 · 80/20",
            valueText: `${lowPct}% 低强`,
            targetText: "目标 ≥80% Z1–Z2",
            pct: Math.min(100, Math.round((lowPct / 80) * 100)),
            status: lowPct < 70 ? "warn" : "ok",
          };
        })()
      : {
          key: "polarization",
          title: "强度极化 · 80/20",
          valueText: NO_VALUE,
          targetText: "近 28 天暂无心率区间",
          pct: null,
          status: "missing",
        };

  const chains = kineticChains14d?.chains ?? null;
  const strength: Omit<CapabilityPillarItem, "isBottleneck"> =
    chains && chains.length > 0
      ? (() => {
          const covered = chains.filter((c) => c.hard_sets > 0).length;
          const missing = chains.filter((c) => c.hard_sets <= 0).map((c) => c.label);
          return {
            key: "strength",
            title: "力量均衡 · 14天动力链",
            valueText: `${covered}/${chains.length} 链`,
            targetText: missing.length > 0 ? `缺 ${missing.slice(0, 2).join(" / ")}` : "5 大动力链已覆盖",
            pct: Math.round((covered / chains.length) * 100),
            status: covered < 4 ? "warn" : "ok",
          };
        })()
      : {
          key: "strength",
          title: "力量均衡 · 14天动力链",
          valueText: NO_VALUE,
          targetText: "近 14 天暂无力量记录",
          pct: null,
          status: "missing",
        };

  const adherence: Omit<CapabilityPillarItem, "isBottleneck"> =
    planQuality28d && planQuality28d.key_sessions_total > 0
      ? (() => {
          const pct = Math.min(
            100,
            Math.round((planQuality28d.key_sessions_completed / planQuality28d.key_sessions_total) * 100),
          );
          return {
            key: "adherence",
            title: "计划执行 · 4周达成",
            valueText: `${pct}%`,
            targetText: `${planQuality28d.key_sessions_completed}/${planQuality28d.key_sessions_total} 关键课`,
            pct,
            status: pct < 70 ? "warn" : "ok",
          };
        })()
      : planQuality28d && planQuality28d.target_tss > 0
        ? (() => {
            const pct = Math.min(
              100,
              Math.round((planQuality28d.weekly_tss / planQuality28d.target_tss) * 100),
            );
            return {
              key: "adherence",
              title: "计划执行 · 4周达成",
              valueText: `${pct}%`,
              targetText: `${Math.round(planQuality28d.weekly_tss)}/${Math.round(planQuality28d.target_tss)} TSS`,
              pct,
              status: pct < 70 ? "warn" : "ok",
            };
          })()
        : {
            key: "adherence",
            title: "计划执行 · 4周达成",
            valueText: NO_VALUE,
            targetText: "暂无在执行训练计划",
            pct: null,
            status: "missing",
          };

  const rows = [aerobic, endurance, polarization, strength, adherence];
  let bottleneckKey: CapabilityPillarItem["key"] | null = null;
  let lowestWarnPct = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    if (row.status === "warn") {
      const score = row.pct ?? 0;
      if (score < lowestWarnPct) {
        lowestWarnPct = score;
        bottleneckKey = row.key;
      }
    }
  }

  return rows.map((row) => ({
    ...row,
    isBottleneck: row.key === bottleneckKey,
  }));
}
