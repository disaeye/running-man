import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  ChevronRight,
  Database,
  Flag,
  Footprints,
  Settings,
  Trophy,
  User,
} from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { formatClockTime, formatDistanceKm, formatPaceSeconds } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

export function MeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { summary, updateInfo, pendingCount } = useAppData();

  const profile = summary?.profile;
  const lifetime = summary?.lifetime;
  const shoes = (summary?.shoes ?? []).filter((s) => !s.retired);
  const records = (summary?.records ?? []).slice(0, 4);

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      <Card>
        <View style={styles.profileRow}>
          <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
            <User size={24} color={colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: colors.textPrimary }]}>
              {profile?.name || "跑者档案"}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              累计 {formatDistanceKm(lifetime?.total_distance_m, 0)} · {lifetime?.total_activities ?? 0} 次训练
            </Text>
          </View>
        </View>
        <View style={[styles.physioRow, { borderTopColor: colors.border }]}>
          <View style={styles.physioCell}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>最大心率</Text>
            <Text style={[styles.physioVal, { color: colors.textPrimary }]}>{profile?.max_hr ?? "--"}</Text>
          </View>
          <View style={styles.physioCell}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>乳酸阈值</Text>
            <Text style={[styles.physioVal, { color: colors.textPrimary }]}>{profile?.lthr ?? "--"}</Text>
          </View>
          <View style={styles.physioCell}>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>阈值配速</Text>
            <Text style={[styles.physioVal, { color: colors.textPrimary }]}>
              {formatPaceSeconds(profile?.threshold_pace_sec)}
            </Text>
          </View>
        </View>
      </Card>

      <Card style={styles.menuCard}>
        <Pressable style={[styles.menuRow, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate("Goals")}>
          <View style={styles.menuLeft}>
            <Flag size={18} color={colors.accent} />
            <Text style={[styles.menuTitle, { color: colors.textPrimary }]}>目标与赛事</Text>
          </View>
          <View style={styles.menuRight}>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>{summary?.goals?.length ?? 0} 个</Text>
            <ChevronRight size={16} color={colors.textMuted} />
          </View>
        </Pressable>

        <Pressable
          style={[styles.menuRow, { borderBottomColor: colors.border }]}
          onPress={() => navigation.navigate("DataManagement")}
        >
          <View style={styles.menuLeft}>
            <Database size={18} color={colors.success} />
            <Text style={[styles.menuTitle, { color: colors.textPrimary }]}>数据管理与同步</Text>
          </View>
          <View style={styles.menuRight}>
            {pendingCount > 0 ? (
              <Text style={{ color: colors.warning, fontSize: 12 }}>待同步 {pendingCount}</Text>
            ) : null}
            <ChevronRight size={16} color={colors.textMuted} />
          </View>
        </Pressable>

        <Pressable style={[styles.menuRow, styles.menuRowLast]} onPress={() => navigation.navigate("Settings")}>
          <View style={styles.menuLeft}>
            <Settings size={18} color={colors.textSecondary} />
            <Text style={[styles.menuTitle, { color: colors.textPrimary }]}>系统设置与版本更新</Text>
          </View>
          <View style={styles.menuRight}>
            {updateInfo?.hasUpdate ? (
              <View style={[styles.updateBadge, { backgroundColor: colors.danger }]}>
                <Text style={{ color: "#FFF", fontSize: 11, fontWeight: "700" }}>有新版本</Text>
              </View>
            ) : null}
            <ChevronRight size={16} color={colors.textMuted} />
          </View>
        </Pressable>
      </Card>

      {records.length > 0 ? (
        <Card>
          <View style={styles.menuLeft}>
            <Trophy size={16} color={colors.warning} />
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>个人纪录</Text>
          </View>
          <View style={{ marginTop: 10, gap: 8 }}>
            {records.map((r, idx) => (
              <View key={idx} style={styles.rowBetween}>
                <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
                  {r.distance_label || formatDistanceKm(r.distance_m, 0)}
                </Text>
                <Text style={[styles.physioVal, { color: colors.textPrimary }]}>
                  {formatClockTime(r.best_time_s)}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <Card>
        <View style={styles.menuLeft}>
          <Footprints size={16} color={colors.accent} />
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>在役跑鞋</Text>
        </View>
        {shoes.length > 0 ? (
          <View style={{ marginTop: 10, gap: 10 }}>
            {shoes.map((shoe) => {
              const km = (shoe.distance_m ?? 0) / 1000;
              const maxKm = (shoe.max_distance_m ?? 800_000) / 1000;
              const pct = Math.min(100, Math.round((km / maxKm) * 100));
              return (
                <View key={shoe.id}>
                  <View style={styles.rowBetween}>
                    <Text style={{ color: colors.textPrimary, fontSize: 14, fontWeight: "600" }}>
                      {shoe.name}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                      {km.toFixed(0)} / {maxKm.toFixed(0)} km
                    </Text>
                  </View>
                  <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
                    <View style={[styles.barFill, { backgroundColor: pct > 85 ? colors.warning : colors.accent, width: `${pct}%` }]} />
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 8 }}>
            暂无在役跑鞋记录
          </Text>
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  profileRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 18, fontWeight: "700" },
  physioRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 14,
  },
  physioCell: { alignItems: "center" },
  physioVal: { fontSize: 15, fontWeight: "700", marginTop: 2, fontVariant: ["tabular-nums"] },
  menuCard: { paddingVertical: 4 },
  menuRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  menuRowLast: {
    borderBottomWidth: 0,
  },
  menuLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
  menuRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  menuTitle: { fontSize: 15, fontWeight: "600" },
  sectionTitle: { fontSize: 15, fontWeight: "700" },
  updateBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  barTrack: { height: 6, borderRadius: 3, marginTop: 6, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 3 },
});
