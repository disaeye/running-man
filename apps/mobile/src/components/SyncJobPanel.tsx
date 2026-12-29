import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { PressableScale } from "./motion/PressableScale";
import {
  SYNC_STAGES,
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
      duration: 320,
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

  const winTotal = job.windows_total ?? 0;
  const winDone = job.windows_done ?? 0;
  const showRetry = !active && (statusMeta.tone === "danger" || statusMeta.tone === "muted");

  return (
    <View style={[styles.wrap, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
      <View style={styles.rowBetween}>
        <View style={styles.phaseRow}>
          <View style={[styles.dot, { backgroundColor: toneColor }]} />
          <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700" }]}>
            {phaseInfo.label}
          </Text>
        </View>
        <View style={styles.statusRight}>
          <Text style={[TYPO.sm, styles.tabular, { color: toneColor, fontWeight: "700" }]}>
            {statusMeta.label} · {pct}%
          </Text>
        </View>
      </View>

      <View style={[styles.track, { backgroundColor: colors.border }]}>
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

      <View style={styles.stepper}>
        {SYNC_STAGES.map((stage, idx) => {
          const reached = idx <= phaseInfo.stageIndex;
          return (
            <View key={stage.key} style={styles.stepItem}>
              <View
                style={[
                  styles.stepBar,
                  { backgroundColor: reached ? toneColor : colors.border },
                ]}
              />
              <Text
                style={[
                  TYPO.sm,
                  {
                    color: reached ? colors.textPrimary : colors.textMuted,
                    fontWeight: idx === phaseInfo.stageIndex ? "700" : "400",
                  },
                ]}
              >
                {stage.label}
              </Text>
            </View>
          );
        })}
      </View>

      <View style={[styles.metricsGrid, { borderTopColor: colors.border }]}>
        <View style={styles.metricCell}>
          <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
            {job.activities_seen ?? 0} / {job.activities_upserted ?? 0}
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>发现 / 入库</Text>
        </View>
        <View style={styles.metricCell}>
          <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
            {job.streams_inserted ?? 0}
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>明细流</Text>
        </View>
        <View style={styles.metricCell}>
          <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
            {job.wellness_days ?? 0}
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>恢复天数</Text>
        </View>
        <View style={styles.metricCell}>
          <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
            {winTotal > 0 ? `${winDone}/${winTotal}` : "--"}
          </Text>
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>时间窗口</Text>
        </View>
      </View>

      {job.window_start || job.window_end ? (
        <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
          同步范围：{job.window_start ?? "--"} ~ {job.window_end ?? "--"}
        </Text>
      ) : null}

      {job.error || (job.errors_count ?? 0) > 0 ? (
        <View style={[styles.errBox, { borderColor: colors.danger }]}>
          <Text style={[TYPO.sm, { color: colors.danger }]}>
            {job.error || job.errors?.[0]?.message || `本次同步出现 ${job.errors_count} 处异常`}
          </Text>
        </View>
      ) : null}

      {active ? (
        <PressableScale
          disabled={busyAction || Boolean(job.cancel_requested)}
          onPress={() => onCancel(job.id)}
          style={[styles.actionBtn, { borderColor: colors.border }]}
        >
          <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>
            {job.cancel_requested ? "正在取消…" : "取消本次同步"}
          </Text>
        </PressableScale>
      ) : showRetry ? (
        <PressableScale
          disabled={busyAction}
          onPress={() => onRetry(job.id)}
          style={[styles.actionBtn, { borderColor: colors.accent }]}
        >
          <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>重试本次任务</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 14, padding: 14, borderRadius: 12, borderWidth: 1, gap: 10 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  phaseRow: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  statusRight: { flexDirection: "row", alignItems: "center" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3 },
  stepper: { flexDirection: "row", gap: 8 },
  stepItem: { flex: 1, gap: 4 },
  stepBar: { height: 3, borderRadius: 2 },
  metricsGrid: { flexDirection: "row", paddingTop: 10, borderTopWidth: 1, gap: 6 },
  metricCell: { flex: 1, gap: 2 },
  tabular: { fontVariant: ["tabular-nums"] },
  errBox: { padding: 10, borderRadius: 8, borderWidth: 1 },
  actionBtn: {
    marginTop: 2,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
  },
});
