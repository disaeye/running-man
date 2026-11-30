"use client";

import { Card, PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { LinearGauge, type LinearGaugeBand } from "@shared/ui/LinearGauge";
import { ProportionBar } from "@shared/ui/ProportionBar";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { formatZoneRange, metricZones, zoneFor, type ZoneTone } from "@shared/lib/metric-zone";
import { usePmcData } from "@features/pmc/hooks/usePmcData";
import { useIntensityDistribution } from "@features/performance/hooks/useIntensityDistribution";
import { useWellness } from "@features/health/hooks/useWellness";
import { useZoneOverrides } from "@features/settings/hooks/useZoneOverrides";
import { usePlanQuality } from "@features/plan/hooks/usePlanQuality";
import { summarizeIntensity } from "@features/analysis/lib/intensity-summary";
import { WeeklyDistanceCard } from "./WeeklyDistanceCard";
import { AnalysisRecoveryComparison } from "./AnalysisRecoveryComparison";
import { AnalysisPlanAdherenceCard } from "./AnalysisPlanAdherenceCard";

const HR_ZONE_LABELS = ["恢复", "有氧", "节奏", "阈值", "无氧"] as const;

const ZONE_BADGE_VARIANT: Readonly<Record<ZoneTone, BadgeVariant>> = {
  safe: "success",
  caution: "warning",
  danger: "error",
  neutral: "neutral",
};

const ACWR_BANDS: readonly LinearGaugeBand[] = [
  { key: "under", fromPct: 0, toPct: 40, toneClass: "bg-fill-warm/75" },
  { key: "sweet", fromPct: 40, toPct: 65, toneClass: "bg-fill-recovery/90" },
  { key: "caution", fromPct: 65, toPct: 75, toneClass: "bg-fill-strain/85" },
  { key: "danger", fromPct: 75, toPct: 100, toneClass: "bg-z5/85" },
];

const TSB_BANDS: readonly LinearGaugeBand[] = [
  { key: "fatigue", fromPct: 0, toPct: 25, toneClass: "bg-z5/85" },
  { key: "optimal", fromPct: 25, toPct: 62.5, toneClass: "bg-fill-recovery/90" },
  { key: "fresh", fromPct: 62.5, toPct: 100, toneClass: "bg-fill-recovery/55" },
];

function zoneRangeLabel(zone: { min_value: number; max_value: number | null } | undefined): string {
  if (!zone) return NO_VALUE;
  return zone.max_value == null ? `${zone.min_value}+` : `${zone.min_value}–${zone.max_value}`;
}

export function AnalysisLoadRecovery({ from, to, focus }: { from: string; to: string; focus?: string }) {
  const pmc = usePmcData(from, to);
  const wellness = useWellness(from, to);
  const intensity = useIntensityDistribution(from, to);
  const planQuality = usePlanQuality(from && to ? { from, to } : undefined);
  const zonesConfig = useZoneOverrides();

  const { percentages: zones, lowPct, hasData: hasIntensity } = summarizeIntensity(intensity.data);
  const hrZones = zonesConfig.zones?.hr_zones ?? [];
  const pmcLabels = pmc.data.map((point) => point.day.slice(5));
  const latestPmc = pmc.data.at(-1) ?? null;
  const tsbZone = zoneFor("tsb", latestPmc?.tsb);
  const atlZone = zoneFor("atl", latestPmc?.atl);
  const acwrZone = zoneFor("acwr", latestPmc?.acwr);
  const tsbSafeBand = metricZones("tsb").find((z) => z.tone === "safe" && Number.isFinite(z.min) && Number.isFinite(z.max));
  const acwrSafeBand = metricZones("acwr").find((z) => z.tone === "safe");
  const tsbBandSummary = tsbSafeBand ? formatZoneRange(tsbSafeBand, 0) : "-20 到 10";
  const acwrBandSummary = acwrSafeBand ? formatZoneRange(acwrSafeBand, 2) : "0.80–1.30";

  const summaryItems: readonly StatItem[] = [
    {
      key: "ctl",
      label: "CTL 体能",
      tone: "strain",
      value: latestPmc?.ctl != null ? latestPmc.ctl.toFixed(1) : null,
      delta: "42 天慢性负荷",
      termKey: "CTL",
    },
    {
      key: "atl",
      label: "ATL 疲劳",
      tone: atlZone?.tone === "caution" || atlZone?.tone === "danger" ? "warm" : "sleep",
      value: latestPmc?.atl != null ? latestPmc.atl.toFixed(1) : null,
      delta: "7 天急性负荷",
      termKey: "ATL",
    },
    {
      key: "tsb",
      label: "TSB 状态",
      tone: tsbZone?.tone === "caution" || tsbZone?.tone === "danger" ? "warm" : "recovery",
      value: latestPmc?.tsb != null ? `${latestPmc.tsb >= 0 ? "+" : ""}${latestPmc.tsb.toFixed(1)}` : null,
      delta: `${tsbSafeBand?.label ?? "平衡"} ${tsbBandSummary}`,
      deltaTone: tsbZone?.tone === "safe" ? "positive" : tsbZone?.tone === "danger" ? "negative" : tsbZone?.tone === "caution" ? "warn" : undefined,
      termKey: "TSB",
    },
    {
      key: "acwr",
      label: "ACWR 负荷比",
      tone: acwrZone?.tone === "caution" || acwrZone?.tone === "danger" ? "warm" : "strain",
      value: latestPmc?.acwr != null ? latestPmc.acwr.toFixed(2) : null,
      delta: `安全甜区 ${acwrBandSummary}`,
      deltaTone:
        acwrZone?.tone === "safe"
          ? "positive"
          : acwrZone?.tone === "danger"
            ? "negative"
            : acwrZone?.tone === "caution"
              ? "warn"
              : undefined,
      termKey: "ACWR",
    },
  ];

  const acwrPct = latestPmc?.acwr != null ? (latestPmc.acwr / 2.0) * 100 : null;
  const tsbPct = latestPmc?.tsb != null ? ((latestPmc.tsb + 40) / 80) * 100 : null;

  return (
    <div className="space-y-4" data-testid="analysis-load">
      <Card padding="none">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2 text-subheadline font-semibold text-text-primary">
            <span aria-hidden="true" className="h-3.5 w-1 shrink-0 rounded-full bg-fill-strain" />
            <span>当前体能与负荷状态</span>
          </div>
          <div className="flex items-center gap-2">
            {tsbZone ? <Badge dot variant={ZONE_BADGE_VARIANT[tsbZone.tone]}>TSB {tsbZone.shortLabel}</Badge> : null}
            {acwrZone ? <Badge dot variant={ZONE_BADGE_VARIANT[acwrZone.tone]}>{acwrZone.label}</Badge> : null}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <StatStrip items={summaryItems} columns={4} bordered={false} />
        </div>
        <div className="grid grid-cols-1 gap-4 border-t border-border-subtle bg-surface-subtle/60 px-5 py-3.5 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-caption1">
              <span className="font-medium text-text-secondary">ACWR 安全走廊 ({acwrBandSummary})</span>
              <span className="num font-semibold text-text-primary">
                {latestPmc?.acwr != null ? latestPmc.acwr.toFixed(2) : NO_VALUE}
              </span>
            </div>
            <LinearGauge
              valuePct={acwrPct}
              bands={ACWR_BANDS}
              leftLabel="0.0 偏低"
              centerLabel="0.80–1.30 最佳"
              rightLabel="2.0+ 高风险"
              ariaLabel="急慢性负荷比 ACWR 安全走廊刻度"
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-caption1">
              <span className="font-medium text-text-secondary">TSB 状态平衡带 ({tsbBandSummary})</span>
              <span className="num font-semibold text-text-primary">
                {latestPmc?.tsb != null ? `${latestPmc.tsb >= 0 ? "+" : ""}${latestPmc.tsb.toFixed(1)}` : NO_VALUE}
              </span>
            </div>
            <LinearGauge
              valuePct={tsbPct}
              bands={TSB_BANDS}
              leftLabel="-40 过劳"
              centerLabel={`${tsbBandSummary} ${tsbSafeBand?.label ?? "平衡"}`}
              rightLabel="+40 充分减量"
              ariaLabel="训练状态余额 TSB 区间刻度"
            />
          </div>
        </div>
      </Card>

      <PageCard
        title="训练负荷趋势 (PMC)"
        indicatorTone="strain"
        subtitle="慢性体能 CTL、急性疲劳 ATL 与状态余额 TSB"
      >
        {pmc.loading ? (
          <p className="py-10 text-caption1 text-text-muted" role="status">正在计算负荷曲线…</p>
        ) : pmc.error ? (
          <p className="py-10 text-caption1 text-error" role="alert">训练负荷加载失败：{pmc.error}</p>
        ) : (
          <TelemetryChart
            height={260}
            markZeroLine
            labels={pmcLabels}
            bars={{ label: "每日 TSS", colorKey: "dataEmphasis", data: pmc.data.map((point) => point.tss), format: (v) => v.toFixed(0) }}
            lines={[
              { data: pmc.data.map((point) => point.ctl), colorKey: "ctl", area: true, label: "CTL 体能", format: (v) => v.toFixed(1) },
              { data: pmc.data.map((point) => point.atl), colorKey: "atl", lineStyle: "dashed", label: "ATL 疲劳", format: (v) => v.toFixed(1) },
              { data: pmc.data.map((point) => point.tsb), colorKey: "tsb", lineStyle: "dotted", label: "TSB 状态", format: (v) => v.toFixed(1) },
            ]}
            emptyMessage="所选时段暂无负荷数据"
          />
        )}
      </PageCard>

      <PageGrid>
        <GridSpan span={6}>
          <WeeklyDistanceCard from={from} to={to} />
        </GridSpan>
        <GridSpan span={6}>
          <PageCard
            title="强度分布 · 心率区间"
            indicatorTone="strain"
            subtitle="Z1–Z2 有氧与高强度占比对照"
            className="h-full"
            action={<Badge dot variant={lowPct >= 75 ? "success" : "neutral"}>低强度 Z1–Z2 {hasIntensity ? `${lowPct}%` : NO_VALUE}</Badge>}
          >
            {intensity.loading ? (
              <p className="py-6 text-caption1 text-text-muted">正在读取心率区间分布…</p>
            ) : !hasIntensity ? (
              <p className="py-6 text-caption1 text-text-muted">所选时间范围内暂无包含心率流量的活动数据。</p>
            ) : (
              <div className="pt-2">
                <ProportionBar
                  ariaLabel="心率五区强度分布"
                  segments={zones.map((zone, index) => ({
                    key: `Z${index + 1}`,
                    label: `Z${index + 1} ${HR_ZONE_LABELS[index] ?? ""}`,
                    pct: zone,
                    colorClass: `bg-z${index + 1}`,
                    subLabel: zoneRangeLabel(hrZones[index]),
                  }))}
                />
              </div>
            )}
          </PageCard>
        </GridSpan>
      </PageGrid>

      <AnalysisRecoveryComparison
        loading={wellness.loading || pmc.loading}
        error={wellness.error ?? pmc.error}
        wellness={wellness.data}
        pmc={pmc.data}
      />

      {planQuality.data ? (
        <AnalysisPlanAdherenceCard
          planQuality={planQuality.data}
          highlight={focus === "adherence"}
        />
      ) : null}
    </div>
  );
}
