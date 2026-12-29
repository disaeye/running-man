import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Activity, ChevronRight, Footprints } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { PressableScale } from "./motion/PressableScale";
import { formatPaceSeconds } from "../core/format";
import { formatActivityCardMeta, getSportTag } from "../core/sport";
import type { ActivitySummary, HomeSummary } from "../core/types";

export function TodayAbilitySnapshotCard({
  summary,
  onPress,
}: {
  readonly summary: HomeSummary | null;
  readonly onPress: () => void;
}) {
  const { colors } = useTheme();
  const ability = summary?.ability;
  const profile = summary?.profile;
  const hasAny = ability?.vdot || ability?.threshold_pace_sec || profile?.lthr || ability?.vo2max;
  if (!hasAny) return null;

  return (
    <PressableScale onPress={onPress}>
      <Card>
        <View style={[styles.rowBetween, { marginBottom: 10 }]}>
          <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700" }]}>跑力与阈值快照</Text>
          <View style={styles.linkRow}>
            <Text style={[TYPO.sm, { color: colors.textMuted }]}>能力趋势</Text>
            <ChevronRight size={15} color={colors.textMuted} />
          </View>
        </View>
        <View style={styles.grid}>
          <View style={styles.cell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              {ability?.vdot ? ability.vdot.toFixed(1) : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>跑力 VDOT</Text>
          </View>
          <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
          <View style={styles.cell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              {formatPaceSeconds(ability?.threshold_pace_sec ?? profile?.threshold_pace_sec)}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>阈值配速</Text>
          </View>
          <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
          <View style={styles.cell}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              {profile?.lthr
                ? `${Math.round(profile.lthr)}`
                : ability?.vo2max
                  ? ability.vo2max.toFixed(1)
                  : "--"}
            </Text>
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>
              {profile?.lthr ? "乳酸阈心率" : "VO₂max"}
            </Text>
          </View>
        </View>
      </Card>
    </PressableScale>
  );
}

export function TodayLatestActivityCard({
  activity,
  onPress,
}: {
  readonly activity: ActivitySummary | null;
  readonly onPress: (act: ActivitySummary) => void;
}) {
  const { colors } = useTheme();
  if (!activity) return null;

  return (
    <PressableScale onPress={() => onPress(activity)}>
      <Card>
        <View style={styles.rowBetween}>
          <View style={styles.inlineIcon}>
            <Activity size={15} color={colors.accent} />
            <Text style={[TYPO.sm, { color: colors.textMuted, fontWeight: "600" }]}>
              最近一次训练 · {activity.start_time.slice(0, 10)}
            </Text>
          </View>
          <ChevronRight size={15} color={colors.textMuted} />
        </View>
        <Text style={[TYPO.heading, { color: colors.textPrimary, marginTop: 6 }]} numberOfLines={1}>
          [{getSportTag(activity.sport_type)}] {activity.name || activity.sport_type || "运动记录"}
        </Text>
        <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary, marginTop: 4 }]}>
          {formatActivityCardMeta(activity)}
        </Text>
      </Card>
    </PressableScale>
  );
}

export function TodayShoeAlertCard({
  summary,
  onPress,
}: {
  readonly summary: HomeSummary | null;
  readonly onPress: () => void;
}) {
  const { colors } = useTheme();
  const alertShoe = (summary?.shoes ?? []).find(
    (s) => !s.retired && (s.distance_m ?? 0) >= (s.max_distance_m ?? 800_000) * 0.8,
  );
  if (!alertShoe) return null;
  const km = Math.round((alertShoe.distance_m ?? 0) / 1000);
  const maxKm = Math.round((alertShoe.max_distance_m ?? 800_000) / 1000);

  return (
    <PressableScale onPress={onPress}>
      <Card style={{ borderColor: colors.warning }}>
        <View style={styles.rowBetween}>
          <View style={[styles.inlineIcon, { flex: 1 }]}>
            <Footprints size={15} color={colors.warning} />
            <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, flex: 1 }]} numberOfLines={1}>
              跑鞋提醒：{alertShoe.name} 已跑 {km} / {maxKm} km，建议轮换
            </Text>
          </View>
          <ChevronRight size={15} color={colors.warning} />
        </View>
      </Card>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  inlineIcon: { flexDirection: "row", alignItems: "center", gap: 7 },
  tabular: { fontVariant: ["tabular-nums"] },
  grid: { flexDirection: "row", alignItems: "center" },
  cell: { flex: 1, alignItems: "center" },
  vDivider: { width: StyleSheet.hairlineWidth, height: 28 },
});
