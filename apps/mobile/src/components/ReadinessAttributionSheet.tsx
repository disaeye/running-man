import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { BottomSheet } from "./motion/BottomSheet";
import { PressableScale } from "./motion/PressableScale";
import type { HomeSummary, ReadinessFactorItem } from "../core/types";

interface Props {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly summary: HomeSummary | null;
  readonly onOpenBody: () => void;
}

const FACTOR_META: Record<string, { label: string; group: "physio" | "load" }> = {
  hrv: { label: "心率变异趋势", group: "physio" },
  sleep: { label: "昨夜睡眠", group: "physio" },
  resting_hr: { label: "静息心率", group: "physio" },
  tsb: { label: "训练新鲜度", group: "load" },
  atl_velocity: { label: "近期负荷增速", group: "load" },
};

function statusScoreFallback(status?: string | null): number | null {
  if (!status) return null;
  if (status === "good" || status === "optimal") return 86;
  if (status === "neutral" || status === "moderate") return 66;
  if (status === "poor" || status === "low") return 38;
  return null;
}

function cleanDetail(detail?: string | null): string {
  if (!detail) return "已纳入今日评估";
  return detail
    .replace(/\bHRV\b/gi, "心率变异")
    .replace(/\bRHR\b/gi, "静息心率")
    .replace(/\bTSB\b/gi, "训练新鲜度")
    .replace(/\bATL\b/gi, "短期疲劳")
    .replace(/\bms\b/g, "毫秒")
    .replace(/\bbpm\b/g, "次/分");
}

