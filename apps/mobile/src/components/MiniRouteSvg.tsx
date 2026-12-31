import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Polyline } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";
import { decodePolyline } from "../core/polyline";

interface MiniRouteSvgProps {
  readonly summaryPolyline?: string | null;
  readonly width?: number;
  readonly height?: number;
  readonly strokeColor?: string;
}

export function MiniRouteSvg({
  summaryPolyline,
  width = 74,
  height = 56,
  strokeColor,
}: MiniRouteSvgProps) {
  const { colors } = useTheme();
  const accent = strokeColor ?? colors.accent;

  const projected = useMemo(() => {
    if (!summaryPolyline) return null;
    const pts = decodePolyline(summaryPolyline);
    if (pts.length < 2) return null;

    let minLat = pts[0]![0];
    let maxLat = pts[0]![0];
    let minLon = pts[0]![1];
    let maxLon = pts[0]![1];
    for (const [lat, lon] of pts) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }

    const pad = 7;
    const innerW = Math.max(12, width - pad * 2);
    const innerH = Math.max(12, height - pad * 2);
    const spanLon = Math.max(1e-6, maxLon - minLon);
    const spanLat = Math.max(1e-6, maxLat - minLat);
    const scale = Math.min(innerW / spanLon, innerH / spanLat);
    const offsetX = pad + (innerW - spanLon * scale) / 2;
    const offsetY = pad + (innerH - spanLat * scale) / 2;

    // Downsample for ultra-fast list scrolling
    const maxN = 48;
    const step = pts.length > maxN ? (pts.length - 1) / (maxN - 1) : 1;
    const sampled: [number, number][] = [];
    const count = Math.min(pts.length, maxN);
    for (let i = 0; i < count; i++) {
      const [lat, lon] = pts[Math.round(i * step)]!;
      const x = offsetX + (lon - minLon) * scale;
      const y = offsetY + (maxLat - lat) * scale;
      sampled.push([x, y]);
    }

    return {
      pointsStr: sampled.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
      start: sampled[0]!,
      end: sampled[sampled.length - 1]!,
    };
  }, [summaryPolyline, width, height]);

  if (!projected) return null;

  return (
    <View
      style={[
        styles.box,
        {
          width,
          height,
          backgroundColor: colors.surfaceAlt,
          borderColor: colors.border,
        },
      ]}
    >
      <Svg width={width} height={height}>
        <Polyline
          points={projected.pointsStr}
          fill="none"
          stroke={accent}
          strokeOpacity={0.24}
          strokeWidth={5.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Polyline
          points={projected.pointsStr}
          fill="none"
          stroke={accent}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx={projected.start[0]} cy={projected.start[1]} r={2.6} fill={colors.success} />
        <Circle cx={projected.end[0]} cy={projected.end[1]} r={2.6} fill={colors.danger} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
});
