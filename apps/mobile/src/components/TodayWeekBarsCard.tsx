import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { RADIUS, TYPO } from "../theme/tokens";
import { Panel, StatusPill, type PillTone } from "./UiPrimitives";
import { PressableScale } from "./motion/PressableScale";
import { MiniRouteSvg } from "./MiniRouteSvg";
import { addDaysIso, formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import { getActivityDisplayTitle, getActivityZoneBadge, isStrengthSport } from "../core/sport";
import type { ActivitySummary } from "../core/types";

const DAY_SHORT = ["日", "一", "二", "三", "四", "五", "六"] as const;

export interface WeeklyLoadSummary {
  readonly heroValue: string;
  readonly heroColor: string;
  readonly badgeLabel?: string;
  readonly badgeTone?: PillTone;
  readonly metaLine: string;
}

interface Props {
  readonly todayIso: string;
  readonly weekActivities: readonly ActivitySummary[];
  readonly goalKm?: number | null;
  readonly loadSummary?: WeeklyLoadSummary | null;
  readonly onOpenActivity: (act: ActivitySummary) => void;
  readonly onOpenCalendar?: () => void;
  readonly onOpenLoad?: () => void;
}

export function TodayWeekBarsCard({
  todayIso,
  weekActivities,
  goalKm,
  loadSummary,
  onOpenActivity,
  onOpenCalendar,
  onOpenLoad,
}: Props) {
  const { colors } = useTheme();
  const zoneColors = [colors.zone1, colors.zone2, colors.zone3, colors.zone4, colors.zone5] as const;

  const days = useMemo(() => {
    const byDate = new Map<string, ActivitySummary[]>();
    for (const act of weekActivities) {
      const iso = (act.start_time ?? "").slice(0, 10);
      if (!iso) continue;
      const list = byDate.get(iso) ?? [];
      list.push(act);
      byDate.set(iso, list);
    }
    const items: Array<{
      iso: string;
      label: string;
      isToday: boolean;
      primary: ActivitySummary | null;
      km: number;
      tss: number;
      zone: number;
    }> = [];
    for (let offset = -6; offset <= 0; offset++) {
      const iso = addDaysIso(todayIso, offset);
      const y = Number(iso.slice(0, 4));
      const m = Number(iso.slice(5, 7));
      const d = Number(iso.slice(8, 10));
      const dt = new Date(y, m - 1, d);
      const acts = byDate.get(iso) ?? [];
      const km = acts.reduce((acc, a) => acc + (isStrengthSport(a.sport_type) ? 0 : (a.distance_m ?? 0) / 1000), 0);
      const tss = acts.reduce((acc, a) => acc + (a.tss ?? 0), 0);
      const primary = acts[0] ?? null;
      const zone = primary ? getActivityZoneBadge(primary).zone : 2;
      items.push({
        iso,
        label: offset === 0 ? "今" : DAY_SHORT[dt.getDay()] ?? "",
        isToday: offset === 0,
        primary,
        km,
        tss,
        zone,
      });
    }
    return items;
  }, [todayIso, weekActivities]);

  const defaultSelected = useMemo(() => {
    const latestWithAct = [...days].reverse().find((d) => d.primary != null);
    return latestWithAct?.iso ?? todayIso;
  }, [days, todayIso]);

  const [selectedIso, setSelectedIso] = useState<string>(defaultSelected);
  const activeDay = days.find((d) => d.iso === selectedIso) ?? days[days.length - 1]!;

  const totalKm = days.reduce((acc, d) => acc + d.km, 0);
  const totalTss = Math.round(days.reduce((acc, d) => acc + d.tss, 0));
  const maxVal = Math.max(10, ...days.map((d) => (d.tss > 0 ? d.tss : d.km * 7)));
  const goalPct = goalKm && goalKm > 0 ? Math.min(100, Math.round((totalKm / goalKm) * 100)) : null;

  return (
    <Panel
      title="近 7 天训练节奏"
      right={
        onOpenCalendar ? (
          <PressableScale onPress={onOpenCalendar} pressEffect="fade" style={styles.inlineLink}>
            <Text style={[TYPO.caption, { color: colors.textSecondary, fontWeight: "600" }]}>周历</Text>
            <ChevronRight size={14} color={colors.textMuted} />
          </PressableScale>
        ) : null
      }
    >
      <View style={styles.heroRow}>
        <View style={styles.heroValWrap}>
          <Text style={[TYPO.metric, { color: colors.textPrimary }]}>{totalKm.toFixed(1)}</Text>
          <Text style={[TYPO.caption, { color: colors.textMuted, marginLeft: 4, marginBottom: 3 }]}>公里</Text>
        </View>
        <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted }]}>
          {goalPct != null ? `目标 ${goalKm} km (${goalPct}%) · ` : ""}负荷 {totalTss}
        </Text>
      </View>

      <View style={styles.barsRow}>
        {days.map((d) => {
          const val = d.tss > 0 ? d.tss : d.km * 7;
          const pct = val > 0 ? Math.max(16, Math.round((val / maxVal) * 100)) : 5;
          const selected = d.iso === activeDay.iso;
          const barColor =
            d.primary == null
              ? colors.borderStrong
              : zoneColors[Math.max(0, Math.min(4, d.zone - 1))] ?? colors.zone2;
          return (
            <Pressable
              key={d.iso}
              onPress={() => setSelectedIso(d.iso)}
              style={[styles.barCol, selected && { backgroundColor: colors.surfaceAlt }]}
            >
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    {
                      height: `${pct}%`,
                      backgroundColor: barColor,
                      opacity: selected ? 1 : d.primary ? 0.65 : 0.32,
                    },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.dayLabel,
                  {
                    color: selected ? colors.textPrimary : d.isToday ? colors.accent : colors.textMuted,
                    fontWeight: selected || d.isToday ? "700" : "500",
                  },
                ]}
              >
                {d.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {activeDay.primary ? (
        <Pressable
          onPress={() => onOpenActivity(activeDay.primary!)}
          style={[styles.linkedBox, { backgroundColor: colors.surfaceAlt }]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700" }]} numberOfLines={1}>
              {getActivityDisplayTitle(activeDay.primary)}
            </Text>
            <Text style={[TYPO.caption, styles.tabular, { color: colors.textSecondary, marginTop: 3 }]} numberOfLines={1}>
              {activeDay.iso.slice(5)} ·{" "}
              {isStrengthSport(activeDay.primary.sport_type)
                ? formatDuration(activeDay.primary.moving_time_s)
                : `${formatDistanceKm(activeDay.primary.distance_m, 1)} · ${formatPaceFromSpeed(activeDay.primary.average_speed)}`}
              {activeDay.primary.average_heartrate ? ` · ${Math.round(activeDay.primary.average_heartrate)} 次/分` : ""}
            </Text>
          </View>
          {activeDay.primary.summary_polyline ? (
            <MiniRouteSvg summaryPolyline={activeDay.primary.summary_polyline} width={48} height={32} />
          ) : null}
          <ChevronRight size={15} color={colors.textMuted} />
        </Pressable>
      ) : (
        <View style={[styles.linkedBox, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>
            {activeDay.iso.slice(5)} · 休息恢复日
          </Text>
        </View>
      )}

      {loadSummary ? (
        <View style={[styles.loadDivider, { borderTopColor: colors.border }]}>
          <PressableScale
            onPress={onOpenLoad ?? (() => undefined)}
            disabled={!onOpenLoad}
            pressEffect="fade"
            style={styles.loadRow}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.loadTitleRow}>
                <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>训练负荷与新鲜度</Text>
                {loadSummary.badgeLabel ? (
                  <StatusPill label={loadSummary.badgeLabel} tone={loadSummary.badgeTone ?? "neutral"} />
                ) : null}
              </View>
              <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4 }]} numberOfLines={1}>
                {loadSummary.metaLine}
              </Text>
            </View>
            <View style={styles.loadValRight}>
              <Text style={[TYPO.metric, { color: loadSummary.heroColor }]}>{loadSummary.heroValue}</Text>
              <ChevronRight size={15} color={colors.textMuted} />
            </View>
          </PressableScale>
        </View>
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  inlineLink: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 28 },
  heroRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 12 },
  heroValWrap: { flexDirection: "row", alignItems: "flex-end" },
  barsRow: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  barCol: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 7,
    borderRadius: 12,
  },
  barTrack: { width: "56%", height: 56, justifyContent: "flex-end", alignItems: "center" },
  barFill: { width: "100%", borderRadius: 6 },
  dayLabel: { fontSize: 11, marginTop: 6 },
  linkedBox: {
    marginTop: 12,
    borderRadius: RADIUS.inner,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  loadDivider: { marginTop: 14, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  loadRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 44 },
  loadTitleRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  loadValRight: { flexDirection: "row", alignItems: "center", gap: 4 },
  tabular: { fontVariant: ["tabular-nums"] },
});
