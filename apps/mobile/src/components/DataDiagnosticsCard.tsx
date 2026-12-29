import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SectionHeader, StatStrip, StatusPill } from "./UiPrimitives";
import { fetchWithCache } from "../services/api-client";

interface DataHealthResponse {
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

interface DataQualityResponse {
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

export function DataDiagnosticsCard() {
  const { colors } = useTheme();
  const [health, setHealth] = useState<DataHealthResponse | null>(null);
  const [quality, setQuality] = useState<DataQualityResponse | null>(null);

  useEffect(() => {
    void Promise.all([
      fetchWithCache<DataHealthResponse>("data_health", "/data/health")
        .then((r) => setHealth(r.data ?? null))
        .catch(() => null),
      fetchWithCache<DataQualityResponse>("data_quality", "/data/quality")
        .then((r) => setQuality(r.data ?? null))
        .catch(() => null),
    ]);
  }, []);

  if (!health && !quality) return null;

  const act = health?.activities;
  const total = act?.total ?? 0;
  const issueCount = quality?.summary?.issue_count ?? quality?.issues?.length ?? 0;
  const statusTone = issueCount === 0 ? "success" : issueCount <= 2 ? "warning" : "danger";
  const statusText = issueCount === 0 ? "健康" : `${issueCount} 项待关注`;

  const coverageBars = act
    ? [
        { label: "心率覆盖", pct: pct(act.with_hr, total), color: colors.accent },
        { label: "GPS 轨迹", pct: pct(act.with_gps, total), color: colors.info },
        { label: "逐秒流数据", pct: pct(act.with_streams, total), color: colors.success },
      ]
    : [];

  return (
    <Card>
      <SectionHeader
        title="数据健康诊断"
        subtitle={health?.wellness?.latest_day ? `体征更新至 ${health.wellness.latest_day}` : "活动与体征完整度"}
        right={<StatusPill label={statusText} tone={statusTone} />}
      />

      <StatStrip
        items={[
          { label: "总活动", value: total > 0 ? String(total) : "--" },
          {
            label: "体征天数",
            value: health?.wellness?.total_days ? `${health.wellness.total_days}天` : "--",
          },
          {
            label: "同步断档",
            value: `${health?.gaps?.length ?? 0}处`,
            valueColor: (health?.gaps?.length ?? 0) > 0 ? colors.warning : colors.success,
          },
        ]}
        style={{ marginBottom: 14 }}
      />

      {coverageBars.length > 0 ? (
        <View style={{ gap: 9 }}>
          {coverageBars.map((bar) => (
            <View key={bar.label} style={{ gap: 4 }}>
              <View style={styles.barHeader}>
                <Text style={[TYPO.sm, { color: colors.textSecondary }]}>{bar.label}</Text>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "700" }]}>
                  {bar.pct}%
                </Text>
              </View>
              <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
                <View style={[styles.fill, { width: `${bar.pct}%`, backgroundColor: bar.color }]} />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {quality?.issues && quality.issues.length > 0 ? (
        <View style={[styles.issuesWrap, { borderTopColor: colors.border }]}>
          <Text style={[TYPO.sm, { color: colors.textMuted, fontWeight: "700", marginBottom: 6 }]}>
            质量诊断项
          </Text>
          {quality.issues.slice(0, 4).map((iss) => {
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
                <StatusPill label={iss.count != null ? `${iss.count} 条` : iss.severity} tone={tone} />
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  barHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  tabular: { fontVariant: ["tabular-nums"] },
  track: { height: 7, borderRadius: 4, overflow: "hidden" },
  fill: { height: 7, borderRadius: 4 },
  issuesWrap: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  issueRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
});
