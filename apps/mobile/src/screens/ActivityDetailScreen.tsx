import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRoute } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import { Flag, Footprints, MessageSquare, Stamp } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { SparkChart } from "../components/SparkChart";
import { PressableScale } from "../components/motion/PressableScale";
import { ActivityMetricsCards } from "../components/ActivityMetricsCards";
import { StrengthDetailView } from "../components/StrengthDetailView";
import { RouteAndProfileCard } from "../components/RouteAndProfileCard";
import { LogRaceResultSheet } from "../components/LogRaceResultSheet";
import { apiJson, fetchWithCache, mutateOrQueue } from "../services/api-client";
import { normalizeActivity, normalizeLap } from "../core/api-normalize";
import { isStrengthSport, type StrengthSessionDetail } from "../core/sport";
import type { ActivityAnalysis, ActivityLap, ActivitySummary } from "../core/types";
import { formatClockTime, formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import type { DistanceCategory } from "../core/marathons";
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
  const [strengthSession, setStrengthSession] = useState<StrengthSessionDetail | null>(null);
  const [selectedRpe, setSelectedRpe] = useState<number | null>(null);
  const [selectedShoeId, setSelectedShoeId] = useState<string | null>(null);
  const [rpeStatus, setRpeStatus] = useState<string | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [isRace, setIsRace] = useState(false);
  const [togglingRace, setTogglingRace] = useState(false);
  const [passportSheetOpen, setPassportSheetOpen] = useState(false);

  const shoes = (summary?.shoes ?? []).filter((s) => !s.retired);
  const isStrength = isStrengthSport(detail?.sport_type);

  useEffect(() => {
    void (async () => {
      try {
        const dRes = await fetchWithCache<ActivitySummary>(`act_${activityId}`, `/activities/${activityId}`);
        const normDetail = normalizeActivity(dRes.data);
        setDetail(normDetail);
        setSelectedRpe(normDetail.rpe ?? null);
        setIsRace(Boolean(normDetail.is_race));
        const rawShoe = (dRes.data as unknown as Record<string, unknown>)?.shoe_id ?? (dRes.data as unknown as Record<string, unknown>)?.gear_id;
        if (typeof rawShoe === "string" && rawShoe) setSelectedShoeId(rawShoe);

        if (isStrengthSport(normDetail.sport_type)) {
          const sRes = await fetchWithCache<StrengthSessionDetail>(
            `strength_sess_${activityId}`,
            `/strength/workouts/${activityId}/session`,
          ).catch(() => null);
          if (sRes) setStrengthSession(sRes.data);
          return;
        }

        const [aRes, lRes] = await Promise.all([
          fetchWithCache<ActivityAnalysis>(`act_an_${activityId}`, `/activities/${activityId}/analysis`).catch(() => null),
          fetchWithCache<ActivityLap[]>(`act_laps_${activityId}`, `/activities/${activityId}/laps`).catch(() => null),
        ]);
        if (aRes) setAnalysis(aRes.data);
        const rawLaps = lRes?.data?.length ? lRes.data : (aRes?.data?.laps ?? []);
        setLaps(rawLaps.map(normalizeLap));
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
      setRpeStatus(res.queued ? "已离线暂存" : "已保存");
      showToast(res.queued ? `体感 ${rpe} 已离线暂存` : `体感 ${rpe} 已保存`, "success");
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
      showToast(`已关联跑鞋：${shoeName}`, "success");
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "关联跑鞋失败", "error");
    }
  };


  const handleToggleRace = async () => {
    if (togglingRace) return;
    const next = !isRace;
    setTogglingRace(true);
    setIsRace(next);
    try {
      await apiJson(`/activities/${activityId}/race`, {
        method: "PATCH",
        body: JSON.stringify({ is_race: next }),
      });
      showToast(next ? "已标记为正式比赛" : "已取消比赛标记", "success");
      void refresh();
    } catch (err) {
      setIsRace(!next);
      showToast(err instanceof Error ? err.message : "更新比赛标记失败", "error");
    } finally {
      setTogglingRace(false);
    }
  };

  const inferredDistance = (): DistanceCategory => {
    const m = detail?.distance_m ?? 0;
    if (m >= 38000) return "marathon";
    if (m >= 18000) return "half";
    if (m >= 8000) return "10k";
    return "5k";
  };

  const fastestLapIdx = analysis?.fastest_lap_index ?? null;
  const paceCurveValues = laps.map((l) => (l.average_speed && l.average_speed > 0 ? Math.round(1000 / l.average_speed) : null));
  const hasHeartRateSeries = laps.some((l) => l.average_heartrate != null);

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView scrollEnabled={!scrubbing} contentContainerStyle={styles.scroll}>
        {isStrength ? (
          <StrengthDetailView
            detail={detail}
            session={strengthSession}
            fallbackTitle={route.params.title}
          />
        ) : (
          <>
            <Card>
              <View style={styles.rowBetween}>
                <Text style={[TYPO.heading, { color: colors.textPrimary, flex: 1 }]}>
                  {detail?.name || route.params.title || "活动详情"}
                </Text>
                {isRace ? (
                  <View style={[styles.raceBadge, { backgroundColor: colors.accentSoft }]}>
                    <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>比赛</Text>
                  </View>
                ) : null}
              </View>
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
                    {detail?.average_heartrate ? `${Math.round(detail.average_heartrate)} 次/分` : "--"}
                  </Text>
                  <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>平均心率</Text>
                </View>
                <View style={styles.cell}>
                  <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                    {detail?.max_heartrate ? `${Math.round(detail.max_heartrate)} 次/分` : "--"}
                  </Text>
                  <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>最高心率</Text>
                </View>
                <View style={styles.cell}>
                  <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                    {detail?.total_elevation_gain != null ? `${Math.round(detail.total_elevation_gain)} 米` : "--"}
                  </Text>
                  <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>累计爬升</Text>
                </View>
              </View>
            </Card>

            <View style={styles.raceActionRow}>
              <PressableScale
                disabled={togglingRace}
                onPress={() => void handleToggleRace()}
                style={[
                  styles.raceActionBtn,
                  {
                    backgroundColor: isRace ? colors.accentSoft : colors.surface,
                    borderColor: isRace ? colors.accent : colors.border,
                  },
                ]}
              >
                <Flag size={14} color={isRace ? colors.accent : colors.textSecondary} />
                <Text style={[TYPO.sm, { color: isRace ? colors.accent : colors.textPrimary, fontWeight: "700" }]}>
                  {isRace ? "已标记为比赛" : "标记为比赛"}
                </Text>
              </PressableScale>
              <PressableScale
                onPress={() => setPassportSheetOpen(true)}
                style={[styles.raceActionBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Stamp size={14} color={colors.warning} />
                <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "700" }]}>转存至赛事护照</Text>
              </PressableScale>
            </View>

            <RouteAndProfileCard
              activityId={activityId}
              summaryPolyline={detail?.summary_polyline}
              onScrubChange={setScrubbing}
            />

            <ActivityMetricsCards detail={detail} analysis={analysis} />

            {laps.length > 1 && hasHeartRateSeries ? (
              <Card>
                <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 4 }]}>分段心率与配速曲线</Text>
                <SparkChart
                  onScrubChange={setScrubbing}
                  labels={laps.map((l, i) => `L${l.lap_index ?? i + 1}`)}
                  series={[
                    { name: "心率", color: colors.danger, values: laps.map((l) => l.average_heartrate) },
                    { name: "配速(s/km)", color: colors.accent, values: paceCurveValues },
                  ]}
                  unit=""
                />
              </Card>
            ) : null}

            {laps.length > 0 ? (
              <Card>
                <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 8 }]}>
                  分公里 / 分段明细（{laps.length} 段）
                </Text>
                <View style={{ gap: 4 }}>
                  {laps.slice(0, 30).map((lap, idx) => {
                    const lapNum = lap.lap_index ?? idx + 1;
                    const isFastest = fastestLapIdx !== null && lapNum === fastestLapIdx;
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.lapRow,
                          {
                            borderBottomColor: colors.border,
                            borderBottomWidth: idx === Math.min(laps.length, 30) - 1 ? 0 : StyleSheet.hairlineWidth,
                            backgroundColor: isFastest ? colors.accentSoft : "transparent",
                            borderRadius: isFastest ? 6 : 0,
                            paddingHorizontal: isFastest ? 6 : 0,
                          },
                        ]}
                      >
                        <Text style={[TYPO.sm, styles.tabular, { color: isFastest ? colors.accent : colors.textMuted, width: 42, fontWeight: isFastest ? "700" : "400" }]}>
                          #{lapNum}
                        </Text>
                        <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, flex: 1 }]}>
                          {formatDistanceKm(lap.distance_m, 2)}
                        </Text>
                        <Text style={[TYPO.body, styles.tabular, { color: isFastest ? colors.accent : colors.textSecondary, width: 66, fontWeight: isFastest ? "700" : "400" }]}>
                          {formatPaceFromSpeed(lap.average_speed)}
                        </Text>
                        <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, width: 64, textAlign: "right" }]}>
                          {lap.average_heartrate ? `${Math.round(lap.average_heartrate)} 次/分` : "--"}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </Card>
            ) : null}
          </>
        )}

        <Card>
          <View style={styles.rowBetween}>
            <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
              主观体感 {selectedRpe ? `(${selectedRpe}/10)` : ""}
            </Text>
            <Text style={[TYPO.sm, { color: rpeStatus === "保存失败" ? colors.danger : colors.success, fontWeight: "600" }]}>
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
                  <Text style={[TYPO.body, styles.tabular, { color: active ? colors.onAccent : colors.textPrimary, fontWeight: "700" }]}>
                    {val}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </Card>

        {!isStrength && shoes.length > 0 ? (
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

        <PressableScale
          onPress={() =>
            openCoach({
              contextLabel: `${isStrength ? "力量复盘" : "跑步复盘"}: ${detail?.name || activityId}`,
              initialPrompts: isStrength
                ? [
                    "评估这次力量训练的动作安排和负荷是否合理",
                    "结合我接下来的跑步课表，下肢恢复需要注意什么？",
                  ]
                : [
                    "分析这次训练的配速稳定性、心率区间分布和有氧解耦",
                    "结合这次负荷，明天是否需要调整恢复？",
                  ],
            })
          }
          style={[styles.reviewBtn, { backgroundColor: colors.accent }]}
        >
          <MessageSquare size={16} color={colors.onAccent} />
          <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>
            训练复盘
          </Text>
        </PressableScale>
      </ScrollView>

      <LogRaceResultSheet
        visible={passportSheetOpen}
        onClose={() => setPassportSheetOpen(false)}
        onSaved={() => void refresh()}
        initialData={{
          activityId,
          eventName: detail?.name || route.params.title || undefined,
          raceDate: detail?.start_time?.slice(0, 10),
          distance: inferredDistance(),
          netTimeStr: detail?.moving_time_s ? formatClockTime(detail.moving_time_s) : undefined,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  tabular: { fontVariant: ["tabular-nums"] },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  raceBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  raceActionRow: { flexDirection: "row", gap: 10 },
  raceActionBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  inlineHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, rowGap: 14 },
  cell: { width: "33.3%" },
  rpeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  rpeBtn: { width: "18%", paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: "center" },
  shoeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  shoeChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, borderWidth: 1 },
  lapRow: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  reviewBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14, borderRadius: 12 },
});
