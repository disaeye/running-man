import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import type { HomeSummary, PlanQuality28d } from "../core/types";

const ZONE_META = [
  { key: "Z1", label: "1区 · 恢复", color: "#64748B" },
  { key: "Z2", label: "2区 · 有氧", color: "#22C55E" },
  { key: "Z3", label: "3区 · 节奏", color: "#3B82F6" },
  { key: "Z4", label: "4区 · 阈值", color: "#F59E0B" },
  { key: "Z5", label: "5区 · 间歇", color: "#EF4444" },
];

function formatHoursShort(sec: number): string {
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins}分`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}小时${m}分` : `${h}小时`;
}

export function PlanQualityCard({ quality }: { readonly quality: PlanQuality28d | null | undefined }) {
  const { colors } = useTheme();
  if (!quality || (quality.score === null && !quality.grade && !quality.message)) return null;

  const scoreColor =
    (quality.score ?? 0) >= 80
      ? colors.success
      : (quality.score ?? 0) >= 60
        ? colors.accent
        : colors.warning;

  return (
    <View style={[styles.section, { borderTopColor: colors.border }]}>
      <View style={styles.rowBetween}>
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>近 28 天训练质量</Text>
        <Text style={[styles.scoreInline, { color: scoreColor }]}>
          {quality.grade ? `${quality.grade} · ` : ""}
          {quality.score !== null && quality.score !== undefined ? `${Math.round(quality.score)} 分` : "--"}
        </Text>
      </View>

      <View style={styles.kpiRow}>
        <View style={styles.kpiCell}>
          <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>
            {quality.weekly_tss !== null && quality.weekly_tss !== undefined
              ? `${Math.round(quality.weekly_tss)}`
              : "--"}
            {quality.target_tss ? <Text style={[styles.kpiDim, { color: colors.textMuted }]}> / {Math.round(quality.target_tss)}</Text> : null}
          </Text>
          <Text style={[styles.kpiLbl, { color: colors.textMuted }]}>周均 / 目标负荷</Text>
        </View>
        <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
        <View style={[styles.kpiCell, { alignItems: "flex-end" }]}>
          <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>
            {quality.key_sessions_completed ?? 0}
            <Text style={[styles.kpiDim, { color: colors.textMuted }]}> / {quality.key_sessions_total ?? 0}</Text>
          </Text>
          <Text style={[styles.kpiLbl, { color: colors.textMuted }]}>关键主课完成</Text>
        </View>
      </View>

      {quality.message ? (
        <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 12, lineHeight: 19 }]}>{quality.message}</Text>
      ) : null}

      {(quality.strengths?.length || quality.risks?.length) ? (
        <View style={styles.noteList}>
          {(quality.strengths ?? []).slice(0, 2).map((s, idx) => (
            <Text key={`s-${idx}`} style={[styles.noteItem, { color: colors.success }]}>+ {s}</Text>
          ))}
          {(quality.risks ?? []).slice(0, 2).map((r, idx) => (
            <Text key={`r-${idx}`} style={[styles.noteItem, { color: colors.warning }]}>! {r}</Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function Intensity28dCard({
  points,
}: {
  readonly points: HomeSummary["intensity_28d"];
}) {
  const { colors } = useTheme();
  if (!points || points.length === 0) return null;

  const totals = [0, 0, 0, 0, 0];
  for (const pt of points) {
    const arr = pt.zone_seconds ?? [];
    for (let i = 0; i < 5; i++) {
      totals[i] += arr[i] ?? 0;
    }
  }
  const grandTotal = totals.reduce((a, b) => a + b, 0);
  if (grandTotal <= 0) return null;

  const distType = points[points.length - 1]?.distribution_type;
  const distLabel =
    distType === "polarized"
      ? "极化分布"
      : distType === "pyramidal"
        ? "金字塔分布"
        : distType === "threshold"
          ? "阈值主导"
          : distType ?? null;

  return (
    <View>
      <View style={styles.rowBetween}>
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>28 天强度分布</Text>
        <Text style={[styles.meta, { color: colors.textMuted }]}>
          {distLabel ? `${distLabel} · ` : ""}{formatHoursShort(grandTotal)}
        </Text>
      </View>

      <View style={[styles.stackBar, { backgroundColor: colors.surfaceAlt }]}>
        {totals.map((sec, idx) => {
          const pct = (sec / grandTotal) * 100;
          if (pct < 0.8) return null;
          return (
            <View
              key={ZONE_META[idx]!.key}
              style={{ width: `${pct}%`, height: "100%", backgroundColor: ZONE_META[idx]!.color }}
            />
          );
        })}
      </View>

      <View style={styles.zoneList}>
        {totals.map((sec, idx) => {
          const pct = Math.round((sec / grandTotal) * 100);
          return (
            <View key={ZONE_META[idx]!.key} style={styles.zoneItem}>
              <View style={[styles.zoneDot, { backgroundColor: ZONE_META[idx]!.color }]} />
              <Text style={[TYPO.sm, { color: colors.textSecondary, flex: 1 }]}>
                {ZONE_META[idx]!.label}
              </Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginRight: 10 }]}>
                {formatHoursShort(sec)}
              </Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700", width: 38, textAlign: "right" }]}>
                {pct}%
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontSize: 12, fontWeight: "600", letterSpacing: 0.2 },
  meta: { fontSize: 11, fontVariant: ["tabular-nums"] },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  scoreInline: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  kpiRow: { flexDirection: "row", alignItems: "center", marginTop: 12, gap: 14 },
  kpiCell: { flex: 1 },
  kpiVal: { fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  kpiDim: { fontSize: 14, fontWeight: "400" },
  kpiLbl: { fontSize: 11, marginTop: 3 },
  vDivider: { width: StyleSheet.hairlineWidth, height: 32 },
  noteList: { marginTop: 10, gap: 4 },
  noteItem: { fontSize: 12, lineHeight: 18 },
  stackBar: { flexDirection: "row", height: 8, borderRadius: 4, overflow: "hidden", marginTop: 12 },
  zoneList: { marginTop: 12, gap: 8 },
  zoneItem: { flexDirection: "row", alignItems: "center" },
  zoneDot: { width: 6, height: 6, borderRadius: 3, marginRight: 8 },
});
