import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Sparkles } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { Card } from "../components/Card";
import { SparkChart } from "../components/SparkChart";
import { fetchWithCache, mutateOrQueue } from "../services/api-client";
import type { ActivityAnalysis, ActivityLap, ActivitySummary } from "../core/types";
import { formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

export function ActivityDetailScreen() {
  const route = useRoute<RouteProp<RootStackParamList, "ActivityDetail">>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { refresh } = useAppData();
  const { activityId } = route.params;

  const [detail, setDetail] = useState<ActivitySummary | null>(null);
  const [analysis, setAnalysis] = useState<ActivityAnalysis | null>(null);
  const [laps, setLaps] = useState<ActivityLap[]>([]);
  const [selectedRpe, setSelectedRpe] = useState<number | null>(null);
  const [rpeStatus, setRpeStatus] = useState<string | null>(null);
  const [savingRpe, setSavingRpe] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [dRes, aRes, lRes] = await Promise.all([
          fetchWithCache<ActivitySummary>(`act_${activityId}`, `/activities/${activityId}`),
          fetchWithCache<ActivityAnalysis>(`act_an_${activityId}`, `/activities/${activityId}/analysis`).catch(() => null),
          fetchWithCache<ActivityLap[]>(`act_laps_${activityId}`, `/activities/${activityId}/laps`).catch(() => null),
        ]);
        setDetail(dRes.data);
        setSelectedRpe(dRes.data.rpe ?? null);
        if (aRes) setAnalysis(aRes.data);
        if (lRes) setLaps(lRes.data ?? []);
      } catch {
        // Offline without cache.
      }
    })();
  }, [activityId]);

  const handleSaveRpe = async (rpe: number) => {
    setSelectedRpe(rpe);
    setSavingRpe(true);
    setRpeStatus("保存中...");
    try {
      const res = await mutateOrQueue("PATCH", `/activities/${activityId}/rpe`, { rpe });
      setRpeStatus(res.queued ? "已离线暂存" : "已保存 ✓");
      void refresh();
    } catch (err) {
      setRpeStatus(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingRpe(false);
    }
  };

  const cls = analysis?.classification;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Card>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {detail?.name || route.params.title || "活动详情"}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>
            {detail?.start_time?.slice(0, 16).replace("T", " ") ?? ""}
          </Text>
          <View style={styles.grid}>
            <View style={styles.cell}>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>距离</Text>
              <Text style={[styles.val, { color: colors.textPrimary }]}>
                {formatDistanceKm(detail?.distance_m)}
              </Text>
            </View>
            <View style={styles.cell}>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>用时</Text>
              <Text style={[styles.val, { color: colors.textPrimary }]}>
                {formatDuration(detail?.moving_time_s)}
              </Text>
            </View>
            <View style={styles.cell}>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>平均配速</Text>
              <Text style={[styles.val, { color: colors.textPrimary }]}>
                {formatPaceFromSpeed(detail?.average_speed)}
              </Text>
            </View>
            <View style={styles.cell}>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>平均心率</Text>
              <Text style={[styles.val, { color: colors.textPrimary }]}>
                {detail?.average_heartrate ? `${Math.round(detail.average_heartrate)} bpm` : "--"}
              </Text>
            </View>
          </View>
        </Card>

        {cls ? (
          <Card style={{ borderColor: colors.accent }}>
            <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "700" }}>
              训练识别与执行质量 · {cls.label || cls.primary_type || "已识别"}
            </Text>
            <Text style={[styles.body, { color: colors.textPrimary, marginTop: 6 }]}>
              {cls.summary || cls.execution_quality || "已完成课表结构分析。"}
            </Text>
          </Card>
        ) : null}

        {laps.length > 1 ? (
          <Card>
            <Text style={[styles.section, { color: colors.textPrimary }]}>分段心率曲线</Text>
            <SparkChart
              labels={laps.map((l, i) => `L${l.lap_index ?? i + 1}`)}
              series={[
                { name: "心率", color: colors.danger, values: laps.map((l) => l.average_heartrate) },
              ]}
              unit=" bpm"
            />
          </Card>
        ) : null}

        <Card>
          <View style={styles.rowBetween}>
            <Text style={[styles.section, { color: colors.textPrimary, marginBottom: 0 }]}>
              主观感受 RPE {selectedRpe ? `(${selectedRpe}/10)` : ""}
            </Text>
            <Text style={{ color: rpeStatus?.includes("失败") ? colors.danger : colors.success, fontSize: 12, fontWeight: "600" }}>
              {rpeStatus || "轻触即存"}
            </Text>
          </View>
          <View style={styles.rpeRow}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
              const active = selectedRpe === val;
              return (
                <Pressable
                  key={val}
                  disabled={savingRpe}
                  onPress={() => void handleSaveRpe(val)}
                  style={[
                    styles.rpeBtn,
                    {
                      backgroundColor: active ? colors.accent : colors.surfaceAlt,
                      borderColor: active ? colors.accent : colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: active ? colors.onAccent : colors.textPrimary, fontWeight: "700" }}>
                    {val}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        {laps.length > 0 ? (
          <Card>
            <Text style={[styles.section, { color: colors.textPrimary }]}>分公里 / 分段明细</Text>
            <View style={{ gap: 8, marginTop: 4 }}>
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
                  <Text style={{ color: colors.textMuted, width: 44 }}>#{lap.lap_index ?? idx + 1}</Text>
                  <Text style={{ color: colors.textPrimary, flex: 1 }}>
                    {formatDistanceKm(lap.distance_m, 2)}
                  </Text>
                  <Text style={{ color: colors.textSecondary, width: 64 }}>
                    {formatPaceFromSpeed(lap.average_speed)}
                  </Text>
                  <Text style={{ color: colors.textMuted, width: 64, textAlign: "right" }}>
                    {lap.average_heartrate ? `${Math.round(lap.average_heartrate)} bpm` : "--"}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        <Pressable
          onPress={() =>
            navigation.navigate("Coach", {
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
          <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 15 }}>
            AI 深度复盘本次训练
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  title: { fontSize: 20, fontWeight: "700" },
  section: { fontSize: 15, fontWeight: "700", marginBottom: 8 },
  body: { fontSize: 14, lineHeight: 20 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 14, rowGap: 12 },
  cell: { width: "50%" },
  val: { fontSize: 17, fontWeight: "700", marginTop: 2, fontVariant: ["tabular-nums"] },
  rpeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  rpeBtn: {
    width: "18%",
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
  },
  lapRow: {
    flexDirection: "row",
    paddingVertical: 6,
  },
  reviewBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
});
