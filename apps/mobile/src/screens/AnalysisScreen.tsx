import React, { useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { SegmentedControl } from "../components/motion/SegmentedControl";
import { AnalysisPerformanceTab } from "../components/AnalysisPerformanceTab";
import { AnalysisLoadTab } from "../components/AnalysisLoadTab";
import { AnalysisStrengthTab } from "../components/AnalysisStrengthTab";
import { AnalysisBodyTab } from "../components/AnalysisBodyTab";

type DimensionTab = "performance" | "load" | "strength" | "body";
type RangeKey = "14" | "28" | "90";

export function AnalysisScreen() {
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [dimTab, setDimTab] = useState<DimensionTab>("performance");
  const [rangeKey, setRangeKey] = useState<RangeKey>("28");
  const [scrubbing, setScrubbing] = useState(false);

  const rangeDays = Number(rangeKey) as 14 | 28 | 90;
  const { fromIso, toIso } = useMemo(() => {
    const to = summary?.today ?? new Date().toISOString().slice(0, 10);
    const d = new Date(`${to}T00:00:00`);
    d.setDate(d.getDate() - rangeDays);
    return { fromIso: d.toISOString().slice(0, 10), toIso: to };
  }, [rangeDays, summary?.today]);

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <View style={styles.controlsWrap}>
        <SegmentedControl
          compact
          value={dimTab}
          onChange={setDimTab}
          options={[
            { value: "performance", label: "能力演进" },
            { value: "load", label: "负荷恢复" },
            { value: "strength", label: "力量平衡" },
            { value: "body", label: "身体基线" },
          ]}
        />
        <SegmentedControl
          compact
          value={rangeKey}
          onChange={setRangeKey}
          options={[
            { value: "14", label: "近 14 天" },
            { value: "28", label: "近 28 天" },
            { value: "90", label: "近 90 天" },
          ]}
        />
      </View>

      <ScrollView
        scrollEnabled={!scrubbing}
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={() => {
              setPullRefreshing(true);
              void refresh({ silent: true, force: true }).finally(() => setPullRefreshing(false));
            }}
            tintColor={colors.accent}
          />
        }
      >
        {dimTab === "performance" ? <AnalysisPerformanceTab summary={summary} onScrubChange={setScrubbing} /> : null}
        {dimTab === "load" ? (
          <AnalysisLoadTab
            summary={summary}
            rangeDays={rangeDays}
            fromIso={fromIso}
            toIso={toIso}
            onScrubChange={setScrubbing}
          />
        ) : null}
        {dimTab === "strength" ? (
          <AnalysisStrengthTab fromIso={fromIso} toIso={toIso} rangeDays={rangeDays} />
        ) : null}
        {dimTab === "body" ? (
          <AnalysisBodyTab
            summary={summary}
            rangeDays={rangeDays}
            fromIso={fromIso}
            toIso={toIso}
            onScrubChange={setScrubbing}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  controlsWrap: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4, gap: 8 },
  scroll: { padding: 16, paddingTop: 10, gap: 14, paddingBottom: 32 },
});
