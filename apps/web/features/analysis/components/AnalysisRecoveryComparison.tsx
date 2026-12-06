"use client";

import { DisclosureCard } from "@shared/ui/DisclosureCard";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import type { WellnessPoint } from "@features/health/hooks/useWellness";
import type { PmcPoint } from "@features/pmc/hooks/usePmcData";

export function AnalysisRecoveryComparison({
  loading,
  error,
  wellness,
  pmc,
}: {
  readonly loading: boolean;
  readonly error: string | null;
  readonly wellness: readonly WellnessPoint[];
  readonly pmc: readonly PmcPoint[];
}) {
  const wellnessByDay = new Map(wellness.map((point) => [point.day, point]));
  const mergedDays = pmc.length > 0 ? pmc.map((p) => p.day) : wellness.map((p) => p.day);
  const tssByDay = new Map(pmc.map((p) => [p.day, p.tss]));
  const labels = mergedDays.map((day) => day.slice(5));

  const panels = [
    {
      key: "tss",
      title: "每日训练负荷",
      colorKey: "series1" as const,
      data: mergedDays.map((day) => tssByDay.get(day) ?? 0),
      format: (v: number) => `${v.toFixed(0)}`,
    },
    {
      key: "hrv",
      title: "心率变异性 HRV",
      colorKey: "series2" as const,
      data: mergedDays.map((day) => wellnessByDay.get(day)?.hrv ?? null),
      format: (v: number) => `${v.toFixed(0)} ms`,
    },
    {
      key: "rhr",
      title: "静息心率",
      colorKey: "series3" as const,
      data: mergedDays.map((day) => wellnessByDay.get(day)?.resting_hr ?? null),
      format: (v: number) => `${v.toFixed(0)} bpm`,
    },
    {
      key: "sleep",
      title: "睡眠时长",
      colorKey: "series4" as const,
      data: mergedDays.map((day) => {
        const secs = wellnessByDay.get(day)?.sleep_secs;
        return secs != null ? secs / 3600 : null;
      }),
      format: (v: number) => `${v.toFixed(1)} h`,
    },
  ];

  return (
    <DisclosureCard title="负荷 × 恢复对照" summary="每日 TSS · HRV · 静息心率 · 睡眠">
      {loading ? (
        <p className="py-4 text-caption1 text-text-muted" role="status">正在加载负荷与恢复数据…</p>
      ) : error ? (
        <p className="py-4 text-caption1 text-error" role="alert">{error}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {panels.map((panel) => (
            <div key={panel.key} className="space-y-1.5 rounded-lg border border-border-subtle bg-surface-overlay/50 p-3">
              <div className="text-caption1 font-medium text-text-secondary">{panel.title}</div>
              <TelemetryChart
                height="stream"
                title={panel.title}
                labels={labels}
                lines={[{ data: panel.data, colorKey: panel.colorKey, label: panel.title, format: panel.format }]}
                emptyMessage={`暂无${panel.title}记录`}
              />
            </div>
          ))}
        </div>
      )}
    </DisclosureCard>
  );
}
