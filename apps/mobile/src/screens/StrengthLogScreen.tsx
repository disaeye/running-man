import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { CheckCircle2, Dumbbell, Trash2 } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { localTodayIso } from "../core/format";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { DatePickerField } from "../components/DatePickerField";
import { PressableScale } from "../components/motion/PressableScale";
import { SegmentedControl } from "../components/motion/SegmentedControl";
import { KineticChainsView, type KineticChainAnalytics } from "../components/KineticChainsView";
import { apiJson, fetchWithCache } from "../services/api-client";
import { formatRunnerChain } from "../core/sport";

interface TemplateExercise {
  readonly exercise_id: number;
  readonly name_cn: string;
  readonly runner_chain?: string | null;
  readonly default_sets: number;
  readonly default_reps: number;
  readonly default_duration_s?: number | null;
  readonly default_weight_kg?: number | null;
  readonly is_per_side: boolean;
}

interface StrengthTemplate {
  readonly template_key: string;
  readonly title: string;
  readonly estimated_minutes: number;
  readonly exercises: readonly TemplateExercise[];
}

interface DraftExercise {
  readonly exercise_id: number;
  readonly name_cn: string;
  readonly runner_chain?: string | null;
  readonly is_per_side: boolean;
  readonly setsCount: string;
  readonly weightKg: string;
  readonly reps: string;
  readonly durationS: string;
}

