import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Panel } from "./UiPrimitives";
import type { HomeSummary, PlanQuality28d } from "../core/types";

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

  const qScore = quality.score ?? 0;
  let scoreColor = colors.warning;
  if (qScore >= 80) scoreColor = colors.success;
  else if (qScore >= 60) scoreColor = colors.accent;

  return (
    <Panel
      title="近 28 天训练质量"
      right={
        <Text style={[TYPO.sm, { color: scoreColor, fontWeight: "700" }]}>
          {quality.grade ? `${quality.grade} · ` : ""}
          {quality.score !== null && quality.score !== undefined ? `${Math.round(quality.score)} 分` : "未记录"}
        </Text>
      }
    >
      <View style={[styles.kpiRow, { backgroundColor: colors.surfaceAlt }]}>
        <View style={styles.kpiCell}>
          <Text style={[TYPO.metric, { color: colors.textPrimary }]}>
            {quality.weekly_tss !== null && quality.weekly_tss !== undefined ? `${Math.round(quality.weekly_tss)}` : "未记录"}
            {quality.target_tss ? <Text style={[TYPO.caption, { color: colors.textMuted }]}> / {Math.round(quality.target_tss)}</Text> : null}
          </Text>
          <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4 }]}>周均 / 目标负荷</Text>
        </View>
        <View style={styles.kpiCell}>
          <Text style={[TYPO.metric, { color: colors.textPrimary }]}>
            {quality.key_sessions_completed ?? 0}
            <Text style={[TYPO.caption, { color: colors.textMuted }]}> / {quality.key_sessions_total ?? 0}</Text>
          </Text>
          <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4 }]}>关键主课完成</Text>
        </View>
      </View>

      {quality.message ? (
        <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 12 }]}>{quality.message}</Text>
      ) : null}

      {(quality.strengths?.length || quality.risks?.length) ? (
        <View style={styles.noteList}>
          {(quality.strengths ?? []).slice(0, 2).map((s, idx) => (
            <Text key={`s-${idx}`} style={[TYPO.caption, { color: colors.success }]}>+ {s}</Text>
          ))}
          {(quality.risks ?? []).slice(0, 2).map((r, idx) => (
            <Text key={`r-${idx}`} style={[TYPO.caption, { color: colors.warning }]}>! {r}</Text>
          ))}
        </View>
      ) : null}
    </Panel>
  );
}

export function Intensity28dCard({ points }: { readonly points: HomeSummary["intensity_28d"] }) {
  const { colors } = useTheme();
  if (!points || points.length === 0) return null;

  const zoneMeta = [
    { key: "Z1", label: "1区 · 恢复", color: colors.zone1 },
    { key: "Z2", label: "2区 · 有氧", color: colors.zone2 },
    { key: "Z3", label: "3区 · 节奏", color: colors.zone3 },
    { key: "Z4", label: "4区 · 阈值", color: colors.zone4 },
    { key: "Z5", label: "5区 · 间歇", color: colors.zone5 },
  ];

  const totals = [0, 0, 0, 0, 0];
  for (const pt of points) {
    const arr = pt.zone_seconds ?? [];
    for (let i = 0; i < 5; i++) totals[i] += arr[i] ?? 0;
  }
  const grandTotal = totals.reduce((a, b) => a + b, 0);
  if (grandTotal <= 0) {
    return (
      <Text style={[TYPO.sm, { color: colors.textMuted }]}>近 28 天暂无心率区间统计</Text>
    );
  }

  const lowPct = Math.round(((totals[0]! + totals[1]!) / grandTotal) * 100);
  const midPct = Math.round((totals[2]! / grandTotal) * 100);
  const highPct = Math.max(0, 100 - lowPct - midPct);

  return (
    <View>
      <View style={styles.summaryBandRow}>
        <View style={styles.summaryBand}>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>低强度（1–2区）</Text>
          <Text style={[TYPO.metric, { color: colors.textPrimary, marginTop: 2 }]}>{lowPct}%</Text>
        </View>
        <View style={styles.summaryBand}>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>节奏（3区）</Text>
          <Text style={[TYPO.metric, { color: colors.textPrimary, marginTop: 2 }]}>{midPct}%</Text>
        </View>
        <View style={styles.summaryBand}>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>高强度（4–5区）</Text>
          <Text style={[TYPO.metric, { color: colors.textPrimary, marginTop: 2 }]}>{highPct}%</Text>
        </View>
      </View>

      <View style={[styles.stackBar, { backgroundColor: colors.track }]}>
        {totals.map((sec, idx) => {
          const pct = (sec / grandTotal) * 100;
          if (pct < 0.8) return null;
          return <View key={zoneMeta[idx]!.key} style={{ width: `${pct}%`, height: "100%", backgroundColor: zoneMeta[idx]!.color }} />;
        })}
      </View>

      <View style={styles.zoneList}>
        {totals.map((sec, idx) => {
          const pct = Math.round((sec / grandTotal) * 100);
          return (
            <View key={zoneMeta[idx]!.key} style={styles.zoneItem}>
              <View style={[styles.zoneDot, { backgroundColor: zoneMeta[idx]!.color }]} />
              <Text style={[TYPO.sm, { color: colors.textSecondary, flex: 1 }]}>{zoneMeta[idx]!.label}</Text>
              <Text style={[TYPO.caption, { color: colors.textMuted, width: 76, textAlign: "right" }]}>{formatHoursShort(sec)}</Text>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700", width: 44, textAlign: "right" }]}>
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
  kpiRow: { flexDirection: "row", borderRadius: 12, padding: 12 },
  kpiCell: { flex: 1, minWidth: 0 },
  noteList: { marginTop: 12, gap: 4 },
  tabular: { fontVariant: ["tabular-nums"] },
  summaryBandRow: { flexDirection: "row", justifyContent: "space-between", gap: 8, marginBottom: 12 },
  summaryBand: { flex: 1 },
  stackBar: { flexDirection: "row", height: 10, borderRadius: 5, overflow: "hidden" },
  zoneList: { marginTop: 12, gap: 8 },
  zoneItem: { flexDirection: "row", alignItems: "center", minHeight: 24 },
  zoneDot: { width: 8, height: 8, borderRadius: 2, marginRight: 8 },
});
