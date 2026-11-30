import { PageCard } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { ProportionBar } from "@shared/ui/ProportionBar";
import { largestRemainderPercent } from "@shared/lib/format";
import type { ZoneResidence } from "@features/activity/hooks/useActivityAnalysis";

const ZONE_NAMES: Readonly<Record<number, string>> = {
  1: "恢复",
  2: "有氧",
  3: "节奏",
  4: "阈值",
  5: "无氧",
};

function formatZoneRange(min: number | null, max: number | null): string {
  if (min != null && max != null) return `${min}–${max}`;
  if (min == null && max != null) return `< ${max}`;
  if (min != null && max == null) return `≥ ${min}`;
  return "";
}

function formatZoneDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  return `${Math.round(seconds / 60)}m`;
}

function zoneBarClass(zone: number): string {
  switch (zone) {
    case 1:
      return "bg-z1";
    case 2:
      return "bg-z2";
    case 3:
      return "bg-z3";
    case 4:
      return "bg-z4";
    default:
      return "bg-z5";
  }
}

export function ActivityHrZonesCard({
  zones,
  thresholdDate,
}: {
  readonly zones: readonly ZoneResidence[];
  readonly thresholdDate: string | null;
}) {
  const pcts = largestRemainderPercent(zones.map((zone) => zone.seconds));
  const maxPct = pcts.length > 0 ? Math.max(...pcts) : 0;
  const lowPct = zones.reduce(
    (sum, zone, index) => (zone.zone <= 2 ? sum + (pcts[index] ?? 0) : sum),
    0,
  );

  return (
    <PageCard
      title="心率区间分布"
      className="h-full"
      action={
        <div className="flex items-center gap-1.5">
          {zones.length > 0 ? <Badge variant="neutral">Z1–Z2 {lowPct}%</Badge> : null}
          <Badge variant="neutral">{thresholdDate ? `阈值自 ${thresholdDate}` : "活动阈值"}</Badge>
        </div>
      }
    >
      {zones.length ? (
        <div className="space-y-4">
          <ProportionBar
            showGrid={false}
            ariaLabel="活动心率区间分布比例"
            segments={zones.map((zone, index) => ({
              key: `Z${zone.zone}`,
              label: `Z${zone.zone} ${ZONE_NAMES[zone.zone] ?? ""}`,
              pct: pcts[index] ?? 0,
              colorClass: zoneBarClass(zone.zone),
              subLabel: formatZoneDuration(zone.seconds),
            }))}
          />
          <div className="space-y-1.5">
            {zones.map((zone, index) => {
              const rangeText = formatZoneRange(zone.min_bpm, zone.max_bpm);
              const pct = pcts[index] ?? 0;
              const isDominant = maxPct > 0 && pct === maxPct;
              const zoneLabel = ZONE_NAMES[zone.zone] ?? "";
              return (
                <div
                  key={zone.zone}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-caption1 ${
                    isDominant ? "bg-surface-overlay" : ""
                  }`}
                >
                  <span className="w-28 shrink-0 whitespace-nowrap font-medium text-text-primary">
                    Z{zone.zone} {zoneLabel}
                    {rangeText ? (
                      <span className="num ml-1 font-normal text-text-muted">{rangeText}</span>
                    ) : null}
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-overlay">
                    <div
                      className={`h-full rounded-full ${zoneBarClass(zone.zone)}`}
                      style={{ width: `${pct > 0 ? Math.max(2, pct) : 0}%` }}
                    />
                  </div>
                  <span className="num w-10 shrink-0 whitespace-nowrap text-right text-text-primary">
                    {formatZoneDuration(zone.seconds)}
                  </span>
                  <span className="num w-10 shrink-0 whitespace-nowrap text-right text-text-muted">
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="text-caption1 text-text-muted">该活动没有心率数据，暂无区间分布。</p>
      )}
    </PageCard>
  );
}
