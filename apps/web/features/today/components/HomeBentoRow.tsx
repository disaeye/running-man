"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { cn } from "@shared/lib/utils";
import { metricZones, zoneFor, ZONE_TONE_CLASS } from "@shared/lib/metric-zone";
import type { IntensityPoint } from "@features/performance/components/PerformanceIntensity";
import type { DailyRunBar } from "../hooks/useAthleteHome";

interface HomeBentoRowProps {
  readonly latestPmc: { readonly tsb: number; readonly acwr: number | null } | null;
  readonly recentLoadTss7d: number | null;
  readonly dailyKm7d: readonly DailyRunBar[];
  readonly intensity28d: readonly IntensityPoint[];
}

function resolveStatusFromTsb(tsb: number | null): {
  label: string;
  pinPct: number;
  toneClass: string;
} {
  const zone = zoneFor("tsb", tsb);
  if (!zone) return { label: "评估中", pinPct: 50, toneClass: "text-text-secondary" };
  const zones = metricZones("tsb");
  const idx = zones.findIndex((z) => z.label === zone.label);
  const ratio = zones.length > 1 && idx >= 0 ? (zones.length - 1 - idx) / (zones.length - 1) : 0.5;
  const pinPct = Math.round(10 + ratio * 80);
  return {
    label: zone.shortLabel,
    pinPct,
    toneClass: ZONE_TONE_CLASS[zone.tone].text,
  };
}

/**
 * 中段 2 列 Bento 卡片：
 * 左卡 COROS 五段训练状态光谱卡；右卡 Apple Fitness 风格近 7 天真实每日跑量柱状图。
 */
