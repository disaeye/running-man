import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "./motion/ToastProvider";
import { BottomSheet } from "./motion/BottomSheet";
import { PressableScale } from "./motion/PressableScale";
import { SegmentedControl } from "./motion/SegmentedControl";
import { MarathonPicker, type MarathonSelection } from "./MarathonPicker";
import { apiJson } from "../services/api-client";
import {
  DISTANCE_LABELS,
  parseRaceTimeToSeconds,
  type DistanceCategory,
} from "../core/marathons";

const DISTANCES: readonly DistanceCategory[] = ["marathon", "half", "10k", "5k"];

export interface RaceResultInitialData {
  readonly activityId?: string;
  readonly eventName?: string;
  readonly raceDate?: string;
  readonly distance?: DistanceCategory;
  readonly netTimeStr?: string;
}

interface Props {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onSaved: () => void;
  readonly initialData?: RaceResultInitialData;
}

export function LogRaceResultSheet({ visible, onClose, onSaved, initialData }: Props) {
  const { colors } = useTheme();
  const { showToast } = useToast();

  const [mode, setMode] = useState<"catalog" | "custom">("catalog");
  const [selectedEventKey, setSelectedEventKey] = useState<string | null>(null);
  const [selectedEditionId, setSelectedEditionId] = useState<string | null>(null);
  const [eventName, setEventName] = useState("");
  const [raceDate, setRaceDate] = useState("");
  const [distance, setDistance] = useState<DistanceCategory>("marathon");
  const [netTimeStr, setNetTimeStr] = useState("");
  const [gunTimeStr, setGunTimeStr] = useState("");
  const [bibNumber, setBibNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [a1Certified, setA1Certified] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible || !initialData) return;
    if (initialData.eventName) setEventName(initialData.eventName);
    if (initialData.raceDate) setRaceDate(initialData.raceDate);
    if (initialData.distance) setDistance(initialData.distance);
    if (initialData.netTimeStr) setNetTimeStr(initialData.netTimeStr);
  }, [visible, initialData]);

  const handleSelectMarathon = ({ event, edition }: MarathonSelection) => {
    setSelectedEventKey(event.event_key);
    setSelectedEditionId(edition?.edition_id ?? null);
    setEventName(edition ? `${edition.year} ${event.name_zh}` : event.name_zh);
    if (edition?.race_date) setRaceDate(edition.race_date);
    setA1Certified(event.certifications.includes("CAA_A1"));
    const avail = (edition?.distances.length ? edition.distances : event.distances) as string[];
    const match = DISTANCES.find((d) => avail.includes(d));
    if (match) setDistance(match);
  };

  const resetForm = () => {
    setSelectedEventKey(null);
    setSelectedEditionId(null);
    setEventName("");
    setRaceDate("");
    setNetTimeStr("");
    setGunTimeStr("");
    setBibNumber("");
    setNotes("");
    setA1Certified(false);
  };

  const handleCreate = async () => {
    const timeS = parseRaceTimeToSeconds(netTimeStr);
    if (!eventName.trim()) {
      showToast("请选择赛事或填写赛事名称", "error");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raceDate.trim())) {
      showToast("请按 YYYY-MM-DD 格式填写完赛日期", "error");
      return;
    }
    if (!timeS) {
      showToast("请按 HH:MM:SS 或 MM:SS 填写净成绩（如 3:28:15）", "error");
      return;
    }
    const gunS = gunTimeStr.trim() ? parseRaceTimeToSeconds(gunTimeStr) : null;
    if (gunTimeStr.trim() && !gunS) {
      showToast("枪声成绩格式不正确（示例 3:29:10）", "error");
      return;
    }
    setSaving(true);
    try {
      await apiJson("/race-results", {
        method: "POST",
        body: JSON.stringify({
          event_name: eventName.trim(),
          distance_category: distance,
          time_s: timeS,
          race_date: raceDate.trim(),
          a1_certified: a1Certified,
          activity_id: initialData?.activityId ?? null,
          marathon_event_key: mode === "catalog" ? selectedEventKey : null,
          marathon_edition_id: mode === "catalog" && selectedEditionId && !selectedEditionId.startsWith("projected-") ? selectedEditionId : null,
          bib_number: bibNumber.trim() || null,
          gun_time_s: gunS,
          notes: notes.trim() || null,
        }),
      });
      resetForm();
      onClose();
      showToast("完赛印章已盖入护照 ✓", "success");
      onSaved();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存完赛记录失败", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="登记已完赛记录"
      subtitle="支持从赛事库选具体年份届次，自动计入大满贯与点亮城市"
    >
      <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
        <SegmentedControl
          compact
          value={mode}
          onChange={setMode}
          options={[
            { value: "catalog", label: "从赛事库选择" },
            { value: "custom", label: "自定义赛事" },
          ]}
        />
        {mode === "catalog" ? (
          <MarathonPicker
            selectedEventKey={selectedEventKey}
            selectedEditionId={selectedEditionId}
            onSelect={handleSelectMarathon}
          />
        ) : null}
        <TextInput
          value={eventName}
          onChangeText={setEventName}
          placeholder="赛事名称（如 2025 上海马拉松）"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <View style={styles.distRow}>
          {DISTANCES.map((d) => {
            const active = distance === d;
            return (
              <Pressable
                key={d}
                onPress={() => setDistance(d)}
                style={[
                  styles.distChip,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surfaceAlt,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
              >
                <Text style={[TYPO.sm, { color: active ? colors.accent : colors.textSecondary, fontWeight: "700" }]}>
                  {DISTANCE_LABELS[d]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <TextInput
          value={raceDate}
          onChangeText={setRaceDate}
          placeholder="完赛日期 YYYY-MM-DD（如 2025-11-30）"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <TextInput
          value={netTimeStr}
          onChangeText={setNetTimeStr}
          placeholder="净成绩 HH:MM:SS（如 3:28:15）或 MM:SS"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <TextInput
          value={gunTimeStr}
          onChangeText={setGunTimeStr}
          placeholder="枪声成绩（可选，如 3:29:10）"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <TextInput
          value={bibNumber}
          onChangeText={setBibNumber}
          placeholder="参赛号码布（可选，如 A1024）"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <TextInput
          value={notes}
          onChangeText={setNotes}
          placeholder="完赛感受 / 备注（可选）"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <PressableScale
          disabled={saving}
          onPress={() => void handleCreate()}
          style={[styles.saveBtn, { backgroundColor: colors.accent, opacity: saving ? 0.6 : 1 }]}
        >
          <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>
            {saving ? "保存中..." : "盖章录入护照"}
          </Text>
        </PressableScale>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  distRow: { flexDirection: "row", gap: 8 },
  distChip: { flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1, alignItems: "center" },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  saveBtn: { paddingVertical: 13, borderRadius: 12, alignItems: "center", marginTop: 4 },
});
