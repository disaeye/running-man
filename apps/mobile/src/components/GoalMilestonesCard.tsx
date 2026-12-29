import React, { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { StatusPill } from "./UiPrimitives";
import { apiJson, fetchWithCache } from "../services/api-client";

export interface GoalMilestone {
  readonly milestone_id: string;
  readonly goal_id: string;
  readonly title: string;
  readonly target_date?: string | null;
  readonly target_value?: number | null;
  readonly unit?: string | null;
  readonly achieved: boolean;
  readonly achieved_at?: string | null;
  readonly result_text?: string | null;
}

export function GoalMilestonesCard({ goalId }: { readonly goalId: string }) {
  const { colors } = useTheme();
  const [items, setItems] = useState<readonly GoalMilestone[]>([]);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetchWithCache<GoalMilestone[]>(
        `goal_milestones_${goalId}`,
        `/goals/${goalId}/milestones`,
      );
      setItems(Array.isArray(res.data) ? res.data : []);
    } catch {
      setItems([]);
    }
  }, [goalId]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleAchieved = async (m: GoalMilestone) => {
    const next = !m.achieved;
    setItems((prev) =>
      prev.map((it) => (it.milestone_id === m.milestone_id ? { ...it, achieved: next } : it)),
    );
    try {
      await apiJson(`/goals/${goalId}/milestones/${m.milestone_id}`, {
        method: "PUT",
        body: JSON.stringify({ achieved: next }),
      });
    } catch {
      void load();
    }
  };

  const handleAdd = async () => {
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await apiJson(`/goals/${goalId}/milestones`, {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          target_date: targetDate.trim() || null,
        }),
      });
      setTitle("");
      setTargetDate("");
      setAdding(false);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const doneCount = items.filter((i) => i.achieved).length;

  return (
    <View style={[styles.wrap, { borderTopColor: colors.border }]}>
      <View style={styles.header}>
        <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "700" }]}>
          阶段里程碑 ({doneCount}/{items.length})
        </Text>
        <Pressable onPress={() => setAdding((v) => !v)}>
          <StatusPill label={adding ? "取消" : "+ 新增"} tone="accent" />
        </Pressable>
      </View>

      {adding ? (
        <View style={[styles.form, { backgroundColor: colors.surfaceAlt }]}>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="例如：半马模拟跑 1:35 / 月跑量 220km"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
          />
          <View style={styles.formRow}>
            <TextInput
              value={targetDate}
              onChangeText={setTargetDate}
              placeholder="目标日期 YYYY-MM-DD（可选）"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { flex: 1, color: colors.textPrimary, borderColor: colors.border }]}
            />
            <Pressable
              onPress={() => void handleAdd()}
              disabled={saving || !title.trim()}
              style={[
                styles.saveBtn,
                { backgroundColor: title.trim() ? colors.accent : colors.borderStrong },
              ]}
            >
              <Text style={{ color: colors.onAccent, fontSize: 13, fontWeight: "700" }}>
                {saving ? "保存中" : "添加"}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {items.length === 0 ? (
        <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 4 }]}>
          暂无阶段里程碑，点击右上角可拆解赛前关键节点。
        </Text>
      ) : (
        <View style={{ gap: 8, marginTop: 6 }}>
          {items.map((m) => (
            <Pressable
              key={m.milestone_id}
              onPress={() => void toggleAchieved(m)}
              style={[styles.row, { backgroundColor: colors.surfaceAlt }]}
            >
              <View
                style={[
                  styles.check,
                  {
                    borderColor: m.achieved ? colors.success : colors.borderStrong,
                    backgroundColor: m.achieved ? colors.success : "transparent",
                  },
                ]}
              >
                {m.achieved ? <Text style={styles.checkMark}>✓</Text> : null}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  style={[
                    TYPO.sm,
                    {
                      color: m.achieved ? colors.textMuted : colors.textPrimary,
                      fontWeight: "600",
                      textDecorationLine: m.achieved ? "line-through" : "none",
                    },
                  ]}
                  numberOfLines={1}
                >
                  {m.title}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
                  {m.target_date ? `目标 ${m.target_date}` : "未设日期"}
                  {m.target_value != null ? ` · ${m.target_value}${m.unit ?? ""}` : ""}
                  {m.result_text ? ` · ${m.result_text}` : ""}
                </Text>
              </View>
              <StatusPill label={m.achieved ? "已达成" : "待完成"} tone={m.achieved ? "success" : "neutral"} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  form: { borderRadius: 12, padding: 10, gap: 8, marginBottom: 8 },
  formRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  saveBtn: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 10,
  },
  check: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  checkMark: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
});