export function HomeBentoRow({
  latestPmc,
  recentLoadTss7d,
  dailyKm7d,
  intensity28d,
}: HomeBentoRowProps) {
  const status = resolveStatusFromTsb(latestPmc?.tsb ?? null);

  const totalKm7d = useMemo(
    () => Number(dailyKm7d.reduce((acc, d) => acc + d.km, 0).toFixed(1)),
    [dailyKm7d],
  );

  const bars = useMemo(() => {
    if (dailyKm7d.length > 0 && totalKm7d > 0) {
      return dailyKm7d.map((d) => ({
        key: d.day,
        short: d.short,
        label: d.label,
        value: d.km,
        unit: "km",
        isToday: d.isToday,
      }));
    }
    const recent = intensity28d.slice(-7);
    if (recent.length > 0) {
      return recent.map((pt, idx) => {
        const totalMin = Math.round(
          pt.zoneSeconds.reduce((acc, s) => acc + (Number.isFinite(s) ? s : 0), 0) / 60,
        );
        const isLast = idx === recent.length - 1;
        return {
          key: pt.bucket,
          short: isLast ? "今" : pt.bucket.slice(8, 10),
          label: isLast ? "今天" : pt.bucket.slice(5, 10),
          value: totalMin,
          unit: "分",
          isToday: isLast,
        };
      });
    }
    return dailyKm7d.map((d) => ({
      key: d.day,
      short: d.short,
      label: d.label,
      value: 0,
      unit: "km",
      isToday: d.isToday,
    }));
  }, [dailyKm7d, totalKm7d, intensity28d]);

  const [selectedBar, setSelectedBar] = useState<number>(Math.max(0, bars.length - 1));
  const safeIdx = Math.min(selectedBar, Math.max(0, bars.length - 1));
  const activeBar = bars[safeIdx];
  const isKmMode = activeBar?.unit === "km";
  const maxVal = Math.max(isKmMode ? 10 : 30, ...bars.map((b) => b.value));
  const totalVal = bars.reduce((acc, b) => acc + b.value, 0);

  return (
    <section aria-label="训练状态与近7天节奏" className="grid grid-cols-2 gap-3">
      {/* Left: COROS Training Status Spectrum Card */}
      <Link
        href="/analysis?tab=load"
        data-testid="home-trend-card"
        className="focus-ring tactile flex min-h-[156px] flex-col justify-between rounded-2xl border border-border-subtle bg-surface-card p-3.5 transition-colors hover:border-border-default hover:bg-surface-active/60"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-subheadline font-semibold text-text-primary">训练状态</h2>
            <span className={cn("text-caption1 font-medium", status.toneClass)}>
              {status.label}
            </span>
          </div>
          <div className={cn("num mt-2 text-title1 font-bold leading-none", status.toneClass)}>
            {latestPmc?.tsb != null
              ? `${latestPmc.tsb >= 0 ? "+" : ""}${Math.round(latestPmc.tsb)}`
              : "--"}
          </div>
          <p className="num mt-1.5 text-caption1 text-text-secondary">
            {latestPmc?.acwr != null
              ? `ACWR ${latestPmc.acwr.toFixed(2)}`
              : recentLoadTss7d != null
                ? `7天 ${Math.round(recentLoadTss7d)} TSS`
                : "状态 TSB"}
          </p>
        </div>

        <div className="relative mt-3 pt-3">
          <div
            aria-hidden="true"
            className="absolute top-0 -translate-x-1/2 transition-[left] duration-300 ease-out"
            style={{ left: `${status.pinPct}%` }}
          >
            <span className="block size-0 border-x-4 border-t-[6px] border-x-transparent border-t-text-primary" />
          </div>
          <div className="grid h-2 grid-cols-5 gap-0.5 overflow-hidden rounded-full">
            <span className="bg-zone-1" />
            <span className="bg-zone-3" />
            <span className="bg-zone-2" />
            <span className="bg-zone-4" />
            <span className="bg-zone-5" />
          </div>
        </div>
      </Link>

      {/* Right: Apple Fitness 7-Day Daily Running Volume Bar Chart */}
      <div
        data-testid="home-intensity-card"
        className="flex min-h-[156px] flex-col justify-between rounded-2xl border border-border-subtle bg-surface-card p-3.5"
      >
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <h2 className="text-subheadline font-semibold text-text-primary">近 7 天</h2>
            <span className="num truncate text-caption1 font-medium text-sleep">
              {activeBar && activeBar.value > 0
                ? `${activeBar.label} ${isKmMode ? `${activeBar.value.toFixed(1)}k` : `${activeBar.value}分`}`
                : `${activeBar?.label ?? "今天"} 休`}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1">
            <span className="num text-title1 font-bold leading-none text-text-primary">
              {isKmMode ? totalVal.toFixed(1) : Math.round(totalVal)}
            </span>
            <span className="text-caption1 text-text-secondary">
              {isKmMode ? "km" : "分钟"}
            </span>
          </div>
        </div>

        <div className="mt-2.5 flex h-16 items-end justify-between gap-1">
          {bars.map((bar, idx) => {
            const hPct = bar.value <= 0 ? 10 : Math.max(18, Math.round((bar.value / maxVal) * 100));
            const selected = idx === safeIdx;
            return (
              <button
                key={bar.key}
                type="button"
                onClick={() => setSelectedBar(idx)}
                aria-label={`${bar.label} ${bar.value}${bar.unit}`}
                className="focus-ring flex h-full flex-1 flex-col items-center justify-end gap-1.5"
              >
                <span className="flex h-11 w-full max-w-3 items-end justify-center">
                  <span
                    className={cn(
                      "w-full rounded-full transition-[height,background-color] duration-200",
                      bar.value <= 0
                        ? "bg-border-subtle"
                        : bar.isToday
                          ? "bg-primary"
                          : selected
                            ? "bg-sleep"
                            : "bg-sleep/40",
                    )}
                    style={{ height: `${hPct}%` }}
                  />
                </span>
                <span
                  className={cn(
                    "text-caption1 leading-none",
                    selected ? "font-semibold text-text-primary" : "text-text-muted",
                  )}
                >
                  {bar.short}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
