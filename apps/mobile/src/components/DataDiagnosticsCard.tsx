import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { StatusPill } from "./UiPrimitives";

export interface DataHealthResponse {
  readonly activities?: {
    readonly total: number;
    readonly with_gps: number;
    readonly with_hr: number;
    readonly with_streams: number;
    readonly with_power: number;
    readonly data_as_of?: string | null;
  };
  readonly wellness?: {
    readonly total_days: number;
    readonly latest_day?: string | null;
  };
  readonly gaps?: readonly { readonly from: string; readonly to: string }[];
}

export interface DataQualityResponse {
  readonly summary?: {
    readonly status: string;
    readonly issue_count: number;
    readonly last_checked_at?: string;
  };
  readonly issues?: readonly {
    readonly key: string;
    readonly label: string;
    readonly severity: string;
    readonly count?: number | null;
  }[];
}

function pct(part: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.min(100, Math.round((part / total) * 100));
}

export function DataDiagnosticsCard({
  health,
  quality,
}: {
  readonly health: DataHealthResponse | null;
  readonly quality: DataQualityResponse | null;
}) {
  const { colors } = useTheme();
  if (!health && !quality) return null;

  const act = health?.activities;
  const total = act?.total ?? 0;
  const gapsCount = health?.gaps?.length ?? 0;

  const coverageBars = act
    ? [
        { label: "心率记录完整度", pct: pct(act.with_hr, total), color: colors.accent },
        { label: "定位轨迹完整度", pct: pct(act.with_gps, total), color: colors.info },
        { label: "分段明细完整度", pct: pct(act.with_streams, total), color: colors.success },
      ]
    : [];

  return (
    <View style={styles.wrap}>
      <View style={styles.summaryRow}>
        <Text style={[TYPO.sm, { color: colors.textSecondary }]}>同步断档</Text>
        <Text
          style={[
            TYPO.sm,
            styles.tabular,
            { color: gapsCount > 0 ? colors.warning : colors.success, fontWeight: "700" },
          ]}
        >
          {gapsCount > 0 ? `${gapsCount} 处断档` : "无断档"}
        </Text>
      </View>

      {coverageBars.length > 0 ? (
        <View style={styles.bars}>
          {coverageBars.map((bar) => (
            <View key={bar.label} style={styles.barBlock}>
              <View style={styles.barHeader}>
                <Text style={[TYPO.caption, { color: colors.textSecondary }]}>{bar.label}</Text>
                <Text style={[TYPO.caption, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                  {bar.pct}%
                </Text>
              </View>
              <View style={[styles.track, { backgroundColor: colors.track }]}>
                <View style={[styles.fill, { width: `${bar.pct}%`, backgroundColor: bar.color }]} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {quality?.issues && quality.issues.length > 0 ? (
        <View style={[styles.issuesWrap, { borderTopColor: colors.border }]}>
          <Text style={[TYPO.caption, { color: colors.textMuted, fontWeight: "600", marginBottom: 4 }]}>
            待关注诊断项
          </Text>
          {quality.issues.slice(0, 5).map((iss) => {
            const tone =
              iss.severity === "error" || iss.severity === "high"
                ? "danger"
                : iss.severity === "warning" || iss.severity === "medium"
                  ? "warning"
                  : "info";
            return (
              <View key={iss.key} style={styles.issueRow}>
                <Text style={[TYPO.sm, { color: colors.textPrimary, flex: 1 }]} numberOfLines={1}>
                  {iss.label}
                </Text>
                <StatusPill label={iss.count != null ? `${iss.count} 条` : "需关注"} tone={tone} />
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  bars: { gap: 8 },
  barBlock: { gap: 4 },
  barHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  tabular: { fontVariant: ["tabular-nums"] },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  issuesWrap: {
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  issueRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
});
