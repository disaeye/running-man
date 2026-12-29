import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "./motion/ToastProvider";
import { BottomSheet } from "./motion/BottomSheet";
import { PressableScale } from "./motion/PressableScale";
import { apiJson } from "../services/api-client";
import { parseRaceTimeToSeconds } from "../core/marathons";
import type { AthleteProfile } from "../core/types";

interface Props {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly profile?: AthleteProfile;
  readonly todayIso: string;
  readonly onSaved: () => void;
}

function paceSecToMmSs(sec?: number | null): string {
  if (!sec || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function ProfileEditSheet({ visible, onClose, profile, todayIso, onSaved }: Props) {
  const { colors } = useTheme();
  const { showToast } = useToast();

  const [hrMax, setHrMax] = useState("");
  const [restingHr, setRestingHr] = useState("");
  const [lthr, setLthr] = useState("");
  const [thresholdPace, setThresholdPace] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setHrMax(profile?.max_hr ? String(Math.round(profile.max_hr)) : "");
    setRestingHr(profile?.resting_hr ? String(Math.round(profile.resting_hr)) : "");
    setLthr(profile?.lthr ? String(Math.round(profile.lthr)) : "");
    setThresholdPace(paceSecToMmSs(profile?.threshold_pace_sec));
    setWeightKg(profile?.weight_kg ? String(profile.weight_kg) : "");
  }, [visible, profile]);

  const handleSave = async () => {
    const profilePayload: Record<string, number> = {};
    const maxVal = Number.parseInt(hrMax.trim(), 10);
    const restVal = Number.parseInt(restingHr.trim(), 10);
    const lthrVal = Number.parseInt(lthr.trim(), 10);
    const paceVal = thresholdPace.trim() ? parseRaceTimeToSeconds(thresholdPace) : null;
    const weightVal = Number.parseFloat(weightKg.trim());

    if (hrMax.trim() && (!Number.isFinite(maxVal) || maxVal < 110 || maxVal > 230)) {
      showToast("最大心率需在 110–230 bpm 之间", "error");
      return;
    }
    if (restingHr.trim() && (!Number.isFinite(restVal) || restVal < 30 || restVal > 110)) {
      showToast("静息心率需在 30–110 bpm 之间", "error");
      return;
    }
    if (lthr.trim() && (!Number.isFinite(lthrVal) || lthrVal < 100 || lthrVal > 215)) {
      showToast("乳酸阈值心率需在 100–215 bpm 之间", "error");
      return;
    }
    if (thresholdPace.trim() && (!paceVal || paceVal < 150 || paceVal > 600)) {
      showToast("阈值配速请按 MM:SS 填写（如 4:15）", "error");
      return;
    }
    if (weightKg.trim() && (!Number.isFinite(weightVal) || weightVal < 30 || weightVal > 200)) {
      showToast("体重需在 30–200 kg 之间", "error");
      return;
    }

    if (hrMax.trim()) profilePayload.hr_max = maxVal;
    if (restingHr.trim()) profilePayload.resting_hr = restVal;
    if (lthr.trim()) profilePayload.lthr = lthrVal;
    if (paceVal) profilePayload.threshold_pace = paceVal;

    setSaving(true);
    try {
      const jobs: Array<Promise<unknown>> = [];
      if (Object.keys(profilePayload).length > 0) {
        jobs.push(
          apiJson("/athletes/me", {
            method: "PUT",
            body: JSON.stringify(profilePayload),
          }),
        );
      }
      if (weightKg.trim() && Number.isFinite(weightVal)) {
        jobs.push(
          apiJson("/weight", {
            method: "POST",
            body: JSON.stringify({ date: todayIso, weight_kg: weightVal }),
          }),
        );
      }
      if (jobs.length === 0) {
        showToast("请至少填写一项要更新的生理指标", "error");
        setSaving(false);
        return;
      }
      await Promise.all(jobs);
      showToast("生理阈值与体重已更新 ✓", "success");
      onClose();
      onSaved();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存失败", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="编辑生理阈值与今日体重"
      subtitle="更新后将自动重新计算心率区间、配速区间与训练负荷"
    >
      <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 10, paddingBottom: 14 }}>
        <View style={styles.row}>
          <View style={styles.field}>
            <Text style={[TYPO.sm, { color: colors.textSecondary, marginBottom: 4 }]}>最大心率 (bpm)</Text>
            <TextInput
              value={hrMax}
              onChangeText={setHrMax}
              keyboardType="number-pad"
              placeholder="如 192"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            />
          </View>
          <View style={styles.field}>
            <Text style={[TYPO.sm, { color: colors.textSecondary, marginBottom: 4 }]}>静息心率 (bpm)</Text>
            <TextInput
              value={restingHr}
              onChangeText={setRestingHr}
              keyboardType="number-pad"
              placeholder="如 48"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            />
          </View>
        </View>

        <View style={styles.row}>
          <View style={styles.field}>
            <Text style={[TYPO.sm, { color: colors.textSecondary, marginBottom: 4 }]}>乳酸阈值心率 LTHR</Text>
            <TextInput
              value={lthr}
              onChangeText={setLthr}
              keyboardType="number-pad"
              placeholder="如 172"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            />
          </View>
          <View style={styles.field}>
            <Text style={[TYPO.sm, { color: colors.textSecondary, marginBottom: 4 }]}>阈值配速 (MM:SS)</Text>
            <TextInput
              value={thresholdPace}
              onChangeText={setThresholdPace}
              placeholder="如 4:15"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            />
          </View>
        </View>

        <View>
          <Text style={[TYPO.sm, { color: colors.textSecondary, marginBottom: 4 }]}>
            今日体重 kg（{todayIso}）
          </Text>
          <TextInput
            value={weightKg}
            onChangeText={setWeightKg}
            keyboardType="decimal-pad"
            placeholder="如 66.5"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
          />
        </View>

        <PressableScale
          disabled={saving}
          onPress={() => void handleSave()}
          style={[styles.saveBtn, { backgroundColor: colors.accent, opacity: saving ? 0.6 : 1 }]}
        >
          <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>
            {saving ? "保存中..." : "保存生理参数"}
          </Text>
        </PressableScale>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10 },
  field: { flex: 1 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  saveBtn: { marginTop: 4, paddingVertical: 13, borderRadius: 12, alignItems: "center" },
});
