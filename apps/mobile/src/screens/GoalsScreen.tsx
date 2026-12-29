import React, { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { apiJson } from "../services/api-client";
import { daysUntil, formatClockTime, formatDistanceKm } from "../core/format";

export function GoalsScreen() {
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();
  const [name, setName] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [distanceKm, setDistanceKm] = useState("21.0975");
  const [creating, setCreating] = useState(false);

  const goals = summary?.goals ?? [];

  const handleCreate = async () => {
    if (!name.trim() || !targetDate.trim()) {
      Alert.alert("请填写完整", "需要赛事名称与目标日期（YYYY-MM-DD）");
      return;
    }
    setCreating(true);
    try {
      await apiJson("/goals", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          target_date: targetDate.trim(),
          distance_m: Math.round((Number.parseFloat(distanceKm) || 21.0975) * 1000),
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

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      {goals.map((g) => {
        const left = daysUntil(g.target_date, summary?.today);
        return (
          <Card key={g.id}>
            <View style={styles.rowBetween}>
              <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: "700" }}>{g.name}</Text>
              <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 13 }}>
                {left !== null ? (left >= 0 ? `还剩 ${left} 天` : "已结束") : g.status || ""}
              </Text>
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
          placeholder="比赛日期 YYYY-MM-DD"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <TextInput
          value={distanceKm}
          onChangeText={setDistanceKm}
          keyboardType="decimal-pad"
          placeholder="距离（公里，如 42.195）"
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
  scroll: { padding: 16, gap: 12 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10, fontSize: 14 },
  btn: { paddingVertical: 12, borderRadius: 10, alignItems: "center" },
});
