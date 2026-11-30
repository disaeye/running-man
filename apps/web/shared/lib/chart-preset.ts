import type { EChartsOption } from "echarts";
import { formatDuration as formatDurationValue, formatHeartRate, formatPace as formatPaceValue } from "./format";
import type { ChartColors } from "./chart-tokens";
import { OKABE_ITO } from "./chart-tokens";

export type ChartSeriesHint = string;

export interface BuildBaseOptionParams {
  readonly colors: ChartColors;
  readonly seriesHints?: readonly ChartSeriesHint[];
}

export function formatTss(value: number | null): string {
  if (value == null) return "未记录";
  return `${value.toFixed(1)} TSS`;
}

export function formatHr(value: number | null): string {
  return formatHeartRate(value);
}

export function formatPace(value: number | null): string {
  return formatPaceValue(value);
}

export function formatDuration(value: number | null): string {
  return formatDurationValue(value);
}

const FONT_FAMILY = '"Noto Sans SC", system-ui, -apple-system, sans-serif';

export function buildBaseOption({ colors, seriesHints = [] }: BuildBaseOptionParams): EChartsOption {
  return {
    backgroundColor: "transparent",
    animationDuration: 240,
    animationDurationUpdate: 240,
    animationEasing: "cubicOut",
    animationEasingUpdate: "cubicOut",
    textStyle: {
      color: colors.textSecondary,
      fontFamily: FONT_FAMILY,
      fontSize: 12,
    },
    tooltip: {
      trigger: "axis",
      backgroundColor: colors.surfaceRaised,
      borderColor: colors.borderDefault,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: colors.textPrimary, fontSize: 12 },
      axisPointer: { lineStyle: { color: colors.borderDefault, type: "dashed" } },
    },
    legend: {
      top: 0,
      left: 0,
      icon: "roundRect",
      itemWidth: 12,
      itemHeight: 3,
      itemGap: 16,
      data: [...seriesHints],
      textStyle: { color: colors.textSecondary, fontSize: 12 },
    },
    grid: { left: 8, right: 12, top: 36, bottom: 8, containLabel: true },
    xAxis: {
      type: "category",
      axisLine: { lineStyle: { color: colors.borderSubtle } },
      axisTick: { show: false },
      axisLabel: { color: colors.textMuted, fontSize: 11, hideOverlap: true },
      boundaryGap: false,
    },
    yAxis: {
      type: "value",
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: colors.borderSubtle, type: "dashed", opacity: 0.65 } },
      axisLabel: { color: colors.textMuted, fontSize: 11 },
    },
  };
}

export const v7LightTheme = {
  color: OKABE_ITO,
  backgroundColor: "transparent",
  textStyle: { fontFamily: FONT_FAMILY, fontSize: 12 },
  grid: { left: 8, right: 12, top: 36, bottom: 8, containLabel: true },
  categoryAxis: { axisTick: { show: false }, axisLabel: { fontSize: 11, hideOverlap: true } },
  valueAxis: { axisLine: { show: false }, axisTick: { show: false }, splitLine: { lineStyle: { opacity: 0.55 } }, axisLabel: { fontSize: 11 } },
  tooltip: { borderWidth: 1, padding: [8, 12], textStyle: { fontSize: 12 } },
  legend: { icon: "roundRect", itemWidth: 12, itemHeight: 3, textStyle: { fontSize: 12 } },
};

export const v7DarkTheme = {
  color: OKABE_ITO,
  backgroundColor: "transparent",
  textStyle: { fontFamily: FONT_FAMILY, fontSize: 12 },
  grid: { left: 8, right: 12, top: 36, bottom: 8, containLabel: true },
  categoryAxis: { axisTick: { show: false }, axisLabel: { fontSize: 11, hideOverlap: true } },
  valueAxis: { axisLine: { show: false }, axisTick: { show: false }, splitLine: { lineStyle: { opacity: 0.55 } }, axisLabel: { fontSize: 11 } },
  tooltip: { borderWidth: 1, padding: [8, 12], textStyle: { fontSize: 12 } },
  legend: { icon: "roundRect", itemWidth: 12, itemHeight: 3, textStyle: { fontSize: 12 } },
};
