"use client";

import { Card, InsetGroup, PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { StatStrip, type StatItem } from "@shared/ui/StatStrip";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { LinearGauge, type LinearGaugeBand } from "@shared/ui/LinearGauge";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { formatZoneRange, metricZones, zoneFor, type ZoneTone } from "@shared/lib/metric-zone";
import { usePmcData } from "@features/pmc/hooks/usePmcData";
import { useIntensityDistribution } from "@features/performance/hooks/useIntensityDistribution";
import { useWellness } from "@features/health/hooks/useWellness";
import { usePlanQuality } from "@features/plan/hooks/usePlanQuality";
import { summarizeIntensity } from "@features/analysis/lib/intensity-summary";
import { WeeklyDistanceCard } from "./WeeklyDistanceCard";
import { AnalysisRecoveryComparison } from "./AnalysisRecoveryComparison";
import { AnalysisPlanAdherenceCard } from "./AnalysisPlanAdherenceCard";
import { IntensityDonut } from "./IntensityDonut";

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
  { key: "caution", fromPct: 65, toPct: 75, toneClass: "bg-chart-load/85" },
  { key: "danger", fromPct: 75, toPct: 100, toneClass: "bg-z5/85" },
];

const TSB_BANDS: readonly LinearGaugeBand[] = [
  { key: "fatigue", fromPct: 0, toPct: 25, toneClass: "bg-z5/85" },
  { key: "optimal", fromPct: 25, toPct: 62.5, toneClass: "bg-fill-recovery/90" },
  { key: "fresh", fromPct: 62.5, toPct: 100, toneClass: "bg-fill-recovery/55" },
];

export function AnalysisLoadRecovery({ from, to, focus }: { from: string; to: string; focus?: string }) {
  const pmc = usePmcData(from, to);
  const wellness = useWellness(from, to);
  const intensity = useIntensityDistribution(from, to);
  const planQuality = usePlanQuality(from && to ? { from, to } : undefined);
  const { percentages: zones, lowPct, hasData: hasIntensity } = summarizeIntensity(intensity.data);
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
    },
    {
      key: "atl",
      label: "ATL 疲劳",
      tone: atlZone?.tone === "caution" || atlZone?.tone === "danger" ? "warm" : "sleep",
      value: latestPmc?.atl != null ? latestPmc.atl.toFixed(1) : null,
    },
  ];

  const acwrPct = latestPmc?.acwr != null ? (latestPmc.acwr / 2.0) * 100 : null;
  const tsbPct = latestPmc?.tsb != null ? ((latestPmc.tsb + 40) / 80) * 100 : null;

  return (
    <div className="space-y-4" data-testid="analysis-load">
      <Card padding="md" className="space-y-4" data-testid="analysis-load-status">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-callout font-semibold tracking-tight text-text-primary">
            当前体能与负荷状态
          </h2>
          <div className="flex items-center gap-2">
            {tsbZone ? <Badge dot variant={ZONE_BADGE_VARIANT[tsbZone.tone]}>TSB {tsbZone.shortLabel}</Badge> : null}
            {acwrZone ? <Badge dot variant={ZONE_BADGE_VARIANT[acwrZone.tone]}>{acwrZone.label}</Badge> : null}
          </div>
        </div>
        <StatStrip items={summaryItems} columns={2} bordered={false} />
        <InsetGroup className="grid grid-cols-1 gap-4 bg-surface-subtle/80 px-4 py-3 md:grid-cols-2">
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
        </InsetGroup>
      </Card>

      <PageCard
        title="训练负荷趋势 (PMC)"
        indicatorTone="strain"
      >
        {pmc.loading ? (
          <p className="py-10 text-caption1 text-text-muted" role="status">正在计算负荷曲线…</p>
        ) : pmc.error ? (
          <p className="py-10 text-caption1 text-error" role="alert">训练负荷加载失败：{pmc.error}</p>
        ) : (
          <TelemetryChart
            height="standard"
            title="负荷与恢复"
            markZeroLine
            labels={pmcLabels}
            bars={{ label: "每日 TSS", colorKey: "series1", data: pmc.data.map((point) => point.tss), format: (v) => v.toFixed(0) }}
            lines={[
              { data: pmc.data.map((point) => point.ctl), colorKey: "series2", area: true, label: "CTL 体能", format: (v) => v.toFixed(1) },
              { data: pmc.data.map((point) => point.atl), colorKey: "series3", lineStyle: "dashed", label: "ATL 疲劳", format: (v) => v.toFixed(1) },
              { data: pmc.data.map((point) => point.tsb), colorKey: "series4", lineStyle: "dotted", label: "TSB 状态", format: (v) => v.toFixed(1) },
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
            subtitle="按有连续心率采样的时段统计"
            indicatorTone="strain"
            className="h-full"
          >
            {intensity.loading ? (
              <p className="py-6 text-caption1 text-text-muted">正在读取心率区间分布…</p>
            ) : intensity.error || !hasIntensity ? (
              <p className="py-6 text-caption1 text-text-muted">
                {intensity.error ? "暂时无法读取心率分区" : "所选时段暂无连续心率采样"}
              </p>
            ) : (
              <div className="pt-1">
                <IntensityDonut
                  lowPct={lowPct}
                  ariaLabel="心率五区强度分布"
                  segments={zones.map((zone, index) => ({
                    key: `Z${index + 1}`,
                    label: `Z${index + 1} ${HR_ZONE_LABELS[index] ?? ""}`,
                    pct: zone,
                    colorVar: `var(--color-zone-${index + 1})`,
                    dotClass: `bg-z${index + 1}`,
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
