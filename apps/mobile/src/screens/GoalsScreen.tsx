import React, { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronRight, Stamp, Trash2 } from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { GoalMilestonesCard } from "../components/GoalMilestonesCard";
import { TaperReadinessCard } from "../components/TaperReadinessCard";
import { PressableScale } from "../components/motion/PressableScale";
import { SegmentedControl } from "../components/motion/SegmentedControl";
import { MarathonPicker, type MarathonSelection } from "../components/MarathonPicker";
import { apiJson } from "../services/api-client";
import { daysUntil, formatClockTime, formatDistanceKm } from "../core/format";
import { DISTANCE_METERS, parseRaceTimeToSeconds, type DistanceCategory } from "../core/marathons";
import type { RootStackParamList } from "../navigation/types";

const DISTANCE_PRESETS = [
  { key: "5k" as DistanceCategory, label: "5K", km: "5" },
  { key: "10k" as DistanceCategory, label: "10K", km: "10" },
  { key: "half" as DistanceCategory, label: "半马", km: "21.0975" },
  { key: "marathon" as DistanceCategory, label: "全马", km: "42.195" },
] as const;

export function GoalsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();
  const { showToast } = useToast();

  const [mode, setMode] = useState<"catalog" | "custom">("catalog");
  const [selectedEventKey, setSelectedEventKey] = useState<string | null>(null);
  const [selectedEditionId, setSelectedEditionId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [distanceKm, setDistanceKm] = useState("42.195");
  const [targetTimeStr, setTargetTimeStr] = useState("");
  const [creating, setCreating] = useState(false);

  const goals = summary?.goals ?? [];
  const upcomingGoal = goals.find((g) => { const d = daysUntil(g.target_date, summary?.today); return d !== null && d >= 0; });

  const handleSelectMarathon = ({ event, edition }: MarathonSelection) => {
    setSelectedEventKey(event.event_key);
    setSelectedEditionId(edition?.edition_id ?? null);
    setName(edition ? `${edition.year} ${event.name_zh}` : event.name_zh);
    setTargetDate(edition?.race_date ?? "");
    const avail = edition?.distances.length ? edition.distances : event.distances;
    if (avail.includes("marathon")) setDistanceKm("42.195");
    else if (avail.includes("half")) setDistanceKm("21.0975");
    else if (avail.includes("10k")) setDistanceKm("10");
    else if (avail.includes("5k")) setDistanceKm("5");
  };

  const handleCreate = async () => {
    if (!name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate.trim())) {
      showToast("请选择赛事与届数，或填写名称及 YYYY-MM-DD 日期", "error");
      return;
    }
    const targetTimeS = targetTimeStr.trim() ? parseRaceTimeToSeconds(targetTimeStr) : null;
    if (targetTimeStr.trim() && !targetTimeS) {
      showToast("目标成绩格式请用 HH:MM:SS（如 3:15:00）", "error");
      return;
    }
    setCreating(true);
    try {
      const distMeters = Math.round((Number.parseFloat(distanceKm) || DISTANCE_METERS.marathon / 1000) * 1000);
      await apiJson("/goals", {
        method: "POST",
        body: JSON.stringify({
          type: "event",
          title: name.trim(),
          target_date: targetDate.trim(),
          race_distance_m: distMeters,
          race_target_time_s: targetTimeS,
          is_primary: goals.length === 0,
          marathon_event_key: mode === "catalog" ? selectedEventKey : null,
          marathon_edition_id: mode === "catalog" && selectedEditionId && !selectedEditionId.startsWith("projected-") ? selectedEditionId : null,
        }),
      });
      setSelectedEventKey(null);
      setSelectedEditionId(null);
      setName("");
      setTargetDate("");
      setTargetTimeStr("");
      await refresh();
      showToast("目标赛事已创建，训练倒计时已更新 ✓", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "创建失败，请检查网络或日期", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = (goalId: string, goalName: string) => {
    Alert.alert("删除目标", `确认删除「${goalName}」？`, [
      { text: "取消", style: "cancel" },
      {
        text: "删除",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await apiJson(`/goals/${goalId}`, { method: "DELETE" });
              await refresh();
              showToast("目标已删除", "success");
            } catch (err) {
              showToast(err instanceof Error ? err.message : "删除失败", "error");
            }
          })();
        },
      },
    ]);
  };

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      <PressableScale onPress={() => navigation.navigate("Passport")}>
        <Card style={{ borderColor: colors.accent }}>
          <View style={styles.rowBetween}>
            <View style={styles.passportLeft}>
              <Stamp size={18} color={colors.accent} />
              <View style={{ flex: 1 }}>
                <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700" }]}>
                  马拉松赛事护照（已完赛记录）
                </Text>
                <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 2 }]}>
                  登记完赛成绩、查看完赛印章墙、大满贯进度与点亮城市
                </Text>
              </View>
            </View>
            <ChevronRight size={18} color={colors.accent} />
          </View>
        </Card>
      </PressableScale>

      <TaperReadinessCard raceDate={upcomingGoal?.target_date} goalName={upcomingGoal?.name} />

      {goals.map((g, idx) => {
        const left = daysUntil(g.target_date, summary?.today);
        return (
          <Card key={g.id} variant={idx === 0 ? "hero" : "default"}>
            <View style={styles.rowBetween}>
              <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: "700", flex: 1 }}>
                {g.name}
              </Text>
              <View style={styles.goalRight}>
                <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 13 }}>
                  {left !== null ? (left >= 0 ? `还剩 ${left} 天` : "已结束") : g.status || ""}
                </Text>
                <Pressable onPress={() => handleDelete(g.id, g.name)} style={styles.delBtn} accessibilityLabel="删除目标">
                  <Trash2 size={15} color={colors.textMuted} />
                </Pressable>
              </View>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 6 }}>
              日期：{g.target_date || "--"} · 距离：{formatDistanceKm(g.distance_m)}
              {g.target_time_s ? ` · 目标 ${formatClockTime(g.target_time_s)}` : ""}
            </Text>
            <GoalMilestonesCard goalId={g.id} />
          </Card>
        );
      })}

      <Card>
        <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: "700", marginBottom: 10 }}>
          新增目标比赛
        </Text>

        <View style={{ marginBottom: 12 }}>
          <SegmentedControl
            compact
            value={mode}
            onChange={setMode}
            options={[
              { value: "catalog", label: "从赛事库选届数" },
              { value: "custom", label: "自定义赛事" },
            ]}
          />
        </View>

        {mode === "catalog" ? (
          <View style={{ marginBottom: 12 }}>
            <MarathonPicker
              selectedEventKey={selectedEventKey}
              selectedEditionId={selectedEditionId}
              onSelect={handleSelectMarathon}
            />
          </View>
        ) : null}

        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="赛事名称，例如：2026 上海马拉松"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <TextInput
          value={targetDate}
          onChangeText={setTargetDate}
          placeholder="比赛日期 YYYY-MM-DD（选择届数自动填充）"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <View style={styles.presetRow}>
          {DISTANCE_PRESETS.map((p) => {
            const active = distanceKm === p.km;
            return (
              <Pressable
                key={p.key}
                onPress={() => setDistanceKm(p.km)}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surfaceAlt,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
              >
                <Text style={{ color: active ? colors.accent : colors.textSecondary, fontSize: 12, fontWeight: "600" }}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <TextInput
          value={distanceKm}
          onChangeText={setDistanceKm}
          keyboardType="decimal-pad"
          placeholder="自定义距离（公里）"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <TextInput
          value={targetTimeStr}
          onChangeText={setTargetTimeStr}
          placeholder="目标成绩（可选，HH:MM:SS，例如 3:15:00）"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <PressableScale
          disabled={creating}
          onPress={() => void handleCreate()}
          style={[styles.btn, { backgroundColor: colors.accent, opacity: creating ? 0.6 : 1 }]}
        >
          <Text style={{ color: colors.onAccent, fontWeight: "700" }}>
            {creating ? "保存中..." : "添加目标赛事"}
          </Text>
        </PressableScale>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  passportLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  goalRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  delBtn: { padding: 4 },
  presetRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  presetChip: { flex: 1, paddingVertical: 7, borderRadius: 8, borderWidth: 1, alignItems: "center" },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10, fontSize: 14 },
  btn: { paddingVertical: 12, borderRadius: 10, alignItems: "center" },
});
