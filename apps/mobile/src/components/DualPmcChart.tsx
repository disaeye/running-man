import React, { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BarChart, LineChart, type DataSet, type barDataItem, type lineDataItem } from "react-native-gifted-charts";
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

export function DualPmcChart({ points, acwr }: DualPmcChartProps) {
  const { colors } = useTheme();
  const [chartWidth, setChartWidth] = useState(300);

  const lastActual = useMemo(() => {
    for (let i = points.length - 1; i >= 0; i--) {
      if (!points[i]?.projected) return points[i];
    }
    return points[points.length - 1];
  }, [points]);

  const { lineDataSet, topMax, tsbBars, tsbAbsMax } = useMemo(() => {
    if (points.length === 0) {
      return { lineDataSet: [] as DataSet[], topMax: 100, tsbBars: [] as barDataItem[], tsbAbsMax: 20 };
    }
    const maxLoad = Math.max(20, ...points.flatMap((p) => [p.ctl, p.atl]));
    const topCeiling = Math.ceil((maxLoad * 1.15) / 20) * 20;
    const ctlItems: lineDataItem[] = points.map((p) => ({
      value: Math.max(0, p.ctl),
    }));
    const atlItems: lineDataItem[] = points.map((p) => ({
      value: Math.max(0, p.atl),
    }));

    const maxTsb = Math.max(15, ...points.map((p) => Math.abs(p.tsb)));
    const tsbCeil = Math.ceil(maxTsb / 10) * 10;
    const bars: barDataItem[] = points.map((p) => ({
      value: p.tsb,
      frontColor: p.projected
        ? colors.textMuted
        : p.tsb >= 0
          ? colors.success
          : p.tsb >= -15
            ? colors.warning
            : colors.danger,
    }));

    const ds: DataSet[] = [
      {
        data: ctlItems,
        color: colors.info,
        thickness: 2.3,
        curved: true,
        hideDataPoints: true,
        startFillColor: colors.info,
        endFillColor: colors.surface,
        startOpacity: 0.2,
        endOpacity: 0.01,
      },
      {
        data: atlItems,
        color: colors.warning,
        thickness: 1.8,
        curved: true,
        hideDataPoints: true,
        startFillColor: "transparent",
        endFillColor: "transparent",
        startOpacity: 0,
        endOpacity: 0,
      },
    ];

    return { lineDataSet: ds, topMax: topCeiling, tsbBars: bars, tsbAbsMax: tsbCeil };
  }, [points, colors]);

  if (points.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>暂无体能与疲劳曲线数据</Text>
      </View>
    );
  }

  const innerW = Math.max(150, chartWidth - 52);
  const barSlot = Math.max(2, Math.floor((innerW - 12) / Math.max(1, tsbBars.length)));
  const barWidth = Math.max(2, Math.min(10, barSlot - 2));
  const barSpacing = Math.max(1, barSlot - barWidth);

  return (
    <View
      style={styles.wrap}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 160 && w !== chartWidth) setChartWidth(w);
      }}
    >
      <View style={styles.headerStack}>
        <View style={styles.legendGroup}>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.info }]} />
            <Text style={{ color: colors.textSecondary, fontSize: 11 }}>长期体能</Text>
            <Text style={[styles.val, { color: colors.textPrimary }]}>{Math.round(lastActual?.ctl ?? 0)}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.warning }]} />
            <Text style={{ color: colors.textSecondary, fontSize: 11 }}>短期疲劳</Text>
            <Text style={[styles.val, { color: colors.textPrimary }]}>{Math.round(lastActual?.atl ?? 0)}</Text>
          </View>
          <View style={styles.legendItem}>
            <View
              style={[
                styles.dot,
                {
                  backgroundColor:
                    (lastActual?.tsb ?? 0) >= 0
                      ? colors.success
                      : (lastActual?.tsb ?? 0) >= -15
                        ? colors.warning
                        : colors.danger,
                },
              ]}
            />
            <Text style={{ color: colors.textSecondary, fontSize: 11 }}>新鲜度</Text>
            <Text style={[styles.val, { color: colors.textPrimary }]}>
              {(lastActual?.tsb ?? 0) > 0 ? `+${Math.round(lastActual?.tsb ?? 0)}` : Math.round(lastActual?.tsb ?? 0)}
            </Text>
          </View>
        </View>
        {typeof acwr === "number" && Number.isFinite(acwr) ? (
          <View style={styles.acwrRow}>
            <Text style={[styles.acwrLabel, { color: colors.textMuted }]}>负荷安全比</Text>
            <Text style={[styles.acwr, { color: acwr > 1.3 ? colors.danger : acwr > 1.15 ? colors.warning : colors.success }]}>
              {acwr.toFixed(2)}{acwr > 1.3 ? " · 偏高" : acwr > 1.15 ? " · 注意" : " · 安全"}
            </Text>
          </View>
        ) : null}
      </View>

      <LineChart
        dataSet={lineDataSet}
        areaChart={false}
        height={118}
        width={innerW}
        adjustToWidth
        disableScroll
        maxValue={topMax}
        noOfSections={4}
        yAxisLabelWidth={32}
        yAxisTextStyle={{ color: colors.textMuted, fontSize: 10 }}
        xAxisLabelsHeight={0}
        rulesColor={colors.border}
        rulesType="dashed"
        yAxisColor="transparent"
        xAxisColor={colors.border}
        initialSpacing={6}
        endSpacing={6}
        pointerConfig={{
          pointerStripHeight: 118,
          pointerStripColor: colors.borderStrong,
          pointerStripWidth: 1,
          pointerColor: colors.accent,
          radius: 4,
          pointerLabelWidth: 120,
          pointerLabelHeight: 46,
          autoAdjustPointerLabelPosition: true,
          pointerLabelComponent: (items: lineDataItem[]) => {
            const ctl = items[0]?.value;
            const atl = items[1]?.value;
            if (typeof ctl !== "number") return null;
            return (
              <View style={[styles.tooltip, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.tooltipVal, { color: colors.textPrimary }]}>
                  体能 {Math.round(ctl)} · 疲劳 {typeof atl === "number" ? Math.round(atl) : "--"}
                </Text>
              </View>
            );
          },
        }}
      />

      <View style={styles.xAxisRow}>
        <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{points[0]?.date.slice(5) ?? ""}</Text>
        <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{points[Math.floor((points.length - 1) / 2)]?.date.slice(5) ?? ""}</Text>
        <Text style={[styles.xAxisLbl, { color: colors.textMuted }]}>{points[points.length - 1]?.date.slice(5) ?? ""}</Text>
      </View>

      <View style={styles.headerRow}>
        <Text style={[styles.subLabel, { color: colors.textSecondary }]}>训练新鲜度（体能 − 疲劳）</Text>
        {points.some((p) => p.projected) ? (
          <View style={styles.legendGroup}>
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: colors.success }]} />
              <Text style={{ color: colors.textMuted, fontSize: 10 }}>历史</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: colors.textMuted }]} />
              <Text style={{ color: colors.textMuted, fontSize: 10 }}>未来7天预测</Text>
            </View>
          </View>
        ) : null}
      </View>
      <View style={styles.barWrap}>
        <BarChart
          data={tsbBars}
          height={48}
        width={innerW}
        disableScroll
        barWidth={barWidth}
        spacing={barSpacing}
        initialSpacing={4}
        maxValue={tsbAbsMax}
        mostNegativeValue={-tsbAbsMax}
        noOfSections={2}
        noOfSectionsBelowXAxis={2}
        yAxisLabelWidth={32}
        yAxisTextStyle={{ color: colors.textMuted, fontSize: 9 }}
        rulesColor={colors.border}
        rulesType="dashed"
        yAxisColor="transparent"
        xAxisColor={colors.borderStrong}
          barBorderRadius={2}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", overflow: "hidden" },
  empty: { height: 140, alignItems: "center", justifyContent: "center" },
  headerStack: { gap: 6, marginBottom: 10 },
  acwrRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  acwrLabel: { fontSize: 11 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 6 },
  legendGroup: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  val: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  acwr: { fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] },
  subLabel: { fontSize: 10, fontWeight: "600", marginTop: 10, marginBottom: 4 },
  barWrap: { paddingTop: 10, paddingBottom: 14, overflow: "hidden" },
  tooltip: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
  },
  tooltipVal: { fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] },
  xAxisRow: { flexDirection: "row", justifyContent: "space-between", paddingLeft: 36, paddingRight: 4, marginTop: 4 },
  xAxisLbl: { fontSize: 10, fontVariant: ["tabular-nums"] },
});
