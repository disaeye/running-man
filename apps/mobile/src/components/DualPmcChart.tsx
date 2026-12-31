import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Polyline, Rect } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";

export interface PmcPoint {
  readonly date: string;
  readonly ctl: number;
  readonly atl: number;
  readonly tsb: number;
  readonly projected?: boolean;
}

interface DualPmcChartProps {
  readonly points: readonly PmcPoint[];
  readonly acwr?: number | null;
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

const Y_W = 34;

export function DualPmcChart({ points, acwr, onScrubChange }: DualPmcChartProps) {
  const { colors } = useTheme();
  const [chartWidth, setChartWidth] = useState(320);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const lastActual = useMemo(() => {
    for (let i = points.length - 1; i >= 0; i--) {
      if (!points[i]?.projected) return points[i];
    }
    return points[points.length - 1];
  }, [points]);

  const model = useMemo(() => {
    if (!points.length) return null;
    const maxLoad = Math.max(20, ...points.flatMap((p) => [p.ctl, p.atl]));
    const topCeiling = Math.ceil((maxLoad * 1.15) / 20) * 20;
    const maxTsb = Math.max(10, ...points.map((p) => Math.abs(p.tsb)));
    const tsbCeil = Math.ceil(maxTsb / 5) * 5;
    const splitIdx = points.findIndex((p) => p.projected);
    return { topCeiling, tsbCeil, splitIdx };
  }, [points]);

  if (!points.length || !model) {
    return (
      <View style={styles.empty}>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>暂无体能与疲劳曲线数据</Text>
      </View>
    );
  }

  const plotW = Math.max(40, chartWidth - Y_W - 4);
  const lineH = 122;
  const barH = 60;
  const xFor = (idx: number) =>
    points.length <= 1 ? Y_W + plotW / 2 : Y_W + (idx / (points.length - 1)) * plotW;
  const yCtl = (v: number) => 6 + (1 - Math.min(1, v / model.topCeiling)) * (lineH - 14);

  const tsbBarColor = (p: PmcPoint) => {
    if (p.projected) return colors.textMuted;
    if (p.tsb >= 0) return colors.success;
    if (p.tsb >= -15) return colors.warning;
    return colors.danger;
  };

  const lastTsb = lastActual?.tsb ?? 0;
  let tsbColor = colors.danger;
  if (lastTsb >= 0) tsbColor = colors.success;
  else if (lastTsb >= -15) tsbColor = colors.warning;

  let acwrBg = colors.successSoft;
  let acwrFg = colors.success;
  if (acwr != null) {
    if (acwr > 1.3) {
      acwrBg = colors.dangerSoft;
      acwrFg = colors.danger;
    } else if (acwr > 1.15) {
      acwrBg = colors.warningSoft;
      acwrFg = colors.warning;
    }
  }

  const scrubTo = (lx: number) => {
    const ratio = (lx - Y_W) / plotW;
    setActiveIdx(Math.round(Math.min(1, Math.max(0, ratio)) * (points.length - 1)));
  };
  const endScrub = () => {
    setActiveIdx(null);
    onScrubChange?.(false);
  };

  const ctlPoints = points.map((p, i) => `${xFor(i).toFixed(1)},${yCtl(p.ctl).toFixed(1)}`).join(" ");
  const atlPoints = points.map((p, i) => `${xFor(i).toFixed(1)},${yCtl(p.atl).toFixed(1)}`).join(" ");
  const zeroY = barH / 2 + 4;
  const barUnit = (barH - 12) / 2 / model.tsbCeil;
  const slotW = plotW / Math.max(1, points.length);
  const barW = Math.max(2, Math.min(10, slotW - 2));
  const activePoint = activeIdx == null ? null : (points[activeIdx] ?? null);

  return (
    <View
      style={styles.wrap}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 160 && w !== chartWidth) setChartWidth(w);
      }}
    >
      <View style={styles.headerRow}>
        <View style={styles.legendGroup}>
          <LegendDot color={colors.metricCtl} label="长期体能" value={`${Math.round(lastActual?.ctl ?? 0)}`} muted={colors.textSecondary} valueColor={colors.textPrimary} />
          <LegendDot color={colors.metricAtl} label="短期疲劳" value={`${Math.round(lastActual?.atl ?? 0)}`} muted={colors.textSecondary} valueColor={colors.textPrimary} />
          <LegendDot color={tsbColor} label="新鲜度" value={`${(lastActual?.tsb ?? 0) > 0 ? "+" : ""}${Math.round(lastActual?.tsb ?? 0)}`} muted={colors.textSecondary} valueColor={tsbColor} />
        </View>
        {typeof acwr === "number" && Number.isFinite(acwr) ? (
          <View style={[styles.acwrBadge, { backgroundColor: acwrBg }]}>
            <Text style={[styles.acwrTxt, { color: acwrFg }]}>
              负荷比 {acwr.toFixed(2)}
            </Text>
          </View>
        ) : null}
      </View>

      <View
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => {
          onScrubChange?.(true);
          scrubTo(e.nativeEvent.locationX);
        }}
        onResponderMove={(e) => scrubTo(e.nativeEvent.locationX)}
        onResponderRelease={endScrub}
        onResponderTerminate={endScrub}
      >
        <Svg width={chartWidth} height={lineH + barH + 24}>
          {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
            const y = yCtl(model.topCeiling * t);
            return (
              <Line key={i} x1={Y_W} x2={Y_W + plotW} y1={y} y2={y} stroke={colors.grid} strokeWidth={1} />
            );
          })}
          <Line x1={Y_W} x2={Y_W + plotW} y1={lineH} y2={lineH} stroke={colors.borderStrong} strokeWidth={1} />

          {model.splitIdx > 0 ? (
            <>
              <Rect
                x={xFor(model.splitIdx - 0.5) > Y_W ? xFor(model.splitIdx - 0.5) : Y_W}
                y={0}
                width={Math.max(0, Y_W + plotW - Math.max(Y_W, xFor(model.splitIdx - 0.5)))}
                height={lineH + barH + 4}
                fill={colors.surfaceAlt}
                opacity={0.55}
              />
              <Line
                x1={xFor(model.splitIdx - 0.5)}
                x2={xFor(model.splitIdx - 0.5)}
                y1={0}
                y2={lineH + barH + 4}
                stroke={colors.borderStrong}
                strokeDasharray="3,3"
                strokeWidth={1}
              />
            </>
          ) : null}

          <Polyline points={ctlPoints} fill="none" stroke={colors.metricCtl} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
          <Polyline points={atlPoints} fill="none" stroke={colors.metricAtl} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

          {/* TSB bars aligned to the exact same x coordinates */}
          <Line x1={Y_W} x2={Y_W + plotW} y1={lineH + 8 + zeroY} y2={lineH + 8 + zeroY} stroke={colors.borderStrong} strokeWidth={1} />
          {points.map((p, idx) => {
            const h = Math.max(1.5, Math.abs(p.tsb) * barUnit);
            const y = p.tsb >= 0 ? lineH + 8 + zeroY - h : lineH + 8 + zeroY;
            const centerX = xFor(idx);
            return (
              <Rect
                key={p.date}
                x={centerX - barW / 2}
                y={y}
                width={barW}
                height={h}
                rx={1.5}
                fill={tsbBarColor(p)}
                opacity={p.projected ? 0.65 : 1}
              />
            );
          })}

          {activePoint != null && activeIdx != null ? (
            <>
              <Line x1={xFor(activeIdx)} x2={xFor(activeIdx)} y1={0} y2={lineH + barH + 8} stroke={colors.accent} strokeWidth={1.2} />
              <Circle cx={xFor(activeIdx)} cy={yCtl(activePoint.ctl)} r={3.5} fill={colors.metricCtl} stroke={colors.surface} strokeWidth={1.5} />
              <Circle cx={xFor(activeIdx)} cy={yCtl(activePoint.atl)} r={3.5} fill={colors.metricAtl} stroke={colors.surface} strokeWidth={1.5} />
            </>
          ) : null}
        </Svg>

        {/* Y axis labels */}
        <View pointerEvents="none" style={[styles.yLabels, { height: lineH }]}>
          {[1, 0.5, 0].map((t, i) => (
            <Text key={i} style={[styles.yLbl, { color: colors.textMuted, top: yCtl(model.topCeiling * t) - 7 }]}>
              {Math.round(model.topCeiling * t)}
            </Text>
          ))}
        </View>
        <View pointerEvents="none" style={{ position: "absolute", top: lineH + 4, left: 4 }}>
          <Text style={[styles.yLblStatic, { color: colors.textMuted }]}>±{model.tsbCeil}</Text>
        </View>

        {activePoint ? (
          <View
            pointerEvents="none"
            style={[
              styles.tooltip,
              {
                backgroundColor: colors.raised,
                borderColor: colors.borderStrong,
                left: Math.min(Math.max(0, xFor(activeIdx!) - 80), chartWidth - 168),
              },
            ]}
          >
            <Text style={[styles.tooltipDate, { color: colors.textMuted }]}>
              {activePoint.date.slice(5)}{activePoint.projected ? " · 预测" : ""}
            </Text>
            <Text style={[styles.tooltipLine, { color: colors.textPrimary }]}>
              体能 {Math.round(activePoint.ctl)} · 疲劳 {Math.round(activePoint.atl)} · 新鲜度 {activePoint.tsb > 0 ? "+" : ""}{Math.round(activePoint.tsb)}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.xAxisRow}>
        <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{points[0]?.date.slice(5) ?? ""}</Text>
        {model.splitIdx > 0 ? (
          <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>今日 · 右为预测</Text>
        ) : (
          <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{points[Math.floor((points.length - 1) / 2)]?.date.slice(5) ?? ""}</Text>
        )}
        <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{points[points.length - 1]?.date.slice(5) ?? ""}</Text>
      </View>

      <View style={styles.tsbLegend}>
        <Text style={[styles.tsbTitle, { color: colors.textSecondary }]}>训练新鲜度（体能 − 疲劳）</Text>
        <View style={styles.tsbLegendItems}>
          <LegendSwatch color={colors.success} label="充沛" textColor={colors.textMuted} />
          <LegendSwatch color={colors.warning} label="疲劳积累" textColor={colors.textMuted} />
          <LegendSwatch color={colors.danger} label="疲劳偏重" textColor={colors.textMuted} />
          {model.splitIdx > 0 ? <LegendSwatch color={colors.textMuted} label="预测" textColor={colors.textMuted} /> : null}
        </View>
      </View>
    </View>
  );
}

