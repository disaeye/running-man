import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SectionHeader, StatusPill } from "./UiPrimitives";
import { fetchWithCache } from "../services/api-client";

interface PersonalRangeFigure {
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  readonly value?: number | null;
  readonly minimum?: number | null;
  readonly median?: number | null;
  readonly maximum?: number | null;
  readonly percent?: number | null;
  readonly insufficient: boolean;
}

interface PersonalRangeResponse {
  readonly window_days: number;
  readonly figures: readonly PersonalRangeFigure[];
}

interface ReadinessFactor {
  readonly name: string;
  readonly impact: string;
  readonly detail: string;
}

interface ReadinessResponse {
  readonly local_readiness?: {
    readonly score: number;
    readonly level: string;
    readonly recommendation?: string;
    readonly factors?: readonly ReadinessFactor[];
  };
}

const UNIT_ZH: Record<string, string> = {
  ms: "毫秒",
  bpm: "次/分",
  h: "小时",
  hr: "小时",
  kg: "公斤",
  km: "公里",
};
const LABEL_ZH: Record<string, string> = {
  ctl: "体能",
  atl: "疲劳",
  tsb: "状态",
  hrv: "心率变异",
  rhr: "静息心率",
  resting_hr: "静息心率",
  sleep: "睡眠时长",
};
function localizeLabel(key: string, raw: string): string {
  return LABEL_ZH[key.toLowerCase()] ?? (raw.replace(/\s*(CTL|ATL|TSB|HRV|RHR)\s*/gi, "").trim() || raw);
}
function fmtNum(v: number | null | undefined, unit: string): string {
  if (v == null || !Number.isFinite(v)) return "--";
  const rounded = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  const u = UNIT_ZH[unit.trim().toLowerCase()] ?? unit;
  return `${rounded}${u ? ` ${u}` : ""}`;
}

export function PersonalCorridorCard({
  todayIso,
  readinessScore,
}: {
  readonly todayIso: string;
  readonly readinessScore?: number | null;
}) {
  const { colors } = useTheme();
  const { revision } = useAppData();
  const [range, setRange] = useState<PersonalRangeResponse | null>(null);
  const [readiness, setReadiness] = useState<ReadinessResponse | null>(null);

  useEffect(() => {
    void Promise.all([
      fetchWithCache<PersonalRangeResponse>("personal_range_90", "/insights/personal-range?window_days=90")
        .then((r) => setRange(r.data ?? null))
        .catch(() => null),
      fetchWithCache<ReadinessResponse>(`readiness_${todayIso}`, `/insights/readiness?date=${todayIso}`)
        .then((r) => setReadiness(r.data ?? null))
        .catch(() => null),
    ]);
  }, [todayIso, revision]);

  const validFigures = (range?.figures ?? []).filter((f) => !f.insufficient && f.value != null).slice(0, 4);
  const factors = readiness?.local_readiness?.factors ?? [];
  if (validFigures.length === 0 && factors.length === 0) return null;

  return (
    <Card>
      <SectionHeader
        title="个人 90 天安全走廊"
        subtitle="近 90 天个人基线"
        right={
          (readinessScore ?? readiness?.local_readiness?.score) != null ? (
            <StatusPill
              label={`准备度 ${readinessScore ?? readiness?.local_readiness?.score}`}
              tone={(readinessScore ?? readiness?.local_readiness?.score ?? 0) >= 70 ? "success" : (readinessScore ?? readiness?.local_readiness?.score ?? 0) >= 50 ? "warning" : "danger"}
            />
          ) : null
        }
      />

      {validFigures.length > 0 ? (
        <View style={styles.grid}>
          {validFigures.map((fig) => {
            const pct = Math.max(4, Math.min(96, Math.round(fig.percent ?? 50)));
            const isEdge = pct <= 15 || pct >= 85;
            const dotColor = isEdge ? colors.warning : colors.info;
            return (
              <View key={fig.key} style={[styles.cell, { backgroundColor: colors.surfaceAlt }]}>
                <View style={styles.cellTop}>
                  <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600", flexShrink: 1 }]} numberOfLines={1}>
                    {localizeLabel(fig.key, fig.label)}
                  </Text>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "800", flexShrink: 0 }]} numberOfLines={1}>
                    {fmtNum(fig.value, fig.unit)}
                  </Text>
                </View>
                <View style={[styles.track, { backgroundColor: colors.border }]}>
                  <View style={[styles.safeBand, { backgroundColor: colors.infoSoft }]} />
                  <View style={[styles.dot, { left: `${pct}%`, backgroundColor: dotColor, borderColor: colors.surface }]} />
                </View>
                <View style={styles.bounds}>
                  <Text style={[styles.boundText, { color: colors.textMuted, flex: 1, textAlign: "left" }]} numberOfLines={1}>{fmtNum(fig.minimum, "")}</Text>
                  <Text style={[styles.boundText, { color: colors.textMuted, flex: 1.4, textAlign: "center" }]} numberOfLines={1}>中位 {fmtNum(fig.median, "")}</Text>
                  <Text style={[styles.boundText, { color: colors.textMuted, flex: 1, textAlign: "right" }]} numberOfLines={1}>{fmtNum(fig.maximum, "")}</Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {factors.length > 0 ? (
        <View style={[styles.factorsWrap, { borderTopColor: colors.border }]}>
          {factors.slice(0, 4).map((f, idx) => {
            const neg = f.impact === "negative" || f.impact === "penalty" || f.impact.startsWith("-");
            const pos = f.impact === "positive" || f.impact === "bonus" || f.impact.startsWith("+");
            return (
              <View key={`${f.name}-${idx}`} style={styles.factorRow}>
                <StatusPill label={f.name} tone={neg ? "warning" : pos ? "success" : "neutral"} />
                <Text style={[TYPO.sm, { color: colors.textSecondary, flex: 1 }]} numberOfLines={1}>
                  {f.detail}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cell: { width: "48%", flexGrow: 1, borderRadius: 14, padding: 11, gap: 8 },
  cellTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 4 },
  tabular: { fontVariant: ["tabular-nums"] },
  track: { height: 8, borderRadius: 4, position: "relative", justifyContent: "center" },
  safeBand: { position: "absolute", left: "18%", right: "18%", top: 0, bottom: 0, borderRadius: 4 },
  dot: { position: "absolute", width: 12, height: 12, borderRadius: 6, marginLeft: -6, borderWidth: 2 },
  bounds: { flexDirection: "row", justifyContent: "space-between" },
  boundText: { fontSize: 10, fontVariant: ["tabular-nums"] },
  factorsWrap: { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 7 },
  factorRow: { flexDirection: "row", alignItems: "center", gap: 8 },
});
