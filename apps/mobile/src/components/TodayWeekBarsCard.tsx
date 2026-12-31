import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Panel } from "./UiPrimitives";
import { MiniRouteSvg } from "./MiniRouteSvg";
import { addDaysIso, formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import { getActivityDisplayTitle, getActivityZoneBadge, isStrengthSport } from "../core/sport";
import type { ActivitySummary } from "../core/types";

const DAY_SHORT = ["日", "一", "二", "三", "四", "五", "六"] as const;

interface Props {
  readonly todayIso: string;
  readonly weekActivities: readonly ActivitySummary[];
  readonly onOpenActivity: (act: ActivitySummary) => void;
}

export function TodayWeekBarsCard({ todayIso, weekActivities, onOpenActivity }: Props) {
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

  return (
    <Panel
      title="近 7 天训练"
      right={
        <Text style={[TYPO.caption, styles.tabular, { color: colors.textSecondary, fontWeight: "700" }]}>
          {totalKm.toFixed(1)} 公里 · 负荷 {totalTss}
        </Text>
      }
    >
      <View style={styles.barsRow}>
        {days.map((d) => {
          const val = d.tss > 0 ? d.tss : d.km * 7;
          const pct = val > 0 ? Math.max(14, Math.round((val / maxVal) * 100)) : 6;
          const selected = d.iso === activeDay.iso;
          const barColor =
            d.primary == null
              ? colors.border
              : zoneColors[Math.max(0, Math.min(4, d.zone - 1))] ?? colors.zone2;
          return (
            <Pressable
              key={d.iso}
              onPress={() => setSelectedIso(d.iso)}
              style={[
                styles.barCol,
                selected && { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
              ]}
            >
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    {
                      height: `${pct}%`,
                      backgroundColor: barColor,
                      opacity: selected ? 1 : d.primary ? 0.72 : 0.35,
                    },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.dayLabel,
                  {
                    color: selected || d.isToday ? colors.accent : colors.textMuted,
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
          style={[styles.linkedBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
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
        <View style={[styles.linkedBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>
            {activeDay.iso.slice(5)} · 休息恢复日（无训练记录）
          </Text>
        </View>
      )}
    </Panel>
  );
}

const styles = StyleSheet.create({
  barsRow: { flexDirection: "row", alignItems: "flex-end", gap: 6, marginTop: 4 },
  barCol: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
  },
  barTrack: { width: "62%", height: 58, justifyContent: "flex-end", alignItems: "center" },
  barFill: { width: "100%", borderRadius: 5 },
  dayLabel: { fontSize: 11, marginTop: 5 },
  linkedBox: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  tabular: { fontVariant: ["tabular-nums"] },
});