function LegendDot({ color, label, value, muted, valueColor }: { readonly color: string; readonly label: string; readonly value: string; readonly muted: string; readonly valueColor: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.legendTxt, { color: muted }]}>{label}</Text>
      <Text style={[styles.legendVal, { color: valueColor }]}>{value}</Text>
    </View>
  );
}

function LegendSwatch({ color, label, textColor }: { readonly color: string; readonly label: string; readonly textColor: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, { backgroundColor: color }]} />
      <Text style={{ fontSize: 10, color: textColor }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%" },
  empty: { height: 140, alignItems: "center", justifyContent: "center" },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  legendGroup: { flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 2 },
  swatch: { width: 7, height: 7, borderRadius: 2 },
  legendTxt: { fontSize: 11 },
  legendVal: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  acwrBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  acwrTxt: { fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] },
  yLabels: { position: "absolute", left: 0, top: 0, width: Y_W },
  yLbl: { position: "absolute", left: 0, fontSize: 10, fontVariant: ["tabular-nums"] },
  yLblStatic: { fontSize: 10, fontVariant: ["tabular-nums"] },
  tooltip: { position: "absolute", top: 2, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, borderWidth: 1, gap: 2, minWidth: 156 },
  tooltipDate: { fontSize: 10, fontWeight: "600" },
  tooltipLine: { fontSize: 11, fontVariant: ["tabular-nums"] },
  xAxisRow: { flexDirection: "row", justifyContent: "space-between", paddingLeft: Y_W, marginTop: 2 },
  xAxisLbl: { fontSize: 10, fontVariant: ["tabular-nums"] },
  tsbLegend: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6, marginTop: 8, paddingTop: 10 },
  tsbTitle: { fontSize: 11, fontWeight: "600" },
  tsbLegendItems: { flexDirection: "row", alignItems: "center", gap: 10 },
});
