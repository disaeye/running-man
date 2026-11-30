"use client";

import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import type { EChartsCoreOption } from "echarts/core";
import type { ChartConfig } from "./useChartConfig";

interface UseEChartsOptions {
  readonly chartConfig?: ChartConfig;
}

function mergeChartOption(baseOption: EChartsCoreOption, option: EChartsCoreOption): EChartsCoreOption {
  return echarts.util.merge(echarts.util.clone(baseOption), option, true);
}

/**
 * Shared hook managing ECharts lifecycle (init / resize / setOption / dispose).
 * Handles conditional container mounts (e.g. empty-state -> chart when async data arrives)
 * and light/dark theme switches atomically inside one effect.
 */
export function useECharts(
  containerRef: React.RefObject<HTMLDivElement | null>,
  buildOption: () => EChartsCoreOption,
  deps: React.DependencyList,
  options: UseEChartsOptions = {},
) {
  const chartRef = useRef<echarts.ECharts | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const roRef = useRef<ResizeObserver | null>(null);
  const themeRef = useRef<string>("");
  const themeName = options.chartConfig?.isDark ? "v7-dark" : "v7-light";

  useEffect(() => {
    return () => {
      roRef.current?.disconnect();
      roRef.current = null;
      chartRef.current?.dispose();
      chartRef.current = null;
      hostRef.current = null;
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      roRef.current?.disconnect();
      roRef.current = null;
      chartRef.current?.dispose();
      chartRef.current = null;
      hostRef.current = null;
      return;
    }

    if (!chartRef.current || hostRef.current !== el || themeRef.current !== themeName) {
      roRef.current?.disconnect();
      chartRef.current?.dispose();
      const chart = echarts.init(el, themeName);
      chartRef.current = chart;
      hostRef.current = el;
      themeRef.current = themeName;

      const ro = new ResizeObserver(() => {
        chart.resize();
      });
      ro.observe(el);
      roRef.current = ro;
    }

    const option = buildOption();
    chartRef.current.setOption(
      options.chartConfig ? mergeChartOption(options.chartConfig.baseOption, option) : option,
      { notMerge: false, lazyUpdate: true, replaceMerge: ["series"] },
    );
    // deps is the caller-supplied dependency array
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, options.chartConfig?.baseOption, themeName, containerRef]);
}
