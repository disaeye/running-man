import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Activity, CloudSun, Gauge, HeartPulse, Zap } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import type { ActivityAnalysis, ActivitySummary } from "../core/types";
import { formatDuration } from "../core/format";

const ZONE_NAMES = ["1区 恢复", "2区 有氧", "3区 节奏", "4区 阈值", "5区 无氧"] as const;

interface Props {
  readonly detail: ActivitySummary | null;
  readonly analysis: ActivityAnalysis | null;
}

export function ActivityMetricsCards({ detail, analysis }: Props) {
  const { colors } = useTheme();
  const zoneColors = [colors.zone1, colors.zone2, colors.zone3, colors.zone4, colors.zone5] as const;
  const sum = analysis?.summary;
  const bio = analysis?.biomechanics;
  const zones = (analysis?.zone_residence ?? []).filter((z) => z.seconds > 0 || z.pct > 0);
  const weather = detail?.weather;

  const tss = detail?.tss ?? sum?.tss ?? null;
  const intensityFactor = detail?.intensity_factor ?? sum?.if ?? null;
  const np = detail?.np ?? sum?.np ?? null;
  const decoupling = sum?.decoupling_pct ?? null;
  const paceVar = analysis?.pace_variation_s ?? null;

  const loadCells: Array<{ label: string; value: string; tone?: string }> = [];
  if (tss !== null) loadCells.push({ label: "训练负荷", value: `${Math.round(tss)}` });
  if (intensityFactor !== null) {
    loadCells.push({ label: "强度系数", value: intensityFactor.toFixed(2) });
  }
  if (decoupling !== null) {
    const tone =
      Math.abs(decoupling) < 5 ? colors.success : Math.abs(decoupling) < 8 ? colors.warning : colors.danger;
    loadCells.push({ label: "心率漂移", value: `${decoupling > 0 ? "+" : ""}${decoupling.toFixed(1)}%`, tone });
  }
  if (paceVar !== null) loadCells.push({ label: "配速波动", value: `±${Math.round(paceVar)} 秒/公里` });
  if (np !== null) loadCells.push({ label: "标准功率", value: `${Math.round(np)} 瓦` });
  else if (detail?.avg_power) loadCells.push({ label: "平均功率", value: `${Math.round(detail.avg_power)} 瓦` });
  if (detail?.aerobic_te !== null && detail?.aerobic_te !== undefined) {
    const ana = detail.anaerobic_te !== null && detail.anaerobic_te !== undefined ? ` / ${detail.anaerobic_te.toFixed(1)}` : "";
    loadCells.push({ label: "有氧 / 无氧效益", value: `${detail.aerobic_te.toFixed(1)}${ana}` });
  }
  if (detail?.trimp !== null && detail?.trimp !== undefined) {
    loadCells.push({ label: "训练冲量", value: `${Math.round(detail.trimp)}` });
  }
  if (detail?.calories !== null && detail?.calories !== undefined) {
    loadCells.push({ label: "能量消耗", value: `${Math.round(detail.calories)} 千卡` });
  }

  const cadence = bio?.avg_cadence_spm ?? detail?.avg_cadence ?? null;
  const stride = bio?.avg_stride_length_m ?? detail?.avg_stride_length_m ?? null;
  const osc = bio?.avg_vertical_oscillation_cm ?? null;
  const gct = bio?.avg_ground_contact_time_ms ?? null;
  const lr = bio?.avg_lr_balance_pct ?? detail?.avg_lr_balance_pct ?? null;

  const bioCells: Array<{ label: string; value: string }> = [];
  if (cadence !== null) bioCells.push({ label: "平均步频", value: `${Math.round(cadence)} 步/分` });
  if (stride !== null) bioCells.push({ label: "平均步幅", value: `${stride.toFixed(2)} 米` });
  if (gct !== null) bioCells.push({ label: "触地时间", value: `${Math.round(gct)} 毫秒` });
  if (osc !== null) bioCells.push({ label: "垂直振幅", value: `${osc.toFixed(1)} 厘米` });
  if (lr !== null) bioCells.push({ label: "左右触地平衡", value: `${lr.toFixed(1)}% 左脚` });

  const hasWeather =
    weather &&
    (weather.avg_temp != null ||
      weather.feels_like != null ||
      weather.wind_speed != null ||
      weather.clouds_pct != null);

  return (
    <>
      {loadCells.length > 0 ? (
        <Card>
          <View style={styles.headerRow}>
            <Zap size={16} color={colors.accent} />
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>负荷与执行质量</Text>
          </View>
          <View style={styles.metricGrid}>
            {loadCells.map((c) => (
              <View key={c.label} style={[styles.metricTile, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[TYPO.heading, styles.tabular, { color: c.tone ?? colors.textPrimary }]} numberOfLines={1}>
                  {c.value}
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
                  {c.label}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {zones.length > 0 ? (
        <Card>
          <View style={styles.rowBetween}>
            <View style={styles.headerRow}>
              <HeartPulse size={16} color={colors.danger} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>心率区间分布</Text>
            </View>
            {analysis?.dominant_zone ? (
              <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>
                主导 {analysis.dominant_zone}区
              </Text>
            ) : null}
          </View>
          <View style={{ gap: 10, marginTop: 10 }}>
            {zones.map((z) => {
              const idx = Math.max(0, Math.min(4, z.zone - 1));
              const barColor = zoneColors[idx];
              const rangeText =
                z.min_bpm != null && z.max_bpm != null
                  ? `${z.min_bpm}-${z.max_bpm}`
                  : z.min_bpm != null
                    ? `≥${z.min_bpm}`
                    : "";
              return (
                <View key={z.zone} style={{ gap: 4 }}>
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                      {ZONE_NAMES[idx]} {rangeText ? `(${rangeText} 次/分)` : ""}
                    </Text>
                    <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                      {formatDuration(z.seconds)} · {Math.round(z.pct)}%
                    </Text>
                  </View>
                  <View style={[styles.zoneTrack, { backgroundColor: colors.surfaceAlt }]}>
                    <View
                      style={[
                        styles.zoneFill,
                        { backgroundColor: barColor, width: `${Math.max(2, Math.min(100, z.pct))}%` },
                      ]}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}

      {bioCells.length > 0 ? (
        <Card>
          <View style={styles.headerRow}>
            <Gauge size={16} color={colors.success} />
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>跑步动力学</Text>
          </View>
          <View style={styles.metricGrid}>
            {bioCells.map((c) => (
              <View key={c.label} style={[styles.metricTile, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]} numberOfLines={1}>
                  {c.value}
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 2 }]} numberOfLines={1}>
                  {c.label}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {hasWeather || detail?.device_name ? (
        <Card>
          <View style={styles.headerRow}>
            {hasWeather ? (
              <CloudSun size={16} color={colors.warning} />
            ) : (
              <Activity size={16} color={colors.textSecondary} />
            )}
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>环境天气与设备</Text>
          </View>
          <View style={styles.envRow}>
            {weather?.avg_temp != null ? (
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                气温 {weather.avg_temp.toFixed(1)}°C
                {weather.feels_like != null ? `（体感 ${weather.feels_like.toFixed(1)}°C）` : ""}
              </Text>
            ) : null}
            {weather?.wind_speed != null ? (
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                风速 {weather.wind_speed.toFixed(1)} 米/秒
                {weather.headwind_pct != null ? ` · 逆风 ${Math.round(weather.headwind_pct)}%` : ""}
              </Text>
            ) : null}
            {weather?.clouds_pct != null ? (
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                云量 {Math.round(weather.clouds_pct)}%
                {weather.max_rain && weather.max_rain > 0 ? ` · 降水 ${weather.max_rain.toFixed(1)} 毫米` : ""}
              </Text>
            ) : null}
            {detail?.device_name ? (
              <Text style={[TYPO.sm, { color: colors.textMuted }]}>记录设备：{detail.device_name}</Text>
            ) : null}
          </View>
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ["tabular-nums"] },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  metricTile: { width: "48%", flexGrow: 1, minWidth: 132, borderRadius: 10, padding: 10 },
  zoneTrack: { height: 7, borderRadius: 4, overflow: "hidden" },
  zoneFill: { height: "100%", borderRadius: 4 },
  envRow: { gap: 6, marginTop: 8 },
});
