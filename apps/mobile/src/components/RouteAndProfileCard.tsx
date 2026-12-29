import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Polyline } from "react-native-svg";
import { Map, Mountain } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { SparkChart } from "./SparkChart";
import { fetchWithCache } from "../services/api-client";

interface StreamPoint {
  readonly sample_time: string;
  readonly metric_type: string;
  readonly value: number;
  readonly alt?: number | null;
}

import { decodePolyline } from "../core/polyline";

function downsample(values: number[], maxPoints = 36): number[] {
  if (values.length <= maxPoints) return values;
  const step = (values.length - 1) / (maxPoints - 1);
  const out: number[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(values[Math.round(i * step)]);
  }
  return out;
}

interface Props {
  readonly activityId: string;
  readonly summaryPolyline?: string | null;
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

export function RouteAndProfileCard({ activityId, summaryPolyline, onScrubChange }: Props) {
  const { colors } = useTheme();
  const [altSeries, setAltSeries] = useState<number[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetchWithCache<StreamPoint[]>(
          `act_streams_${activityId}`,
          `/activities/${activityId}/streams`,
        );
        const rows = res.data ?? [];
        const altVals: number[] = [];
        for (const p of rows) {
          if (p.metric_type === "altitude" || p.metric_type === "elevation") {
            if (Number.isFinite(p.value)) altVals.push(Math.round(p.value));
          } else if (typeof p.alt === "number" && Number.isFinite(p.alt)) {
            altVals.push(Math.round(p.alt));
          }
        }
        if (altVals.length >= 4) setAltSeries(downsample(altVals, 36));
      } catch {
        // Streams are optional if device had no GPS/altimeter.
      }
    })();
  }, [activityId]);

  const routeSvg = useMemo(() => {
    if (!summaryPolyline) return null;
    const pts = decodePolyline(summaryPolyline);
    if (pts.length < 2) return null;
    const lats = pts.map((p) => p[0]);
    const lngs = pts.map((p) => p[1]);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const spanLat = Math.max(maxLat - minLat, 1e-5);
    const spanLng = Math.max(maxLng - minLng, 1e-5);
    const w = 300;
    const h = 136;
    const pad = 14;
    const scale = Math.min((w - pad * 2) / spanLng, (h - pad * 2) / spanLat);
    const offsetX = (w - spanLng * scale) / 2;
    const offsetY = (h - spanLat * scale) / 2;
    const mapped = pts.map(([la, ln]) => [
      offsetX + (ln - minLng) * scale,
      h - (offsetY + (la - minLat) * scale),
    ]);
    return {
      width: w,
      height: h,
      pointsAttr: mapped.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
      start: mapped[0],
      end: mapped[mapped.length - 1],
    };
  }, [summaryPolyline]);

  if (!routeSvg && altSeries.length === 0) return null;

  const minAlt = altSeries.length > 0 ? Math.min(...altSeries) : null;
  const maxAlt = altSeries.length > 0 ? Math.max(...altSeries) : null;

  return (
    <>
      {routeSvg ? (
        <Card>
          <View style={styles.headerRow}>
            <Map size={16} color={colors.accent} />
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>GPS 轨迹路线</Text>
          </View>
          <View style={[styles.mapBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            <Svg width="100%" height={140} viewBox={`0 0 ${routeSvg.width} ${routeSvg.height}`}>
              <Polyline
                points={routeSvg.pointsAttr}
                fill="none"
                stroke={colors.accent}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Circle cx={routeSvg.start[0]} cy={routeSvg.start[1]} r="4.5" fill={colors.success} />
              <Circle cx={routeSvg.end[0]} cy={routeSvg.end[1]} r="4.5" fill={colors.danger} />
            </Svg>
          </View>
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 6 }]}>
            绿点为起点，红点为终点（基于活动 GPS 轨迹解码）
          </Text>
        </Card>
      ) : null}

      {altSeries.length >= 4 ? (
        <Card>
          <View style={styles.rowBetween}>
            <View style={styles.headerRow}>
              <Mountain size={16} color={colors.success} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>海拔剖面</Text>
            </View>
            {minAlt !== null && maxAlt !== null ? (
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
                {minAlt}m – {maxAlt}m
              </Text>
            ) : null}
          </View>
          <SparkChart
            onScrubChange={onScrubChange}
            labels={altSeries.map((_, i) => `${Math.round((i / Math.max(1, altSeries.length - 1)) * 100)}%`)}
            series={[{ name: "海拔", color: colors.success, values: altSeries }]}
            unit=" m"
          />
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ["tabular-nums"] },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  mapBox: { marginTop: 10, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
});
