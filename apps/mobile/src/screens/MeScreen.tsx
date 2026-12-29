import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  ChevronRight,
  Database,
  Dumbbell,
  Edit3,
  Flag,
  Footprints,
  Plus,
  Settings,
  Stamp,
  Trophy,
  User,
} from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { PressableScale } from "../components/motion/PressableScale";
import { BottomSheet } from "../components/motion/BottomSheet";
import { ProfileEditSheet } from "../components/ProfileEditSheet";
import { apiJson } from "../services/api-client";
import { formatClockTime, formatDistanceKm, formatPaceSeconds } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

export function MeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { summary, updateInfo, pendingCount, refresh } = useAppData();
  const { showToast } = useToast();

  const [shoeSheetOpen, setShoeSheetOpen] = useState(false);
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [shoeName, setShoeName] = useState("");
  const [shoeBrand, setShoeBrand] = useState("");
  const [savingShoe, setSavingShoe] = useState(false);

  const profile = summary?.profile;
  const lifetime = summary?.lifetime;
  const grade = summary?.grade;
  const shoes = (summary?.shoes ?? []).filter((s) => !s.retired);
  const records = (summary?.records ?? []).slice(0, 6);

  const handleAddShoe = async () => {
    if (!shoeName.trim()) {
      showToast("请输入跑鞋名称", "error");
      return;
    }
    setSavingShoe(true);
    try {
      await apiJson("/gear/shoes", {
        method: "POST",
        body: JSON.stringify({
          name: shoeName.trim(),
          brand: shoeBrand.trim() || undefined,
        }),
      });
      setShoeName("");
      setShoeBrand("");
      setShoeSheetOpen(false);
      showToast("新跑鞋已添加到装备库 ✓", "success");
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "添加失败", "error");
    } finally {
      setSavingShoe(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Card>
          <View style={styles.profileRow}>
            <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
              <User size={24} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.nameRow}>
                <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
                  {profile?.name || "跑者档案"}
                </Text>
                {grade?.grade ? (
                  <View style={[styles.gradeBadge, { backgroundColor: colors.accentSoft }]}>
                    <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>{grade.grade}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 2 }]}>
                累计 {formatDistanceKm(lifetime?.total_distance_m, 0)} · {lifetime?.total_activities ?? 0} 次训练
                {profile?.weight_kg ? ` · ${profile.weight_kg.toFixed(1)} kg` : ""}
              </Text>
            </View>
            <PressableScale onPress={() => setProfileSheetOpen(true)} style={styles.inlineAdd}>
              <Edit3 size={14} color={colors.accent} />
              <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>阈值/体重</Text>
            </PressableScale>
          </View>
          <View style={[styles.physioRow, { borderTopColor: colors.border }]}>
            <View style={styles.physioCell}>
              <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                {profile?.max_hr ?? "--"}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>最大心率</Text>
            </View>
            <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
            <View style={styles.physioCell}>
              <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                {profile?.lthr ?? "--"}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>乳酸阈值</Text>
            </View>
            <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
            <View style={styles.physioCell}>
              <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                {formatPaceSeconds(profile?.threshold_pace_sec)}
              </Text>
              <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>阈值配速</Text>
            </View>
          </View>
        </Card>

        <Card style={styles.menuCard}>
          <PressableScale
            scaleTo={0.985}
            style={[styles.menuRow, { borderBottomColor: colors.border }]}
            onPress={() => navigation.navigate("Goals")}
          >
            <View style={styles.menuLeft}>
              <Flag size={18} color={colors.accent} />
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>目标与赛事</Text>
            </View>
            <View style={styles.menuRight}>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
                {summary?.goals?.length ?? 0} 个
              </Text>
              <ChevronRight size={16} color={colors.textMuted} />
            </View>
          </PressableScale>

          <PressableScale
            scaleTo={0.985}
            style={[styles.menuRow, { borderBottomColor: colors.border }]}
            onPress={() => navigation.navigate("Passport")}
          >
            <View style={styles.menuLeft}>
              <Stamp size={18} color={colors.warning} />
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>马拉松赛事护照</Text>
            </View>
            <View style={styles.menuRight}>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>完赛印章</Text>
              <ChevronRight size={16} color={colors.textMuted} />
            </View>
          </PressableScale>

          <PressableScale
            scaleTo={0.985}
            style={[styles.menuRow, { borderBottomColor: colors.border }]}
            onPress={() => navigation.navigate("StrengthLog")}
          >
            <View style={styles.menuLeft}>
              <Dumbbell size={18} color={colors.accent} />
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>力量记课与动力链</Text>
            </View>
            <View style={styles.menuRight}>
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>
                {summary?.kinetic_chains_14d?.total_hard_sets
                  ? `14天 ${summary.kinetic_chains_14d.total_hard_sets} 有效组`
                  : "模板 / 分析"}
              </Text>
              <ChevronRight size={16} color={colors.textMuted} />
            </View>
          </PressableScale>

          <PressableScale
            scaleTo={0.985}
            style={[styles.menuRow, { borderBottomColor: colors.border }]}
            onPress={() => navigation.navigate("DataManagement")}
          >
            <View style={styles.menuLeft}>
              <Database size={18} color={colors.success} />
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>数据源与诊断</Text>
            </View>
            <View style={styles.menuRight}>
              {pendingCount > 0 ? (
                <Text style={[TYPO.sm, styles.tabular, { color: colors.warning, fontWeight: "600" }]}>
                  待同步 {pendingCount}
                </Text>
              ) : null}
              <ChevronRight size={16} color={colors.textMuted} />
            </View>
          </PressableScale>

          <PressableScale
            scaleTo={0.985}
            style={[styles.menuRow, styles.menuRowLast]}
            onPress={() => navigation.navigate("Settings")}
          >
            <View style={styles.menuLeft}>
              <Settings size={18} color={colors.textSecondary} />
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>系统设置与版本更新</Text>
            </View>
            <View style={styles.menuRight}>
              {updateInfo?.hasUpdate ? (
                <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>有新版本</Text>
              ) : null}
              <ChevronRight size={16} color={colors.textMuted} />
            </View>
          </PressableScale>
        </Card>

        {records.length > 0 ? (
          <Card>
            <View style={styles.menuLeft}>
              <Trophy size={16} color={colors.warning} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>个人纪录</Text>
            </View>
            <View style={{ marginTop: 10 }}>
              {records.map((r, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.recordRow,
                    {
                      borderBottomColor: colors.border,
                      borderBottomWidth: idx === records.length - 1 ? 0 : StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <View>
                    <Text style={[TYPO.body, { color: colors.textSecondary, fontWeight: "600" }]}>
                      {r.distance_label || formatDistanceKm(r.distance_m, 0)}
                    </Text>
                    {r.achieved_at ? (
                      <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 1 }]}>
                        {r.achieved_at.slice(0, 10)}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[TYPO.body, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                    {r.value_formatted || formatClockTime(r.best_time_s)}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        <Card>
          <View style={styles.rowBetween}>
            <View style={styles.menuLeft}>
              <Footprints size={16} color={colors.accent} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>在役跑鞋</Text>
            </View>
            <PressableScale onPress={() => setShoeSheetOpen(true)} style={styles.inlineAdd}>
              <Plus size={14} color={colors.accent} />
              <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>添新鞋</Text>
            </PressableScale>
          </View>
          {shoes.length > 0 ? (
            <View style={{ marginTop: 14, gap: 14 }}>
              {shoes.map((shoe) => {
                const km = (shoe.distance_m ?? 0) / 1000;
                const maxKm = (shoe.max_distance_m ?? 800_000) / 1000;
                const pct = Math.min(100, Math.round((km / maxKm) * 100));
                return (
                  <View key={shoe.id}>
                    <View style={styles.rowBetween}>
                      <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>
                        {shoe.name}
                      </Text>
                      <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
                        {km.toFixed(0)} / {maxKm.toFixed(0)} km
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
                      <View
                        style={[
                          styles.barFill,
                          { backgroundColor: pct > 85 ? colors.warning : colors.accent, width: `${pct}%` },
                        ]}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          ) : (
            <Text style={[TYPO.body, { color: colors.textMuted, marginTop: 8 }]}>
              暂无在役跑鞋，点右上角「添新鞋」开始记录跑鞋里程。
            </Text>
          )}
        </Card>
      </ScrollView>

      <BottomSheet
        visible={shoeSheetOpen}
        onClose={() => setShoeSheetOpen(false)}
        title="添加在役跑鞋"
        subtitle="记录每双跑鞋的累计里程与轮换"
      >
        <View style={{ gap: 12, paddingBottom: 8 }}>
          <TextInput
            value={shoeName}
            onChangeText={setShoeName}
            placeholder="跑鞋名称，例如：Nike Vaporfly 3"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, TYPO.body, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
          />
          <TextInput
            value={shoeBrand}
            onChangeText={setShoeBrand}
            placeholder="品牌（可选，例如 Nike / ASICS）"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, TYPO.body, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
          />
          <PressableScale
            disabled={savingShoe}
            onPress={() => void handleAddShoe()}
            style={[styles.saveBtn, { backgroundColor: colors.accent, opacity: savingShoe ? 0.6 : 1 }]}
          >
            <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>
              {savingShoe ? "保存中..." : "添加到装备库"}
            </Text>
          </PressableScale>
        </View>
      </BottomSheet>

      <ProfileEditSheet
        visible={profileSheetOpen}
        onClose={() => setProfileSheetOpen(false)}
        profile={profile}
        todayIso={summary?.today || new Date().toISOString().slice(0, 10)}
        onSaved={() => void refresh()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  tabular: { fontVariant: ["tabular-nums"] },
  profileRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  gradeBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  physioRow: { flexDirection: "row", alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14, marginTop: 14 },
  physioCell: { flex: 1, alignItems: "center" },
  vDivider: { width: StyleSheet.hairlineWidth, height: 30 },
  menuCard: { paddingVertical: 4 },
  menuRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 15, borderBottomWidth: StyleSheet.hairlineWidth },
  menuRowLast: { borderBottomWidth: 0 },
  menuLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
  menuRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  recordRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 10 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  inlineAdd: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4, paddingLeft: 8 },
  barTrack: { height: 6, borderRadius: 3, marginTop: 8, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 3 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
  saveBtn: { marginTop: 4, paddingVertical: 13, borderRadius: 12, alignItems: "center" },
});
