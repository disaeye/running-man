import React, { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Trash2 } from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { apiJson } from "../services/api-client";
import { daysUntil, formatClockTime, formatDistanceKm } from "../core/format";

const DISTANCE_PRESETS = [
  { label: "5K", km: "5" },
  { label: "10K", km: "10" },
  { label: "半马", km: "21.0975" },
  { label: "全马", km: "42.195" },
] as const;

export function GoalsScreen() {
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();
  const [name, setName] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [distanceKm, setDistanceKm] = useState("21.0975");
  const [creating, setCreating] = useState(false);

  const goals = summary?.goals ?? [];

  const handleCreate = async () => {
    if (!name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate.trim())) {
      Alert.alert("请检查输入", "请填写赛事名称，并按 YYYY-MM-DD 格式填写比赛日期（例如 2027-04-18）");
      return;
    }
    setCreating(true);
    try {
      await apiJson("/goals", {
        method: "POST",
        body: JSON.stringify({
          type: "event",
          title: name.trim(),
          target_date: targetDate.trim(),
          race_distance_m: Math.round((Number.parseFloat(distanceKm) || 21.0975) * 1000),
          is_primary: goals.length === 0,
        }),
      });
      setName("");
      setTargetDate("");
      await refresh();
      Alert.alert("目标已创建", "训练周期与倒计时已更新。");
    } catch (err) {
      Alert.alert("创建失败", err instanceof Error ? err.message : "请检查日期格式或网络");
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
            } catch (err) {
              Alert.alert("删除失败", err instanceof Error ? err.message : "请稍后重试");
            }
          })();
        },
      },
    ]);
  };

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      {goals.map((g) => {
        const left = daysUntil(g.target_date, summary?.today);
        return (
          <Card key={g.id}>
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
          </Card>
        );
      })}

      <Card>
        <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: "700", marginBottom: 10 }}>
          新增比赛目标
        </Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="赛事名称，例如：上海马拉松"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <TextInput
          value={targetDate}
          onChangeText={setTargetDate}
          placeholder="比赛日期 YYYY-MM-DD（如 2027-04-18）"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <View style={styles.presetRow}>
          {DISTANCE_PRESETS.map((p) => {
            const active = distanceKm === p.km;
            return (
              <Pressable
                key={p.label}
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
        <Pressable
          disabled={creating}
          onPress={() => void handleCreate()}
          style={[styles.btn, { backgroundColor: colors.accent }]}
        >
          <Text style={{ color: colors.onAccent, fontWeight: "700" }}>
            {creating ? "保存中..." : "添加目标"}
          </Text>
        </Pressable>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  goalRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  delBtn: { padding: 4 },
  presetRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  presetChip: { flex: 1, paddingVertical: 7, borderRadius: 8, borderWidth: 1, alignItems: "center" },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10, fontSize: 14 },
  btn: { paddingVertical: 12, borderRadius: 10, alignItems: "center" },
});
