import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRoute } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import { Flag, Footprints, MessageSquare, Stamp } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { useToast } from "../components/motion/ToastProvider";
import { Panel, StatusPill } from "../components/UiPrimitives";
import { SparkChart } from "../components/SparkChart";
import { PressableScale } from "../components/motion/PressableScale";
import { ActivityMetricsCards } from "../components/ActivityMetricsCards";
import { StrengthDetailView } from "../components/StrengthDetailView";
import { RouteAndProfileCard } from "../components/RouteAndProfileCard";
import { LogRaceResultSheet } from "../components/LogRaceResultSheet";
import { apiJson, fetchWithCache, mutateOrQueue } from "../services/api-client";
import { normalizeActivity, normalizeLap } from "../core/api-normalize";
import { getActivityDisplayTitle, isStrengthSport, type StrengthSessionDetail } from "../core/sport";
import type { ActivityAnalysis, ActivityLap, ActivitySummary } from "../core/types";
import { formatClockTime, formatDuration, formatPaceFromSpeed } from "../core/format";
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
        // SAFETY: API response includes optional shoe_id or gear_id keys not on ActivitySummary.
        const rawShoe =
          (dRes.data as unknown as Record<string, unknown>)?.shoe_id ??
          (dRes.data as unknown as Record<string, unknown>)?.gear_id;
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
  const validSpeeds = laps.map((l) => l.average_speed ?? 0).filter((s) => s > 0);
  const minSpeed = validSpeeds.length > 0 ? Math.min(...validSpeeds) : 0;
  const maxSpeed = validSpeeds.length > 0 ? Math.max(...validSpeeds) : 1;
  const speedSpan = Math.max(0.15, maxSpeed - minSpeed);

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView scrollEnabled={!scrubbing} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {isStrength ? (
          <StrengthDetailView detail={detail} session={strengthSession} fallbackTitle={route.params.title} />
        ) : (
          <>
            <Panel>
              <View style={styles.heroTopRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[TYPO.title, { color: colors.textPrimary }]} numberOfLines={2}>
                    {detail ? getActivityDisplayTitle(detail) : route.params.title || "训练详情"}
                  </Text>
                  <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted, marginTop: 4 }]}>
                    {detail?.start_time?.slice(0, 16).replace("T", " ") ?? ""}
                  </Text>
                </View>
                {isRace ? <StatusPill label="正式比赛" tone="accent" /> : null}
              </View>

              <View style={[styles.mainMetricRow, { backgroundColor: colors.surfaceAlt }]}>
                <View style={styles.mainMetricCol}>
                  <Text style={[styles.bigMetric, { color: colors.textPrimary }]}>
                    {detail?.distance_m != null ? (detail.distance_m / 1000).toFixed(2) : "未记录"}
                  </Text>
                  <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 3 }]}>距离（公里）</Text>
                </View>
                <View style={styles.mainMetricCol}>
                  <Text style={[styles.bigMetric, { color: colors.textPrimary }]}>{formatDuration(detail?.moving_time_s)}</Text>
                  <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 3 }]}>运动用时</Text>
                </View>
                <View style={styles.mainMetricCol}>
                  <Text style={[styles.bigMetric, { color: colors.accent }]}>{formatPaceFromSpeed(detail?.average_speed)}</Text>
                  <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 3 }]}>平均配速</Text>
                </View>
              </View>

              <View style={styles.secondaryGrid}>
                <View style={styles.secCell}>
                  <Text style={[TYPO.caption, { color: colors.textMuted }]}>平均心率</Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700", marginTop: 3 }]}>
                    {detail?.average_heartrate ? `${Math.round(detail.average_heartrate)} 次/分` : "未记录"}
                  </Text>
                </View>
                <View style={styles.secCell}>
                  <Text style={[TYPO.caption, { color: colors.textMuted }]}>最高心率</Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700", marginTop: 3 }]}>
                    {detail?.max_heartrate ? `${Math.round(detail.max_heartrate)} 次/分` : "未记录"}
                  </Text>
                </View>
                <View style={styles.secCell}>
                  <Text style={[TYPO.caption, { color: colors.textMuted }]}>累计爬升</Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700", marginTop: 3 }]}>
                    {detail?.total_elevation_gain != null ? `${Math.round(detail.total_elevation_gain)} 米` : "未记录"}
                  </Text>
                </View>
              </View>

              {detail?.run_profile?.summary_note ? (
                <View style={[styles.noteBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                  <Text style={[TYPO.sm, { color: colors.textSecondary, lineHeight: 20 }]}>
                    {detail.run_profile.summary_note}
                  </Text>
                </View>
              ) : null}

              {(analysis?.load_impact || (detail?.tss != null && detail.tss > 0)) ? (() => {
                const ctlD = analysis?.load_impact?.ctl_delta ?? Math.round((detail!.tss! / 42) * 10) / 10;
                const atlD = analysis?.load_impact?.atl_delta ?? Math.round((detail!.tss! / 7) * 10) / 10;
                const tsbD = analysis?.load_impact?.tsb_delta ?? Math.round((ctlD - atlD) * 10) / 10;
                return (
                  <View style={[styles.impactRow, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                    <View style={styles.impactCell}>
                      <Text style={[TYPO.caption, { color: colors.textMuted }]}>长期体能</Text>
                      <Text style={[TYPO.sm, styles.tabular, { color: colors.metricCtl, fontWeight: "700", marginTop: 2 }]}>
                        +{ctlD.toFixed(1)}
                      </Text>
                    </View>
                    <View style={styles.impactCell}>
                      <Text style={[TYPO.caption, { color: colors.textMuted }]}>短期疲劳</Text>
                      <Text style={[TYPO.sm, styles.tabular, { color: colors.metricAtl, fontWeight: "700", marginTop: 2 }]}>
                        +{atlD.toFixed(1)}
                      </Text>
                    </View>
                    <View style={styles.impactCell}>
                      <Text style={[TYPO.caption, { color: colors.textMuted }]}>即时状态</Text>
                      <Text style={[TYPO.sm, styles.tabular, { color: tsbD >= 0 ? colors.success : colors.warning, fontWeight: "700", marginTop: 2 }]}>
                        {tsbD >= 0 ? `+${tsbD.toFixed(1)}` : tsbD.toFixed(1)}
                      </Text>
                    </View>
                  </View>
                );
              })() : null}

              {/* Low-frequency actions moved to a quiet bottom row */}
              <View style={[styles.quietActions, { borderTopColor: colors.border }]}>
                <PressableScale
                  disabled={togglingRace}
                  onPress={() => void handleToggleRace()}
                  pressEffect="fade"
                  style={[
                    styles.quietBtn,
                    { backgroundColor: isRace ? colors.accentSoft : "transparent", borderColor: isRace ? colors.accent : colors.border },
                  ]}
                >
                  <Flag size={13} color={isRace ? colors.accent : colors.textSecondary} />
                  <Text style={[TYPO.caption, { color: isRace ? colors.accent : colors.textSecondary, fontWeight: "600" }]}>
                    {isRace ? "已标记为比赛" : "标记为比赛"}
                  </Text>
                </PressableScale>
                <PressableScale
                  onPress={() => setPassportSheetOpen(true)}
                  pressEffect="fade"
                  style={[styles.quietBtn, { borderColor: colors.border }]}
                >
                  <Stamp size={13} color={colors.textSecondary} />
                  <Text style={[TYPO.caption, { color: colors.textSecondary, fontWeight: "600" }]}>存入赛事护照</Text>
                </PressableScale>
              </View>
            </Panel>

            <RouteAndProfileCard activityId={activityId} summaryPolyline={detail?.summary_polyline} weather={detail?.weather} runProfile={detail?.run_profile} onScrubChange={setScrubbing} />

            <ActivityMetricsCards detail={detail} analysis={analysis} />

            {laps.length > 1 && hasHeartRateSeries ? (
              <Panel title="分段心率与配速" subtitle="分段真实均值连线（未做平滑修饰）">
                <SparkChart
                  onScrubChange={setScrubbing}
                  labels={laps.map((l, i) => `第 ${l.lap_index ?? i + 1} 段`)}
                  series={[
                    { name: "心率(次/分)", color: colors.danger, values: laps.map((l) => l.average_heartrate) },
                    { name: "配速(秒/公里)", color: colors.accent, values: paceCurveValues },
                  ]}
                />
              </Panel>
            ) : null}

            {laps.length > 0 ? (
              <Panel title="分公里 / 分段明细" subtitle={`共 ${laps.length} 段`}>
                <View style={[styles.lapHeader, { borderBottomColor: colors.border }]}>
                  <Text style={[TYPO.caption, styles.lapColNum, { color: colors.textMuted }]}>分段</Text>
                  <Text style={[TYPO.caption, styles.lapColBar, { color: colors.textMuted }]}>相对配速</Text>
                  <Text style={[TYPO.caption, styles.lapColPace, { color: colors.textMuted }]}>配速</Text>
                  <Text style={[TYPO.caption, styles.lapColHr, { color: colors.textMuted }]}>心率</Text>
                </View>
                {laps.slice(0, 30).map((lap, idx) => {
                  const lapNum = lap.lap_index ?? idx + 1;
                  const isFastest = fastestLapIdx !== null && lapNum === fastestLapIdx;
                  const spd = lap.average_speed ?? 0;
                  const barPct = spd > 0 ? Math.round(28 + ((spd - minSpeed) / speedSpan) * 72) : 10;
                  return (
                    <View
                      key={idx}
                      style={[
                        styles.lapRow,
                        {
                          borderBottomColor: colors.border,
                          borderBottomWidth: idx === Math.min(laps.length, 30) - 1 ? 0 : StyleSheet.hairlineWidth,
                          backgroundColor: isFastest ? colors.accentSoft : "transparent",
                        },
                      ]}
                    >
                      <Text style={[TYPO.caption, styles.lapColNum, { color: isFastest ? colors.accent : colors.textMuted, fontWeight: isFastest ? "700" : "500" }]}>
                        #{lapNum}{isFastest ? " 快" : ""}
                      </Text>
                      <View style={styles.lapColBar}>
                        <View style={[styles.lapBarTrack, { backgroundColor: colors.surfaceAlt }]}>
                          <View
                            style={[
                              styles.lapBarFill,
                              {
                                width: `${Math.max(10, Math.min(100, barPct))}%`,
                                backgroundColor: isFastest ? colors.accent : colors.zone2,
                              },
                            ]}
                          />
                        </View>
                      </View>
                      <Text style={[TYPO.caption, styles.lapColPace, { color: isFastest ? colors.accent : colors.textPrimary, fontWeight: isFastest ? "700" : "500" }]}>
                        {formatPaceFromSpeed(lap.average_speed)}
                      </Text>
                      <Text style={[TYPO.caption, styles.lapColHr, { color: colors.textSecondary }]}>
                        {lap.average_heartrate ? `${Math.round(lap.average_heartrate)}` : "--"}
                      </Text>
                    </View>
                  );
                })}
              </Panel>
            ) : null}
          </>
        )}

        <Panel
          title="主观体感"
          subtitle="记录本次训练的身体吃力程度"
          right={
            <Text style={[TYPO.caption, { color: rpeStatus === "保存失败" ? colors.danger : colors.textMuted }]}>
              {rpeStatus || (selectedRpe ? `当前 ${selectedRpe}/10` : "轻触即存")}
            </Text>
          }
        >
          <View style={styles.rpeRow}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
              const active = selectedRpe === val;
              return (
                <PressableScale
                  key={val}
                  scaleTo={0.94}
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
        </Panel>

        {!isStrength && shoes.length > 0 ? (
          <Panel title="本场跑鞋">
            <View style={styles.shoeRow}>
              {shoes.map((shoe) => {
                const active = selectedShoeId === shoe.id;
                return (
                  <PressableScale
                    key={shoe.id}
                    onPress={() => void handleAssignShoe(shoe.id, shoe.name)}
                    style={[
                      styles.shoeChip,
                      { backgroundColor: active ? colors.accentSoft : colors.surfaceAlt, borderColor: active ? colors.accent : colors.border },
                    ]}
                  >
                    <Footprints size={13} color={active ? colors.accent : colors.textMuted} />
                    <Text style={[TYPO.sm, { color: active ? colors.accent : colors.textPrimary, fontWeight: "600" }]}>{shoe.name}</Text>
                  </PressableScale>
                );
              })}
            </View>
          </Panel>
        ) : null}

        <PressableScale
          onPress={() =>
            openCoach({
              contextLabel: `${isStrength ? "力量复盘" : "跑步复盘"}: ${detail ? getActivityDisplayTitle(detail) : activityId}`,
              initialPrompts: isStrength
                ? ["评估这次力量训练的动作安排和负荷是否合理", "结合我接下来的跑步课表，下肢恢复需要注意什么？"]
                : ["分析这次训练的配速稳定性、心率区间分布和心率漂移", "结合这次负荷，明天是否需要调整恢复？"],
            })
          }
          style={[styles.reviewBtn, { backgroundColor: colors.accent }]}
        >
          <MessageSquare size={16} color={colors.onAccent} />
          <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>教练复盘本次训练</Text>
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
  scroll: { paddingHorizontal: 18, paddingTop: 8, gap: 16, paddingBottom: 32 },
  tabular: { fontVariant: ["tabular-nums"] },
  heroTopRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  mainMetricRow: { flexDirection: "row", borderRadius: 12, paddingVertical: 14, paddingHorizontal: 8, marginTop: 14 },
  mainMetricCol: { flex: 1, minWidth: 0, alignItems: "center" },
  bigMetric: { fontSize: 22, lineHeight: 27, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
  secondaryGrid: { flexDirection: "row", marginTop: 14, gap: 8 },
  noteBox: { marginTop: 10, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  impactRow: { marginTop: 10, flexDirection: "row", borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  impactCell: { flex: 1, alignItems: "center" },
  secCell: { flex: 1, minWidth: 0 },
  quietActions: { flexDirection: "row", gap: 10, marginTop: 14, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  quietBtn: { flex: 1, minHeight: 38, borderRadius: 9, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  lapHeader: { flexDirection: "row", alignItems: "center", paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  lapRow: { flexDirection: "row", alignItems: "center", minHeight: 38, borderRadius: 6, paddingHorizontal: 4, gap: 8 },
  lapColNum: { width: 46, fontVariant: ["tabular-nums"] },
  lapColBar: { flex: 1 },
  lapBarTrack: { height: 8, borderRadius: 4, overflow: "hidden" },
  lapBarFill: { height: "100%", borderRadius: 4 },
  lapColPace: { width: 52, textAlign: "right", fontVariant: ["tabular-nums"] },
  lapColHr: { width: 38, textAlign: "right", fontVariant: ["tabular-nums"] },
  rpeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  rpeBtn: { width: "18%", flexGrow: 1, minHeight: 44, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  shoeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  shoeChip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, minHeight: 40, borderRadius: 10, borderWidth: 1 },
  reviewBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 50, borderRadius: 12 },
});
