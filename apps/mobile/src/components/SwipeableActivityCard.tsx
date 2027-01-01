import React, { useRef, useState } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronRight, MessageSquare } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { RADIUS, TYPO } from "../theme/tokens";
import { MiniRouteSvg } from "./MiniRouteSvg";
import { formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import {
  getActivityDisplayTitle,
  getActivityZoneBadge,
  isHardWorkout,
  isStrengthSport,
} from "../core/sport";
import type { ActivitySummary } from "../core/types";

const ACTION_WIDTH = 132;
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

function formatActDateTime(iso: string): string {
  if (!iso || iso.length < 10) return "";
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  const dt = new Date(y, m - 1, d);
  const wd = Number.isNaN(dt.getTime()) ? "" : WEEKDAYS[dt.getDay()];
  const hm = iso.length >= 16 ? ` ${iso.slice(11, 16)}` : "";
  return `${m}月${d}日 ${wd}${hm}`;
}

interface Props {
  readonly activity: ActivitySummary;
  readonly onPress: (act: ActivitySummary) => void;
  readonly onAskCoach: (act: ActivitySummary) => void;
}

export function SwipeableActivityCard({ activity, onPress, onAskCoach }: Props) {
  const { colors } = useTheme();
  const translateX = useRef(new Animated.Value(0)).current;
  const openRef = useRef(false);
  const [isOpen, setIsOpen] = useState(false);

  const zoneColors = [colors.zone1, colors.zone2, colors.zone3, colors.zone4, colors.zone5] as const;
  const isStrength = isStrengthSport(activity.sport_type);
  const badge = getActivityZoneBadge(activity);
  const zoneColor = isStrength
    ? colors.zone1
    : activity.is_race
      ? colors.accent
      : zoneColors[Math.max(0, Math.min(4, badge.zone - 1))] ?? colors.zone2;

  const snapTo = (open: boolean) => {
    openRef.current = open;
    setIsOpen(open);
    Animated.spring(translateX, {
      toValue: open ? -ACTION_WIDTH : 0,
      useNativeDriver: true,
      bounciness: 0,
      speed: 22,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, g) =>
        Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4,
      onPanResponderMove: (_evt, g) => {
        const base = openRef.current ? -ACTION_WIDTH : 0;
        const next = Math.max(-ACTION_WIDTH - 12, Math.min(0, base + g.dx));
        translateX.setValue(next);
      },
      onPanResponderRelease: (_evt, g) => {
        const base = openRef.current ? -ACTION_WIDTH : 0;
        const end = base + g.dx;
        snapTo(end < -ACTION_WIDTH * 0.42 || g.vx < -0.45);
      },
      onPanResponderTerminate: () => snapTo(openRef.current),
    }),
  ).current;

  const title = getActivityDisplayTitle(activity);
  const hard = isHardWorkout(activity);
  const kmNum = !isStrength && activity.distance_m != null ? (activity.distance_m / 1000).toFixed(1) : null;

  return (
    <View style={[styles.wrap, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}>
      <View style={styles.actionsBg}>
        <Pressable
          onPress={() => {
            snapTo(false);
            onAskCoach(activity);
          }}
          style={[styles.actionBtn, { backgroundColor: colors.metricCtl }]}
        >
          <MessageSquare size={15} color="#FFFFFF" />
          <Text style={styles.actionTxt}>问教练</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            snapTo(false);
            onPress(activity);
          }}
          style={[styles.actionBtn, { backgroundColor: colors.accent }]}
        >
          <ChevronRight size={16} color={colors.onAccent} />
          <Text style={[styles.actionTxt, { color: colors.onAccent }]}>详情</Text>
        </Pressable>
      </View>

      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.cardFg,
          { backgroundColor: colors.surface, transform: [{ translateX }] },
        ]}
      >
        <Pressable
          onPress={() => {
            if (isOpen) {
              snapTo(false);
              return;
            }
            onPress(activity);
          }}
          style={styles.body}
        >
          <View style={styles.topRow}>
            <View style={styles.titleCol}>
              <View style={styles.titleRow}>
                <View style={[styles.zoneDot, { backgroundColor: zoneColor }]} />
                <Text style={[styles.titleTxt, { color: colors.textPrimary }]} numberOfLines={1}>
                  {title}
                </Text>
                {activity.is_race ? (
                  <View style={[styles.tagPill, { backgroundColor: colors.accentSoft }]}>
                    <Text style={[styles.tagTxt, { color: colors.accent }]}>比赛</Text>
                  </View>
                ) : hard ? (
                  <View style={[styles.tagPill, { backgroundColor: colors.surfaceAlt }]}>
                    <Text style={[styles.tagTxt, { color: colors.textSecondary }]}>强度</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 3 }]} numberOfLines={1}>
                {formatActDateTime(activity.start_time)}
                {activity.rpe != null ? ` · 体感 ${activity.rpe}/10` : ""}
              </Text>
            </View>
            {activity.summary_polyline ? (
              <MiniRouteSvg summaryPolyline={activity.summary_polyline} width={58} height={38} strokeColor={zoneColor} />
            ) : activity.tss != null ? (
              <View style={[styles.loadPill, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[TYPO.caption, styles.tabular, { color: colors.textSecondary, fontWeight: "600" }]}>
                  负荷 {Math.round(activity.tss)}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.metricRow}>
            <View style={styles.primaryMetric}>
              {isStrength ? (
                <Text style={[styles.primaryVal, { color: colors.textPrimary }]} numberOfLines={1}>
                  {formatDuration(activity.moving_time_s)}
                </Text>
              ) : (
                <View style={styles.primaryUnitRow}>
                  <Text style={[styles.primaryVal, { color: colors.textPrimary }]} numberOfLines={1}>
                    {kmNum ?? formatDistanceKm(activity.distance_m, 1)}
                  </Text>
                  {kmNum ? <Text style={[styles.primaryUnit, { color: colors.textMuted }]}>km</Text> : null}
                </View>
              )}
            </View>

            <View style={styles.secondaryMetrics}>
              {isStrength ? (
                <>
                  <View style={styles.secCell}>
                    <Text style={[styles.secVal, { color: colors.textSecondary }]} numberOfLines={1}>
                      {activity.tss != null ? `${Math.round(activity.tss)}` : "--"}
                    </Text>
                    <Text style={[styles.secLbl, { color: colors.textMuted }]}>负荷</Text>
                  </View>
                  <View style={styles.secCell}>
                    <Text style={[styles.secVal, { color: colors.textSecondary }]} numberOfLines={1}>
                      {activity.average_heartrate ? `${Math.round(activity.average_heartrate)}` : "--"}
                    </Text>
                    <Text style={[styles.secLbl, { color: colors.textMuted }]}>均心率</Text>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.secCell}>
                    <Text style={[styles.secVal, { color: colors.textSecondary }]} numberOfLines={1}>
                      {formatPaceFromSpeed(activity.average_speed)}
                    </Text>
                    <Text style={[styles.secLbl, { color: colors.textMuted }]}>配速</Text>
                  </View>
                  <View style={styles.secCell}>
                    <Text style={[styles.secVal, { color: colors.textSecondary }]} numberOfLines={1}>
                      {formatDuration(activity.moving_time_s)}
                    </Text>
                    <Text style={[styles.secLbl, { color: colors.textMuted }]}>用时</Text>
                  </View>
                  <View style={styles.secCell}>
                    <Text style={[styles.secVal, { color: colors.textSecondary }]} numberOfLines={1}>
                      {activity.average_heartrate ? `${Math.round(activity.average_heartrate)}` : "--"}
                    </Text>
                    <Text style={[styles.secLbl, { color: colors.textMuted }]}>均心率</Text>
                  </View>
                </>
              )}
            </View>
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: RADIUS.card, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  actionsBg: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "stretch",
  },
  actionBtn: { width: ACTION_WIDTH / 2, alignItems: "center", justifyContent: "center", gap: 4 },
  actionTxt: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  cardFg: { width: "100%" },
  body: { paddingHorizontal: 18, paddingVertical: 15, gap: 14 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  titleCol: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  zoneDot: { width: 7, height: 7, borderRadius: 3.5 },
  titleTxt: { fontSize: 16, lineHeight: 21, fontWeight: "700", letterSpacing: -0.2, flexShrink: 1 },
  tagPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  tagTxt: { fontSize: 10, fontWeight: "700" },
  loadPill: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10 },
  metricRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
  },
  primaryMetric: { flexShrink: 0 },
  primaryUnitRow: { flexDirection: "row", alignItems: "baseline", gap: 3 },
  primaryVal: {
    fontSize: 23,
    lineHeight: 26,
    fontWeight: "700",
    letterSpacing: -0.6,
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  primaryUnit: { fontSize: 12, fontWeight: "500" },
  secondaryMetrics: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 16,
  },
  secCell: { alignItems: "flex-end" },
  secVal: { fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] },
  secLbl: { fontSize: 10, marginTop: 2 },
  tabular: { fontVariant: ["tabular-nums"] },
});
