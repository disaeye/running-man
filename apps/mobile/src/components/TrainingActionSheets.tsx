import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useToast } from "./motion/ToastProvider";
import { BottomSheet } from "./motion/BottomSheet";
import { PressableScale } from "./motion/PressableScale";
import { apiJson, mutateOrQueue } from "../services/api-client";
import type { GoalItem } from "../core/types";

const WORKOUT_PRESETS = [
  { label: "轻松跑", type: "easy", sport: "Run", km: "8" },
  { label: "乳酸阈值", type: "threshold", sport: "Run", km: "12" },
  { label: "间歇跑", type: "interval", sport: "Run", km: "10" },
  { label: "长距离", type: "long_run", sport: "Run", km: "20" },
  { label: "力量训练", type: "strength", sport: "WeightTraining", km: "" },
] as const;

interface AddWorkoutSheetProps {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly dateIso: string;
  readonly onCreated: () => void;
}

export function AddWorkoutSheet({ visible, onClose, dateIso, onCreated }: AddWorkoutSheetProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [presetIdx, setPresetIdx] = useState(0);
  const [title, setTitle] = useState("有氧轻松跑");
  const [km, setKm] = useState("8");
  const [saving, setSaving] = useState(false);

  const selectPreset = (idx: number) => {
    setPresetIdx(idx);
    const p = WORKOUT_PRESETS[idx]!;
    setTitle(p.label);
    setKm(p.km);
  };

  const handleSave = async () => {
    const p = WORKOUT_PRESETS[presetIdx]!;
    if (!title.trim()) {
      showToast("请填写训练名称", "error");
      return;
    }
    setSaving(true);
    try {
      const distKm = Number.parseFloat(km);
      const res = await mutateOrQueue("POST", "/calendar", {
        event_id: `mob_${Date.now()}`,
        start_time: `${dateIso}T07:00:00Z`,
        category: "WORKOUT",
        sport_type: p.sport,
        name: title.trim(),
        training_type: p.type,
        predicted_distance_m: Number.isFinite(distKm) && distKm > 0 ? Math.round(distKm * 1000) : undefined,
      });
      onClose();
      showToast(res.queued ? "已离线暂存新训练" : `已添加至 ${dateIso} ✓`, "success");
      onCreated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "添加失败", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="添加训练课" subtitle={`日期：${dateIso}`}>
      <View style={styles.gap}>
        <View style={styles.chipRow}>
          {WORKOUT_PRESETS.map((p, idx) => {
            const active = idx === presetIdx;
            return (
              <PressableScale
                key={p.label}
                onPress={() => selectPreset(idx)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surfaceAlt,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
              >
                <Text style={{ color: active ? colors.accent : colors.textSecondary, fontSize: 12, fontWeight: "600" }}>
                  {p.label}
                </Text>
              </PressableScale>
            );
          })}
        </View>

        <Text style={[styles.label, { color: colors.textSecondary }]}>训练名称</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="例如：有氧轻松跑"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />

        {WORKOUT_PRESETS[presetIdx]?.sport === "Run" ? (
          <>
            <Text style={[styles.label, { color: colors.textSecondary }]}>目标距离（km）</Text>
            <TextInput
              value={km}
              onChangeText={setKm}
              keyboardType="decimal-pad"
              placeholder="8"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            />
          </>
        ) : null}

        <PressableScale
          disabled={saving}
          onPress={() => void handleSave()}
          style={[styles.primaryBtn, { backgroundColor: colors.accent, opacity: saving ? 0.6 : 1 }]}
        >
          <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 15 }}>
            {saving ? "保存中..." : "添加到日历"}
          </Text>
        </PressableScale>
      </View>
    </BottomSheet>
  );
}

interface PlanGenerateSheetProps {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly goals: readonly GoalItem[];
  readonly onGenerated: () => void;
}

const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export function PlanGenerateSheet({ visible, onClose, goals, onGenerated }: PlanGenerateSheetProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const activeGoals = goals.filter((g) => g.status !== "completed");
  const [goalId, setGoalId] = useState(activeGoals[0]?.id ?? "");
  const [restDays, setRestDays] = useState(2);
  const [longRunDay, setLongRunDay] = useState(6);
  const [generating, setGenerating] = useState(false);

  const selectedGoalId = goalId || activeGoals[0]?.id || "";

  const handleGenerate = async () => {
    if (!selectedGoalId) {
      showToast("请先创建一个比赛目标", "error");
      return;
    }
    setGenerating(true);
    try {
      await apiJson("/plan/generate", {
        method: "POST",
        body: JSON.stringify({
          goal_id: selectedGoalId,
          rest_days: restDays,
          long_run_day: longRunDay,
        }),
      });
      onClose();
      showToast("周期训练计划已生成 ✓", "success");
      onGenerated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "生成失败，请稍后重试", "error");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="生成周期训练计划" subtitle="结合历史能力自动排课">
      <View style={styles.gap}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>目标赛事</Text>
        <View style={styles.chipRow}>
          {activeGoals.map((g) => {
            const active = g.id === selectedGoalId;
            return (
              <PressableScale
                key={g.id}
                onPress={() => setGoalId(g.id)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surfaceAlt,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
              >
                <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 12, fontWeight: "600" }}>
                  {g.name}
                </Text>
              </PressableScale>
            );
          })}
        </View>

        <Text style={[styles.label, { color: colors.textSecondary }]}>每周休息天数：{restDays} 天</Text>
        <View style={styles.chipRow}>
          {[1, 2, 3].map((d) => (
            <PressableScale
              key={d}
              onPress={() => setRestDays(d)}
              style={[
                styles.chip,
                {
                  backgroundColor: restDays === d ? colors.accentSoft : colors.surfaceAlt,
                  borderColor: restDays === d ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: restDays === d ? colors.accent : colors.textPrimary, fontSize: 12, fontWeight: "600" }}>
                每周跑 {7 - d} 天
              </Text>
            </PressableScale>
          ))}
        </View>

        <Text style={[styles.label, { color: colors.textSecondary }]}>长距离训练日</Text>
        <View style={styles.chipRow}>
          {[5, 6].map((dayIdx) => (
            <PressableScale
              key={dayIdx}
              onPress={() => setLongRunDay(dayIdx)}
              style={[
                styles.chip,
                {
                  backgroundColor: longRunDay === dayIdx ? colors.accentSoft : colors.surfaceAlt,
                  borderColor: longRunDay === dayIdx ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: longRunDay === dayIdx ? colors.accent : colors.textPrimary, fontSize: 12, fontWeight: "600" }}>
                {WEEKDAYS[dayIdx]}
              </Text>
            </PressableScale>
          ))}
        </View>

        <PressableScale
          disabled={generating || !selectedGoalId}
          onPress={() => void handleGenerate()}
          style={[styles.primaryBtn, { backgroundColor: colors.accent, opacity: generating || !selectedGoalId ? 0.5 : 1 }]}
        >
          <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 15 }}>
            {generating ? "生成中..." : "立即生成周期计划"}
          </Text>
        </PressableScale>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 10, paddingBottom: 8 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  label: { fontSize: 12, fontWeight: "600", marginTop: 2 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  primaryBtn: { marginTop: 6, paddingVertical: 13, borderRadius: 12, alignItems: "center" },
});
