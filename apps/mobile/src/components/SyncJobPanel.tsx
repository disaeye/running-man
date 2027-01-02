import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { PressableScale } from "./motion/PressableScale";
import {
  computeSyncProgressPct,
  getSyncPhaseInfo,
  getSyncStatusMeta,
  isSyncJobActive,
  type SyncJob,
} from "../core/sync-progress";

interface Props {
  readonly job: SyncJob;
  readonly busyAction: boolean;
  readonly onCancel: (jobId: string) => void;
  readonly onRetry: (jobId: string) => void;
}

export function SyncJobPanel({ job, busyAction, onCancel, onRetry }: Props) {
  const { colors } = useTheme();
  const active = isSyncJobActive(job.status);
  const statusMeta = getSyncStatusMeta(job.status);
  const phaseInfo = getSyncPhaseInfo(job.phase, job.status);
  const pct = computeSyncProgressPct(job);

  const barAnim = useRef(new Animated.Value(pct / 100)).current;
  useEffect(() => {
    Animated.timing(barAnim, {
      toValue: pct / 100,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [pct, barAnim]);

  const toneColor =
    statusMeta.tone === "success"
      ? colors.success
      : statusMeta.tone === "danger"
        ? colors.danger
        : statusMeta.tone === "warning"
          ? colors.warning
          : statusMeta.tone === "accent"
            ? colors.accent
            : colors.textMuted;

  const showRetry = !active && (statusMeta.tone === "danger" || statusMeta.tone === "warning");

  return (
    <View style={[styles.wrap, { borderTopColor: colors.border }]}>
      <View style={styles.rowBetween}>
        <View style={styles.phaseRow}>
          <View style={[styles.dot, { backgroundColor: toneColor }]} />
          <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]} numberOfLines={1}>
            {phaseInfo.label}
          </Text>
        </View>
        {active ? (
          <PressableScale
            disabled={busyAction || Boolean(job.cancel_requested)}
            onPress={() => onCancel(job.id)}
            pressEffect="fade"
            style={styles.inlineBtn}
          >
            <Text style={[TYPO.caption, { color: colors.textMuted, fontWeight: "600" }]}>
              {job.cancel_requested ? "取消中…" : "取消"}
            </Text>
          </PressableScale>
        ) : showRetry ? (
          <PressableScale
            disabled={busyAction}
            onPress={() => onRetry(job.id)}
            pressEffect="fade"
            style={styles.inlineBtn}
          >
            <Text style={[TYPO.caption, { color: colors.accent, fontWeight: "700" }]}>重试</Text>
          </PressableScale>
        ) : null}
      </View>

      {active ? (
        <View style={[styles.track, { backgroundColor: colors.track }]}>
          <Animated.View
            style={[
              styles.fill,
              {
                backgroundColor: toneColor,
                width: barAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
              },
            ]}
          />
        </View>
      ) : null}

      {job.error || (job.errors_count ?? 0) > 0 ? (
        <Text style={[TYPO.caption, { color: colors.danger, lineHeight: 17 }]}>
          {job.error || job.errors?.[0]?.message || `本次同步出现 ${job.errors_count} 处异常，请重试`}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  phaseRow: { flexDirection: "row", alignItems: "center", gap: 7, flex: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  track: { height: 5, borderRadius: 3, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3 },
  inlineBtn: { paddingVertical: 2, paddingHorizontal: 4 },
});
