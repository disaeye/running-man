import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRoute } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import { Footprints, Sparkles } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { SparkChart } from "../components/SparkChart";
import { PressableScale } from "../components/motion/PressableScale";
import { apiJson, fetchWithCache, mutateOrQueue } from "../services/api-client";
import { normalizeActivity, normalizeLap } from "../core/api-normalize";
import type { ActivityAnalysis, ActivityLap, ActivitySummary } from "../core/types";
import { formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

export function ActivityDetailScreen() {
  const route = useRoute<RouteProp<RootStackParamList, "ActivityDetail">>();
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();
  const { openCoach } = useCoach();
  const { showToast } = useToast();
  const { activityId } = route.params;

  const [detail, setDetail] = useState<ActivitySummary | null>(null);
  const [analysis, setAnalysis] = useState<ActivityAnalysis | null>(null);
  const [laps, setLaps] = useState<ActivityLap[]>([]);
  const [selectedRpe, setSelectedRpe] = useState<number | null>(null);
  const [selectedShoeId, setSelectedShoeId] = useState<string | null>(null);
  const [rpeStatus, setRpeStatus] = useState<string | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  const shoes = (summary?.shoes ?? []).filter((s) => !s.retired);

  useEffect(() => {
    void (async () => {
      try {
        const [dRes, aRes, lRes] = await Promise.all([
          fetchWithCache<ActivitySummary>(`act_${activityId}`, `/activities/${activityId}`),
          fetchWithCache<ActivityAnalysis>(`act_an_${activityId}`, `/activities/${activityId}/analysis`).catch(() => null),
          fetchWithCache<ActivityLap[]>(`act_laps_${activityId}`, `/activities/${activityId}/laps`).catch(() => null),
        ]);
        const normDetail = normalizeActivity(dRes.data);
        setDetail(normDetail);
        setSelectedRpe(normDetail.rpe ?? null);
        if (aRes) setAnalysis(aRes.data);
        if (lRes) setLaps((lRes.data ?? []).map(normalizeLap));
      } catch {
        // Offline without cache.
      }
    })();
  }, [activityId]);

  const handleSaveRpe = async (rpe: number) => {
    setSelectedRpe(rpe);
    setRpeStatus("保存中...");
    try {
      const res = await mutateOrQueue("PATCH", `/activities/${activityId}/rpe`, { rpe });
      setRpeStatus(res.queued ? "已离线暂存" : "已保存 ✓");
      showToast(res.queued ? `RPE ${rpe} 已离线暂存` : `RPE ${rpe} 已保存 ✓`, "success");
      void refresh();
    } catch (err) {
      setRpeStatus("保存失败");
      showToast(err instanceof Error ? err.message : "保存失败", "error");
    }
  };

  const handleAssignShoe = async (shoeId: string, shoeName: string) => {
    setSelectedShoeId(shoeId);
    try {
      await apiJson(`/gear/shoes/${shoeId}/assign`, {
        method: "POST",
        body: JSON.stringify({ activity_id: activityId }),
      });
      showToast(`已关联跑鞋：${shoeName} ✓`, "success");
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "关联跑鞋失败", "error");
    }
  };

  const cls = analysis?.classification;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView scrollEnabled={!scrubbing} contentContainerStyle={styles.scroll}>
        <Card>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
            {detail?.name || route.params.title || "活动详情"}
          </Text>
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 4 }]}>
            {detail?.start_time?.slice(0, 16).replace("T", " ") ?? ""}
          </Text>
          <View style={[styles.grid, { borderTopColor: colors.border }]}>
            <View style={styles.cell}>
              <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                {formatDistanceKm(detail?.distance_m)}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>距离</Text>
            </View>
            <View style={styles.cell}>
              <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                {formatDuration(detail?.moving_time_s)}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>用时</Text>
            </View>
            <View style={styles.cell}>
              <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                {formatPaceFromSpeed(detail?.average_speed)}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>平均配速</Text>
            </View>
            <View style={styles.cell}>
              <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                {detail?.average_heartrate ? `${Math.round(detail.average_heartrate)} bpm` : "--"}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>平均心率</Text>
            </View>
          </View>
        </Card>

        {cls ? (
          <Card style={{ borderLeftWidth: 3, borderLeftColor: colors.accent }}>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
              {cls.label || cls.primary_type || "训练结构识别"}
            </Text>
            <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 8 }]}>
              {cls.summary || cls.execution_quality || "已完成课表结构分析。"}
            </Text>
          </Card>
        ) : null}

        {laps.length > 1 ? (
          <Card>
            <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 4 }]}>分段心率曲线</Text>
            <SparkChart
              onScrubChange={setScrubbing}
              labels={laps.map((l, i) => `L${l.lap_index ?? i + 1}`)}
              series={[{ name: "心率", color: colors.danger, values: laps.map((l) => l.average_heartrate) }]}
              unit=" bpm"
            />
          </Card>
        ) : null}

        <Card>
          <View style={styles.rowBetween}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              主观感受 RPE {selectedRpe ? `(${selectedRpe}/10)` : ""}
            </Text>
            <Text
              style={[
                TYPO.sm,
                { color: rpeStatus === "保存失败" ? colors.danger : colors.success, fontWeight: "600" },
              ]}
            >
              {rpeStatus || "轻触即存"}
            </Text>
          </View>
          <View style={styles.rpeRow}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
              const active = selectedRpe === val;
              return (
                <PressableScale
                  key={val}
                  scaleTo={0.93}
                  onPress={() => void handleSaveRpe(val)}
                  style={[
                    styles.rpeBtn,
                    {
                      backgroundColor: active ? colors.accent : colors.surfaceAlt,
                      borderColor: active ? colors.accent : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPO.body,
                      styles.tabular,
                      { color: active ? colors.onAccent : colors.textPrimary, fontWeight: "700" },
                    ]}
                  >
                    {val}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </Card>

        {shoes.length > 0 ? (
          <Card>
            <View style={styles.inlineHeader}>
              <Footprints size={16} color={colors.accent} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>本场跑鞋</Text>
            </View>
            <View style={styles.shoeRow}>
              {shoes.map((shoe) => {
                const active = selectedShoeId === shoe.id;
                return (
                  <PressableScale
                    key={shoe.id}
                    onPress={() => void handleAssignShoe(shoe.id, shoe.name)}
                    style={[
                      styles.shoeChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.surfaceAlt,
                        borderColor: active ? colors.accent : colors.border,
                      },
                    ]}
                  >
                    <Text style={[TYPO.sm, { color: active ? colors.accent : colors.textPrimary, fontWeight: "600" }]}>
                      {shoe.name}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
          </Card>
        ) : null}

        {laps.length > 0 ? (
          <Card>
            <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 8 }]}>分公里 / 分段明细</Text>
            <View style={{ gap: 4 }}>
              {laps.slice(0, 20).map((lap, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.lapRow,
                    {
                      borderBottomColor: colors.border,
                      borderBottomWidth: idx === Math.min(laps.length, 20) - 1 ? 0 : StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, width: 44 }]}>
                    #{lap.lap_index ?? idx + 1}
                  </Text>
                  <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, flex: 1 }]}>
                    {formatDistanceKm(lap.distance_m, 2)}
                  </Text>
                  <Text style={[TYPO.body, styles.tabular, { color: colors.textSecondary, width: 68 }]}>
                    {formatPaceFromSpeed(lap.average_speed)}
                  </Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, width: 68, textAlign: "right" }]}>
                    {lap.average_heartrate ? `${Math.round(lap.average_heartrate)} bpm` : "--"}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        <PressableScale
          onPress={() =>
            openCoach({
              contextLabel: `活动复盘: ${detail?.name || activityId}`,
              initialPrompts: [
                "分析这次训练的配速稳定性和心率漂移",
                "结合这次负荷，明天是否需要调整恢复？",
              ],
            })
          }
          style={[styles.reviewBtn, { backgroundColor: colors.accent }]}
        >
          <Sparkles size={16} color={colors.onAccent} />
          <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>
            AI 深度复盘本次训练
          </Text>
        </PressableScale>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  tabular: { fontVariant: ["tabular-nums"] },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  inlineHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, rowGap: 14 },
  cell: { width: "50%" },
  rpeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  rpeBtn: { width: "18%", paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: "center" },
  shoeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  shoeChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, borderWidth: 1 },
  lapRow: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  reviewBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14, borderRadius: 12 },
});
