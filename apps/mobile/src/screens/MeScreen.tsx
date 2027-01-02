import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Edit3, Settings } from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "../components/motion/ToastProvider";
import { ActionButton, ListRow, Panel, StatStrip, StatusPill } from "../components/UiPrimitives";
import { ScreenHeader } from "../components/ScreenHeader";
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
  const { summary, updateInfo, pendingCount, syncing, activeSyncJob, refresh, syncAllSources } = useAppData();
  const { openCoach } = useCoach();
  const { showToast } = useToast();

  const [shoeSheetOpen, setShoeSheetOpen] = useState(false);
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [shoeName, setShoeName] = useState("");
  const [shoeBrand, setShoeBrand] = useState("");
  const [savingShoe, setSavingShoe] = useState(false);
  const [pullRefreshing, setPullRefreshing] = useState(false);

  const handlePullRefresh = () => {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    void syncAllSources().finally(() => setPullRefreshing(false));
  };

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
      <ScreenHeader
        title={profile?.name || "跑者档案"}
        eyebrow={
          grade?.grade
            ? `${grade.grade} · 累计 ${formatDistanceKm(lifetime?.total_distance_m, 0)} · ${lifetime?.total_activities ?? 0} 次训练`
            : `累计 ${formatDistanceKm(lifetime?.total_distance_m, 0)} · ${lifetime?.total_activities ?? 0} 次训练`
        }
        coachAction={{
          onPress: () =>
            openCoach({
              contextLabel: "个人档案与装备",
              initialPrompts: ["结合我当前能力，帮我制定下一个比赛目标", "我的跑鞋轮换安排合理吗？"],
            }),
        }}
        right={
          <PressableScale
            onPress={() => navigation.navigate("Settings")}
            accessibilityLabel="系统设置"
            style={[styles.iconBtn, { backgroundColor: colors.surfaceAlt }]}
          >
            <Settings size={17} color={colors.textSecondary} />
            {updateInfo?.hasUpdate ? <View style={[styles.redDot, { backgroundColor: colors.danger }]} /> : null}
          </PressableScale>
        }
      />

      <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={handlePullRefresh} tintColor={colors.accent} />}>
        {/* Primary goal card */}
        <Panel
          title={spotlight.mode === "goal" ? "主目标赛事" : spotlight.eyebrow}
          right={
            <PressableScale onPress={() => navigation.navigate("Goals")} pressEffect="fade" style={styles.linkRow}>
              <Text style={[TYPO.caption, { color: colors.accent, fontWeight: "600" }]}>目标管理</Text>
            </PressableScale>
          }
        >
          {spotlight.mode === "goal" && goalDays != null ? (
            <>
              <View style={styles.goalBody}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[TYPO.title, { color: colors.textPrimary }]} numberOfLines={2}>
                    {spotlight.title}
                  </Text>
                  <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted, marginTop: 8 }]}>
                    {primaryGoal?.target_date || "--"} 开赛
                  </Text>
                </View>
                <View style={[styles.cdBox, { backgroundColor: colors.accentSoft }]}>
                  <Text style={[styles.cdNum, { color: colors.accent }]}>{Math.max(0, goalDays)}</Text>
                  <Text style={[TYPO.label, { color: colors.accent }]}>天后开赛</Text>
                </View>
              </View>
              {spotlight.stats ? (
                <View style={[styles.goalStats, { backgroundColor: colors.surfaceAlt }]}>
                  {spotlight.stats.slice(0, 2).map(([lbl, val]) => (
                    <View key={lbl} style={{ flex: 1 }}>
                      <Text style={[TYPO.caption, { color: colors.textMuted }]}>{lbl}</Text>
                      <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700", marginTop: 2 }]}>{val}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <>
              <Text style={[TYPO.title, { color: colors.textPrimary }]}>{spotlight.title}</Text>
              {spotlight.subtitle ? (
                <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 8 }]}>{spotlight.subtitle}</Text>
              ) : null}
              <ActionButton label="设定目标赛事" variant="primary" onPress={() => navigation.navigate("Goals")} style={{ marginTop: 14 }} />
            </>
          )}
        </Panel>

        {/* Physiological profile */}
        <Panel
          title="生理参数与阈值"
          right={
            <ActionButton
              label="校准"
              size="sm"
              variant="tonal"
              icon={<Edit3 size={13} color={colors.accent} />}
              onPress={() => setProfileSheetOpen(true)}
            />
          }
        >
          <StatStrip
            items={[
              { label: "最大心率", value: profile?.max_hr ? `${profile.max_hr}` : "未记录", sub: profile?.max_hr ? "次/分" : undefined },
              { label: "乳酸阈值心率", value: profile?.lthr ? `${profile.lthr}` : "未记录", sub: profile?.lthr ? "次/分" : undefined },
              { label: "阈值配速", value: formatPaceSeconds(profile?.threshold_pace_sec) },
            ]}
          />
        </Panel>

        {primaryGoal ? (
          <TaperReadinessCard raceDate={primaryGoal.target_date} goalName={primaryGoal.name} goalDays={goalDays} />
        ) : null}

        {/* Shoes */}
        <View onLayout={(e) => { shoesYRef.current = e.nativeEvent.layout.y; }}>
          <Panel
            title="在役跑鞋"
            right={
              <ActionButton label="添新鞋" size="sm" variant="secondary" onPress={() => setShoeSheetOpen(true)} />
            }
          >
            {shoes.length > 0 ? (
              shoes.map((shoe, idx) => {
                const km = (shoe.distance_m ?? 0) / 1000;
                const maxKm = (shoe.max_distance_m ?? 800_000) / 1000;
                const pct = Math.min(100, Math.round((km / maxKm) * 100));
                const isWarn = pct >= 85;
                return (
                  <View
                    key={shoe.id}
                    style={[
                      styles.shoeItem,
                      { borderBottomColor: colors.border, borderBottomWidth: idx === shoes.length - 1 ? 0 : StyleSheet.hairlineWidth },
                    ]}
                  >
                    <View style={styles.shoeRow}>
                      <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600", flex: 1 }]} numberOfLines={1}>
                        {shoe.name}
                      </Text>
                      <Text style={[TYPO.caption, { color: isWarn ? colors.warning : colors.textSecondary, fontWeight: isWarn ? "700" : "400" }]}>
                        {km.toFixed(0)} / {maxKm.toFixed(0)} 公里
                      </Text>
                      {isWarn ? <StatusPill label="建议更换" tone="warning" /> : null}
                    </View>
                    <View style={[styles.track, { backgroundColor: colors.track }]}>
                      <View style={[styles.fill, { width: `${pct}%`, backgroundColor: isWarn ? colors.warning : colors.accent }]} />
                    </View>
                  </View>
                );
              })
            ) : (
              <View style={styles.emptyShoe}>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>记录在役跑鞋，自动追踪每双鞋的衰减里程</Text>
                <ActionButton label="添加第一双跑鞋" size="sm" variant="secondary" onPress={() => setShoeSheetOpen(true)} style={{ marginTop: 12 }} />
              </View>
            )}
          </Panel>
        </View>

        {records.length > 0 ? (
          <Panel title="个人最佳">
            {records.map((r, idx) => (
              <ListRow
                key={idx}
                title={r.distance_label || formatDistanceKm(r.distance_m, 0)}
                subtitle={r.achieved_at ? `达成日期 ${r.achieved_at.slice(0, 10)}` : undefined}
                right={
                  <Text style={[TYPO.metric, styles.tabular, { color: colors.textPrimary }]}>
                    {r.value_formatted || formatClockTime(r.best_time_s)}
                  </Text>
                }
                last={idx === records.length - 1}
              />
            ))}
          </Panel>
        ) : null}

        <Panel title="更多功能" style={{ paddingTop: 8, paddingBottom: 8 }}>
          <ListRow
            title="马拉松护照"
            subtitle="完赛印章与城市"
            onPress={() => navigation.navigate("Passport")}
          />
          <ListRow
            title="数据源与同步"
            onPress={() => navigation.navigate("DataManagement")}
            right={
              <StatusPill
                label={
                  syncing
                    ? "同步中…"
                    : activeSyncJob?.status === "failed"
                      ? "上次失败"
                      : pendingCount > 0
                        ? `待传 ${pendingCount} 项`
                        : "正常"
                }
                tone={
                  syncing
                    ? "neutral"
                    : activeSyncJob?.status === "failed"
                      ? "danger"
                      : pendingCount > 0
                        ? "warning"
                        : "success"
                }
              />
            }
          />
          <ListRow
            title="设置与更新"
            onPress={() => navigation.navigate("Settings")}
            last
            right={
              <Text style={[TYPO.caption, { color: updateInfo?.hasUpdate ? colors.accent : colors.textMuted, fontWeight: updateInfo?.hasUpdate ? "700" : "400" }]}>
                {updateInfo?.hasUpdate ? "有新版本" : "已是最新"}
              </Text>
            }
          />
        </Panel>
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
          <ActionButton label="添加到跑鞋库" variant="primary" busy={savingShoe} onPress={() => void handleAddShoe()} />
        </View>
      </BottomSheet>

      <ProfileEditSheet visible={profileSheetOpen} onClose={() => setProfileSheetOpen(false)} profile={profile} todayIso={summary?.today || localTodayIso()} onSaved={() => void refresh({ silent: true, force: true })} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 18, paddingTop: 4, gap: 16, paddingBottom: 32 },
  tabular: { fontVariant: ["tabular-nums"] },
  iconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  redDot: { position: "absolute", top: 7, right: 8, width: 6, height: 6, borderRadius: 3 },
  linkRow: { minHeight: 32, justifyContent: "center" },
  goalBody: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14 },
  cdBox: { alignItems: "center", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, minWidth: 74 },
  cdNum: { fontSize: 32, lineHeight: 36, fontWeight: "700", fontVariant: ["tabular-nums"] },
  goalStats: { flexDirection: "row", borderRadius: 12, padding: 12, marginTop: 14, gap: 12 },
  shoeItem: { paddingVertical: 12 },
  shoeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  track: { height: 5, borderRadius: 3, overflow: "hidden", marginTop: 8 },
  fill: { height: "100%", borderRadius: 3 },
  emptyShoe: { alignItems: "center", paddingVertical: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 46 },
});