export function ReadinessAttributionSheet({ visible, onClose, summary, onOpenBody }: Props) {
  const { colors } = useTheme();
  const readiness = summary?.coach_context?.readiness;
  const recovery = summary?.coach_context?.recovery_signals;
  const recentLoad = summary?.coach_context?.recent_load;
  const diagnosis = readiness?.diagnosis;
  const hrvTrend = readiness?.hrv_trend;

  const { physioRows, loadRows } = useMemo(() => {
    const structured = (readiness?.factor_items ?? []).filter((f) => f.status !== "missing");
    if (structured.length > 0) {
      const physio: ReadinessFactorItem[] = [];
      const load: ReadinessFactorItem[] = [];
      for (const item of structured) {
        const meta = FACTOR_META[item.name];
        if (meta?.group === "load") load.push(item);
        else physio.push(item);
      }
      return { physioRows: physio, loadRows: load };
    }

    const physio: ReadinessFactorItem[] = [];
    const load: ReadinessFactorItem[] = [];
    if (hrvTrend?.avg_7d != null || recovery?.hrv != null) {
      const bandTxt =
        hrvTrend?.band_low != null && hrvTrend?.band_high != null
          ? `7日均 ${hrvTrend.avg_7d} 毫秒（60日正常带 ${Math.round(hrvTrend.band_low)}–${Math.round(hrvTrend.band_high)}）`
          : `最新 ${Math.round(recovery?.hrv ?? hrvTrend?.avg_7d ?? 0)} 毫秒`;
      physio.push({
        name: "hrv",
        weight: 0.28,
        score: hrvTrend?.score ?? (hrvTrend?.status === "below" ? 42 : hrvTrend?.status === "above" ? 90 : 78),
        detail: bandTxt,
      });
    }
    if (recovery?.sleep_hours != null) {
      const hrs = recovery.sleep_hours;
      physio.push({
        name: "sleep",
        weight: 0.22,
        score: hrs >= 7.5 ? 90 : hrs >= 6.5 ? 74 : 48,
        detail: `昨夜睡眠 ${hrs.toFixed(1)} 小时`,
      });
    }
    if (recovery?.resting_hr != null) {
      physio.push({
        name: "resting_hr",
        weight: 0.18,
        score: 76,
        detail: `静息心率 ${Math.round(recovery.resting_hr)} 次/分`,
      });
    }
    if (recentLoad?.tsb != null) {
      const tsb = recentLoad.tsb;
      load.push({
        name: "tsb",
        weight: 0.2,
        score: tsb >= 5 ? 88 : tsb >= -10 ? 72 : tsb >= -20 ? 52 : 34,
        detail: `训练新鲜度 ${tsb >= 0 ? "+" : ""}${Math.round(tsb)}`,
      });
    }
    return { physioRows: physio, loadRows: load };
  }, [readiness?.factor_items, hrvTrend, recovery, recentLoad]);

  const diagColor =
    diagnosis?.code === "functional_overreaching"
      ? colors.danger
      : diagnosis?.code === "non_training_stress"
        ? colors.warning
        : diagnosis?.code === "productive_overload"
          ? colors.info
          : colors.success;

  const scoreColor = (s: number | null) =>
    s == null ? colors.textMuted : s >= 75 ? colors.success : s >= 55 ? colors.warning : colors.danger;

  const renderGroup = (title: string, weightHint: string, items: readonly ReadinessFactorItem[]) => {
    if (items.length === 0) return null;
    return (
      <View style={[styles.group, { borderTopColor: colors.border }]}>
        <View style={styles.groupHead}>
          <Text style={[styles.groupTitle, { color: colors.textSecondary }]}>{title}</Text>
          <Text style={[styles.groupHint, { color: colors.textMuted }]}>{weightHint}</Text>
        </View>
        {items.map((item) => {
          const meta = FACTOR_META[item.name];
          const sc = item.score ?? statusScoreFallback(item.status);
          const pct = sc != null ? Math.max(8, Math.min(100, sc)) : 0;
          const weightPct = item.weight != null ? Math.round(item.weight * 100) : null;
          return (
            <View key={item.name} style={styles.factorRow}>
              <View style={styles.factorTop}>
                <View style={styles.factorLeft}>
                  <Text style={[styles.factorName, { color: colors.textPrimary }]}>
                    {meta?.label ?? item.name}
                  </Text>
                  {weightPct ? (
                    <Text style={[styles.factorWeight, { color: colors.textMuted }]}>{weightPct}%</Text>
                  ) : null}
                </View>
                <Text style={[styles.factorScore, { color: scoreColor(sc) }]}>
                  {sc != null ? `${sc}` : "--"}
                </Text>
              </View>
              <Text style={[styles.factorDetail, { color: colors.textMuted }]} numberOfLines={2}>
                {cleanDetail(item.detail)}
              </Text>
              {sc != null ? (
                <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
                  <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: scoreColor(sc) }]} />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="今日状态归因"
      subtitle={readiness?.score != null ? `综合就绪度 ${Math.round(readiness.score)} 分` : "外在负荷 × 内在生理"}
    >
      <View style={styles.body}>
        {diagnosis ? (
          <View style={styles.diagBlock}>
            <View style={styles.diagHead}>
              <View style={[styles.diagDot, { backgroundColor: diagColor }]} />
              <Text style={[styles.diagTitle, { color: colors.textPrimary }]}>{diagnosis.label}</Text>
            </View>
            <Text style={[styles.diagSummary, { color: colors.textSecondary }]}>
              {cleanDetail(diagnosis.summary)}
            </Text>
          </View>
        ) : null}

        {renderGroup("内在生理恢复", "核心主导 68%", physioRows)}
        {renderGroup("外在训练负荷", "负荷修正 32%", loadRows)}

        <PressableScale
          onPress={onOpenBody}
          style={[styles.footerBtn, { borderTopColor: colors.border }]}
        >
          <Text style={[styles.footerTxt, { color: colors.textPrimary }]}>
            查看 60 天心率变异正常带与睡眠结构
          </Text>
          <ChevronRight size={15} color={colors.textMuted} />
        </PressableScale>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  diagBlock: { gap: 6 },
  diagHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  diagDot: { width: 8, height: 8, borderRadius: 4 },
  diagTitle: { fontSize: 17, fontWeight: "700", letterSpacing: -0.2 },
  diagSummary: { fontSize: 13, lineHeight: 19 },
  group: { paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, gap: 12 },
  groupHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  groupTitle: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
  groupHint: { fontSize: 11, fontVariant: ["tabular-nums"] },
  factorRow: { gap: 4 },
  factorTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  factorLeft: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  factorName: { fontSize: 14, fontWeight: "600" },
  factorWeight: { fontSize: 11, fontVariant: ["tabular-nums"] },
  factorScore: { fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] },
  factorDetail: { fontSize: 12, lineHeight: 17, fontVariant: ["tabular-nums"] },
  barTrack: { height: 3, borderRadius: 1.5, overflow: "hidden", marginTop: 2 },
  barFill: { height: 3, borderRadius: 1.5 },
  footerBtn: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 14,
    paddingBottom: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerTxt: { fontSize: 13, fontWeight: "600" },
});
