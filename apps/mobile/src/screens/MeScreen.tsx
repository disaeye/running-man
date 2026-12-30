import React, { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronRight, Edit3 } from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { PressableScale } from "../components/motion/PressableScale";
import { BottomSheet } from "../components/motion/BottomSheet";
import { ProfileEditSheet } from "../components/ProfileEditSheet";
import { TaperReadinessCard } from "../components/TaperReadinessCard";
import { apiJson } from "../services/api-client";
import { daysUntil, formatClockTime, formatDistanceKm, formatPaceSeconds, localTodayIso } from "../core/format";
import { resolveMeSpotlight } from "../core/slot-resolvers";
import type { MainTabParamList, RootStackParamList } from "../navigation/types";

export function MeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<MainTabParamList, "Me">>();
  const scrollRef = useRef<ScrollView>(null);
  const shoesYRef = useRef<number>(0);
  const { colors } = useTheme();
  const { summary, updateInfo, pendingCount, refresh } = useAppData();
  const { showToast } = useToast();

  const [shoeSheetOpen, setShoeSheetOpen] = useState(false);
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [shoeName, setShoeName] = useState("");
  const [shoeBrand, setShoeBrand] = useState("");
  const [savingShoe, setSavingShoe] = useState(false);

  useEffect(() => {
    const focus = route.params?.focus;
    if (focus === "shoes") {
      setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, shoesYRef.current - 12), animated: true }), 120);
    } else if (focus === "profile") {
      setProfileSheetOpen(true);
    }
  }, [route.params]);

  const profile = summary?.profile;
  const lifetime = summary?.lifetime;
  const grade = summary?.grade;
  const goals = summary?.goals ?? [];
  const primaryGoal = goals.find((g) => g.status !== "completed" && g.target_date) ?? goals[0];
  const spotlight = useMemo(() => resolveMeSpotlight(summary), [summary]);
  const secondaryGoals = goals.filter((g) => g.id !== primaryGoal?.id).slice(0, 2);
  const shoes = (summary?.shoes ?? []).filter((s) => !s.retired);
  const records = (summary?.records ?? []).slice(0, 6);
  const goalDays = primaryGoal?.target_date ? daysUntil(primaryGoal.target_date, summary?.today) : null;

  const handleAddShoe = async () => {
    if (!shoeName.trim()) {
      showToast("请输入跑鞋名称", "error");
      return;
    }
    setSavingShoe(true);
    try {
      await apiJson("/gear/shoes", {
        method: "POST",
        body: JSON.stringify({ name: shoeName.trim(), brand: shoeBrand.trim() || undefined }),
      });
      setShoeName("");
      setShoeBrand("");
      setShoeSheetOpen(false);
      showToast("已添加到跑鞋库", "success");
      void refresh({ silent: true, force: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "添加失败", "error");
    } finally {
      setSavingShoe(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Athlete Masthead */}
        <View style={styles.profileHead}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.nameRow}>
              <Text style={[styles.athleteName, { color: colors.textPrimary }]}>{profile?.name || "跑者档案"}</Text>
              {grade?.grade ? <Text style={[styles.gradeText, { color: colors.accent }]}>{grade.grade}</Text> : null}
            </View>
            <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 4 }]} numberOfLines={1}>
              累计 {formatDistanceKm(lifetime?.total_distance_m, 0)} · {lifetime?.total_activities ?? 0} 次训练
              {profile?.weight_kg ? ` · ${profile.weight_kg.toFixed(1)} 公斤` : ""}
            </Text>
          </View>
          <PressableScale onPress={() => setProfileSheetOpen(true)} style={styles.inlineAction}>
            <Edit3 size={13} color={colors.textSecondary} />
            <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>生理阈值</Text>
          </PressableScale>
        </View>

        {/* Dramatic Race Countdown Poster Centerpiece */}
        <PressableScale onPress={() => navigation.navigate("Goals")}>
          <Card variant="hero" style={[styles.posterCard, { borderLeftColor: colors.accent }]}>
            {spotlight.mode === "goal" && goalDays != null ? (
              <>
                <View style={styles.posterTop}>
                  <View style={styles.posterCd}>
                    <Text style={[styles.posterDays, { color: colors.accent }]}>{Math.max(0, goalDays)}</Text>
                    <Text style={[styles.posterDaysLbl, { color: colors.textMuted }]}>天后开赛</Text>
                  </View>
                  <View style={styles.posterRight}>
                    <Text style={[styles.kicker, { color: colors.textMuted }]}>主目标赛事</Text>
                    <Text style={[styles.raceTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                      {spotlight.title}
                    </Text>
                    {spotlight.stats ? (
                      <Text style={[styles.posterMeta, { color: colors.textSecondary }]} numberOfLines={2}>
                        {spotlight.stats.map(([lbl, val]) => `${lbl} ${val}`).join(" · ")}
                      </Text>
                    ) : null}
                  </View>
                </View>
                {secondaryGoals.length > 0 ? (
                  <View style={[styles.subGoals, { borderTopColor: colors.border }]}>
                    {secondaryGoals.map((g) => (
                      <Text key={g.id} style={[TYPO.sm, { color: colors.textMuted }]} numberOfLines={1}>
                        备选 · {g.name}（{g.target_date || "--"}）
                      </Text>
                    ))}
                  </View>
                ) : null}
              </>
            ) : (
              <>
                <View style={styles.rowBetween}>
                  <Text style={[styles.kicker, { color: colors.textMuted }]}>{spotlight.eyebrow}</Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.accent, fontWeight: "700" }]}>{spotlight.rightLabel}</Text>
                </View>
                <Text style={[styles.raceTitle, { color: colors.textPrimary, marginTop: 6 }]}>{spotlight.title}</Text>
                {spotlight.subtitle ? (
                  <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 6 }]}>{spotlight.subtitle}</Text>
                ) : null}
              </>
            )}
          </Card>
        </PressableScale>

        {/* Quiet Single-Line Physiological Baselines */}
        <View style={[styles.physioInline, { borderBottomColor: colors.border }]}>
          <View style={styles.physioItem}>
            <Text style={[styles.physioLbl, { color: colors.textMuted }]}>最大心率</Text>
            <Text style={[styles.physioNum, { color: colors.textPrimary }]}>
              {profile?.max_hr ?? "--"}
              {profile?.max_hr ? <Text style={{ fontSize: 11, fontWeight: "400", color: colors.textMuted }}> 次/分</Text> : null}
            </Text>
          </View>
          <View style={[styles.vSep, { backgroundColor: colors.border }]} />
          <View style={styles.physioItem}>
            <Text style={[styles.physioLbl, { color: colors.textMuted }]}>乳酸阈值心率</Text>
            <Text style={[styles.physioNum, { color: colors.textPrimary }]}>
              {profile?.lthr ?? "--"}
              {profile?.lthr ? <Text style={{ fontSize: 11, fontWeight: "400", color: colors.textMuted }}> 次/分</Text> : null}
            </Text>
          </View>
          <View style={[styles.vSep, { backgroundColor: colors.border }]} />
          <View style={styles.physioItem}>
            <Text style={[styles.physioLbl, { color: colors.textMuted }]}>阈值配速</Text>
            <Text style={[styles.physioNum, { color: colors.textPrimary }]}>{formatPaceSeconds(profile?.threshold_pace_sec)}</Text>
          </View>
        </View>

        {primaryGoal ? <TaperReadinessCard raceDate={primaryGoal.target_date} goalName={primaryGoal.name} goalDays={goalDays} /> : null}

        <View onLayout={(e) => { shoesYRef.current = e.nativeEvent.layout.y; }}>
          <View style={styles.sectionHead}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>在役跑鞋</Text>
            <PressableScale onPress={() => setShoeSheetOpen(true)} style={styles.inlineAction}>
              <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "600" }]}>+ 添新鞋</Text>
            </PressableScale>
          </View>
          {shoes.length > 0 ? (
            shoes.map((shoe, idx) => {
              const km = (shoe.distance_m ?? 0) / 1000;
              const maxKm = (shoe.max_distance_m ?? 800_000) / 1000;
              const pct = Math.min(100, Math.round((km / maxKm) * 100));
              return (
                <View
                  key={shoe.id}
                  style={[
                    styles.shoeItem,
                    { borderBottomColor: colors.border, borderBottomWidth: idx === shoes.length - 1 ? 0 : StyleSheet.hairlineWidth },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "500", flex: 1 }]} numberOfLines={1}>
                      {shoe.name}
                    </Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: pct > 85 ? colors.warning : colors.textMuted }]}>
                      {km.toFixed(0)} / {maxKm.toFixed(0)} 公里
                    </Text>
                  </View>
                  <View style={[styles.shoeLineTrack, { backgroundColor: colors.surfaceAlt }]}>
                    <View style={[styles.shoeLineFill, { width: `${pct}%`, backgroundColor: pct > 85 ? colors.warning : colors.accent }]} />
                  </View>
                </View>
              );
            })
          ) : (
            <PressableScale onPress={() => setShoeSheetOpen(true)} style={[styles.emptyLine, { borderBottomColor: colors.border }]}>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>记录在役跑鞋，自动追踪每双鞋的衰减里程</Text>
              <ChevronRight size={15} color={colors.textMuted} />
            </PressableScale>
          )}
        </View>

        {records.length > 0 ? (
          <View>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary, marginBottom: 4 }]}>个人最佳</Text>
            {records.map((r, idx) => (
              <View
                key={idx}
                style={[
                  styles.recordRow,
                  { borderBottomColor: colors.border, borderBottomWidth: idx === records.length - 1 ? 0 : StyleSheet.hairlineWidth },
                ]}
              >
                <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "500" }]}>
                  {r.distance_label || formatDistanceKm(r.distance_m, 0)}
                </Text>
                <View style={styles.recRight}>
                  {r.achieved_at ? <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>{r.achieved_at.slice(0, 10)}</Text> : null}
                  <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700", minWidth: 68, textAlign: "right" }]}>
                    {r.value_formatted || formatClockTime(r.best_time_s)}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        <View style={[styles.utilList, { borderTopColor: colors.border }]}>
          <PressableScale onPress={() => navigation.navigate("Passport")} style={[styles.utilRow, { borderBottomColor: colors.border }]}>
            <Text style={[TYPO.body, { color: colors.textPrimary }]}>马拉松护照</Text>
            <View style={styles.utilRight}>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>完赛印章与城市</Text>
              <ChevronRight size={15} color={colors.textMuted} />
            </View>
          </PressableScale>
          <PressableScale onPress={() => navigation.navigate("DataManagement")} style={[styles.utilRow, { borderBottomColor: colors.border }]}>
            <Text style={[TYPO.body, { color: colors.textPrimary }]}>数据源与同步</Text>
            <View style={styles.utilRight}>
              <Text style={[TYPO.sm, { color: pendingCount > 0 ? colors.warning : colors.textMuted }]}>
                {pendingCount > 0 ? `待传 ${pendingCount} 项` : "正常"}
              </Text>
              <ChevronRight size={15} color={colors.textMuted} />
            </View>
          </PressableScale>
          <PressableScale onPress={() => navigation.navigate("Settings")} style={styles.utilRowLast}>
            <Text style={[TYPO.body, { color: colors.textPrimary }]}>设置与更新</Text>
            <View style={styles.utilRight}>
              <Text style={[TYPO.sm, { color: updateInfo?.hasUpdate ? colors.accent : colors.textMuted, fontWeight: updateInfo?.hasUpdate ? "600" : "400" }]}>
                {updateInfo?.hasUpdate ? "有新版本" : "已是最新"}
              </Text>
              <ChevronRight size={15} color={colors.textMuted} />
            </View>
          </PressableScale>
        </View>
      </ScrollView>

      <BottomSheet visible={shoeSheetOpen} onClose={() => setShoeSheetOpen(false)} title="添加在役跑鞋" subtitle="记录每双跑鞋的累计里程与轮换">
        <View style={{ gap: 12, paddingBottom: 8 }}>
          <TextInput
            value={shoeName}
            onChangeText={setShoeName}
            placeholder="跑鞋名称，例如：飞影 PB 4"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, TYPO.body, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
          />
          <TextInput
            value={shoeBrand}
            onChangeText={setShoeBrand}
            placeholder="品牌（可选）"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, TYPO.body, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
          />
          <PressableScale disabled={savingShoe} onPress={() => void handleAddShoe()} style={[styles.saveBtn, { backgroundColor: colors.accent, opacity: savingShoe ? 0.6 : 1 }]}>
            <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>{savingShoe ? "保存中..." : "添加到跑鞋库"}</Text>
          </PressableScale>
        </View>
      </BottomSheet>

      <ProfileEditSheet visible={profileSheetOpen} onClose={() => setProfileSheetOpen(false)} profile={profile} todayIso={summary?.today || localTodayIso()} onSaved={() => void refresh({ silent: true, force: true })} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 18, paddingTop: 12, gap: 22, paddingBottom: 40 },
  tabular: { fontVariant: ["tabular-nums"] },
  kicker: { fontSize: 11, fontWeight: "600", letterSpacing: 0.3 },
  profileHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  nameRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  athleteName: { fontSize: 32, lineHeight: 36, fontWeight: "700", letterSpacing: -0.8 },
  gradeText: { fontSize: 13, fontWeight: "700" },
  inlineAction: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  posterCard: { borderLeftWidth: 3, borderRadius: 12, padding: 16 },
  posterTop: { flexDirection: "row", alignItems: "center", gap: 16 },
  posterCd: { minWidth: 74, alignItems: "flex-start" },
  posterDays: { fontSize: 52, lineHeight: 56, fontWeight: "700", letterSpacing: -2, fontVariant: ["tabular-nums"], includeFontPadding: false },
  posterDaysLbl: { fontSize: 11, marginTop: 2 },
  posterRight: { flex: 1, minWidth: 0, gap: 3 },
  raceTitle: { fontSize: 18, fontWeight: "700", letterSpacing: -0.3 },
  posterMeta: { fontSize: 12, lineHeight: 17, marginTop: 2, fontVariant: ["tabular-nums"] },
  subGoals: { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 4 },
  physioInline: { flexDirection: "row", alignItems: "center", paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  physioItem: { flex: 1, alignItems: "center", gap: 3 },
  vSep: { width: StyleSheet.hairlineWidth, height: 28 },
  physioNum: { fontSize: 18, fontWeight: "700", letterSpacing: -0.3, fontVariant: ["tabular-nums"] },
  physioLbl: { fontSize: 11 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  sectionHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  sectionTitle: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
  shoeItem: { paddingVertical: 12 },
  shoeLineTrack: { height: 3, borderRadius: 2, overflow: "hidden", marginTop: 8 },
  shoeLineFill: { height: "100%", borderRadius: 2 },
  emptyLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  recordRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 12 },
  recRight: { flexDirection: "row", alignItems: "center", gap: 12 },
  utilList: { borderTopWidth: StyleSheet.hairlineWidth },
  utilRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  utilRowLast: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14 },
  utilRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
  saveBtn: { marginTop: 4, paddingVertical: 13, borderRadius: 10, alignItems: "center" },
});