export function StrengthLogScreen() {
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();
  const { showToast } = useToast();

  const todayIso = summary?.today || localTodayIso();
  const [tab, setTab] = useState<"log" | "chains">("log");
  const [templates, setTemplates] = useState<StrengthTemplate[]>([]);
  const [analytics, setAnalytics] = useState<KineticChainAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [pullRefreshing, setPullRefreshing] = useState(false);

  const [sessionName, setSessionName] = useState("跑者核心与下肢力量");
  const [sessionDate, setSessionDate] = useState(todayIso);
  const [durationMin, setDurationMin] = useState("40");
  const [rpe, setRpe] = useState("7");
  const [notes, setNotes] = useState("");
  const [drafts, setDrafts] = useState<DraftExercise[]>([]);
  const [saving, setSaving] = useState(false);

  const applyTemplate = (tpl: StrengthTemplate) => {
    setSessionName(tpl.title);
    setDurationMin(String(tpl.estimated_minutes || 40));
    setDrafts(
      tpl.exercises.map((ex) => ({
        exercise_id: ex.exercise_id,
        name_cn: ex.name_cn,
        runner_chain: ex.runner_chain,
        is_per_side: ex.is_per_side,
        setsCount: String(ex.default_sets || 3),
        weightKg: ex.default_weight_kg != null ? String(ex.default_weight_kg) : "",
        reps: String(ex.default_reps || 10),
        durationS: ex.default_duration_s != null ? String(ex.default_duration_s) : "",
      })),
    );
  };

  const loadAll = useCallback(async (forceNetwork = false) => {
    try {
      const [tplRes, chainRes] = await Promise.all([
        fetchWithCache<{ templates: StrengthTemplate[] }>("strength_templates", "/strength/templates", {
          forceNetwork,
          onUpdate: (fresh) => setTemplates(fresh.templates ?? []),
        }),
        fetchWithCache<KineticChainAnalytics>("strength_chains_28", "/strength/analytics/kinetic-chains?days=28", {
          forceNetwork,
          onUpdate: (fresh) => setAnalytics(fresh),
        }),
      ]);
      const tpls = tplRes.data.templates ?? [];
      setTemplates(tpls);
      setAnalytics(chainRes.data);
      if (tpls.length > 0 && drafts.length === 0) {
        applyTemplate(tpls[0]);
      }
    } catch (err) {
      if (forceNetwork) showToast(err instanceof Error ? err.message : "加载力量模块失败", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const updateDraft = (idx: number, patch: Partial<DraftExercise>) => {
    setDrafts((prev) => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  };

  const removeDraft = (idx: number) => {
    setDrafts((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveSession = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sessionDate.trim())) {
      showToast("日期请按 YYYY-MM-DD 格式填写", "error");
      return;
    }
    if (drafts.length === 0) {
      showToast("请先选择一个力量模板或保留至少一个动作", "error");
      return;
    }
    const rpeVal = Number.parseInt(rpe, 10);
    const durMin = Number.parseInt(durationMin, 10);
    setSaving(true);
    try {
      const exercises = drafts.map((d, orderIndex) => {
        const count = Math.max(1, Math.min(12, Number.parseInt(d.setsCount, 10) || 3));
        const weight = d.weightKg.trim() ? Number.parseFloat(d.weightKg) : null;
        const reps = Math.max(1, Number.parseInt(d.reps, 10) || 10);
        const durS = d.durationS.trim() ? Number.parseInt(d.durationS, 10) : null;
        return {
          exercise_id: d.exercise_id,
          order_index: orderIndex,
          sets: Array.from({ length: count }, () => ({
            weight_kg: weight != null && Number.isFinite(weight) && weight >= 0 ? weight : null,
            reps,
            duration_s: durS != null && Number.isFinite(durS) && durS > 0 ? durS : null,
            is_per_side: d.is_per_side,
            rpe: Number.isFinite(rpeVal) ? rpeVal : 7,
            completed: true,
          })),
        };
      });

      const res = await apiJson<{ total_sets: number; total_volume_kg: number }>("/strength/sessions", {
        method: "POST",
        body: JSON.stringify({
          date: sessionDate.trim(),
          name: sessionName.trim() || "力量训练",
          duration_s: Number.isFinite(durMin) && durMin > 0 ? durMin * 60 : 2400,
          rpe: Number.isFinite(rpeVal) && rpeVal >= 1 && rpeVal <= 10 ? rpeVal : 7,
          notes: notes.trim() || null,
          exercises,
        }),
      });
      showToast(`已记录 ${res.total_sets} 组 / ${Math.round(res.total_volume_kg)} kg`, "success");
      setNotes("");
      await Promise.all([refresh({ silent: true, force: true }), loadAll(true)]);
      setTab("chains");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存力量记录失败", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => { setPullRefreshing(true); void loadAll(true).finally(() => setPullRefreshing(false)); }} tintColor={colors.accent} />}
      >
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { value: "log", label: "快速记力量课" },
            { value: "chains", label: "28天动力链分析" },
          ]}
        />

        {loading && templates.length === 0 && !analytics ? (
          <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 24 }} />
        ) : null}

        {tab === "log" ? (
          <>
            <Card>
              <View style={styles.inlineRow}>
                <Dumbbell size={16} color={colors.accent} />
                <Text style={[TYPO.heading, { color: colors.textPrimary }]}>选择跑者力量模板</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tplRow}>
                {templates.map((tpl) => {
                  const active = sessionName === tpl.title;
                  return (
                    <PressableScale
                      key={tpl.template_key}
                      onPress={() => applyTemplate(tpl)}
                      style={[
                        styles.tplChip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.surfaceAlt,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}
                    >
                      <Text style={[TYPO.body, { color: active ? colors.accent : colors.textPrimary, fontWeight: "700" }]}>
                        {tpl.title}
                      </Text>
                      <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]}>
                        {tpl.exercises.length} 动作 · 约 {tpl.estimated_minutes}m
                      </Text>
                    </PressableScale>
                  );
                })}
              </ScrollView>
            </Card>

            <Card>
              <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 10 }]}>课次信息</Text>
              <TextInput
                value={sessionName}
                onChangeText={setSessionName}
                placeholder="训练名称"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
              />
              <View style={styles.threeCol}>
                <DatePickerField value={sessionDate} onChange={setSessionDate} placeholder="日期" style={{ flex: 1.6 }} />
                <TextInput
                  value={durationMin}
                  onChangeText={setDurationMin}
                  keyboardType="number-pad"
                  placeholder="分钟"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, { flex: 1, color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
                />
                <TextInput
                  value={rpe}
                  onChangeText={setRpe}
                  keyboardType="number-pad"
                  placeholder="体感"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, { flex: 0.8, color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
                />
              </View>
            </Card>

            <Card>
              <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 10 }]}>
                动作与负重组数（{drafts.length}）
              </Text>
              <View style={{ gap: 10 }}>
                {drafts.map((d, idx) => (
                  <View
                    key={`${d.exercise_id}-${idx}`}
                    style={[styles.exBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700", flex: 1 }]}>
                        {d.name_cn}
                        {d.is_per_side ? " (单侧)" : ""}
                      </Text>
                      <PressableScale scaleTo={0.9} hitSlop={8} onPress={() => removeDraft(idx)} style={{ padding: 4 }}>
                        <Trash2 size={14} color={colors.textMuted} />
                      </PressableScale>
                    </View>
                    {d.runner_chain ? (
                      <Text style={[TYPO.sm, { color: colors.accent, marginTop: 2 }]}>
                        {formatRunnerChain(d.runner_chain)}
                      </Text>
                    ) : null}
                    <View style={[styles.threeCol, { marginTop: 8 }]}>
                      <TextInput
                        value={d.setsCount}
                        onChangeText={(v) => updateDraft(idx, { setsCount: v })}
                        keyboardType="number-pad"
                        placeholder="组数"
                        placeholderTextColor={colors.textMuted}
                        style={[styles.miniInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
                      />
                      <TextInput
                        value={d.weightKg}
                        onChangeText={(v) => updateDraft(idx, { weightKg: v })}
                        keyboardType="decimal-pad"
                        placeholder="重量kg(自重空)"
                        placeholderTextColor={colors.textMuted}
                        style={[styles.miniInput, { flex: 1.3, color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
                      />
                      <TextInput
                        value={d.reps}
                        onChangeText={(v) => updateDraft(idx, { reps: v })}
                        keyboardType="number-pad"
                        placeholder="次/组"
                        placeholderTextColor={colors.textMuted}
                        style={[styles.miniInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
                      />
                    </View>
                  </View>
                ))}
              </View>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="训练备注（可选）"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { marginTop: 10, color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
              />
              <PressableScale
                disabled={saving}
                onPress={() => void handleSaveSession()}
                style={[styles.saveBtn, { backgroundColor: colors.accent, opacity: saving ? 0.6 : 1 }]}
              >
                <CheckCircle2 size={16} color={colors.onAccent} />
                <Text style={[TYPO.body, { color: colors.onAccent, fontWeight: "700" }]}>
                  {saving ? "保存中..." : "保存本次力量记录"}
                </Text>
              </PressableScale>
            </Card>
          </>
        ) : (
          <KineticChainsView analytics={analytics} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tplRow: { gap: 8, paddingTop: 10 },
  tplChip: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, minWidth: 150 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, marginBottom: 8 },
  miniInput: { flex: 1, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 7, fontSize: 13 },
  threeCol: { flexDirection: "row", gap: 8 },
  exBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10 },
  saveBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 13, borderRadius: 12, marginTop: 4 },
});
