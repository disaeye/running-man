import React, { useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { UnderlineTabs } from "../components/UiPrimitives";
import { SegmentedControl } from "../components/motion/SegmentedControl";
import { AnalysisPerformanceTab } from "../components/AnalysisPerformanceTab";
import { AnalysisLoadTab } from "../components/AnalysisLoadTab";
import { AnalysisStrengthTab } from "../components/AnalysisStrengthTab";
import { AnalysisBodyTab } from "../components/AnalysisBodyTab";
import { addDaysIso, localTodayIso } from "../core/format";
import type { AnalysisDimensionTab, MainTabParamList } from "../navigation/types";

type RangeKey = "14" | "28" | "90";

export function AnalysisScreen() {
  const route = useRoute<RouteProp<MainTabParamList, "Analysis">>();
  const { colors } = useTheme();
  const { summary, refresh } = useAppData();
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [dimTab, setDimTab] = useState<AnalysisDimensionTab>(route.params?.tab ?? "performance");
  const [rangeKey, setRangeKey] = useState<RangeKey>("28");
  const [scrubbing, setScrubbing] = useState(false);

  useEffect(() => {
    if (route.params?.tab) {
      setDimTab(route.params.tab);
    }
  }, [route.params?.tab]);

  const rangeDays = Number(rangeKey) as 14 | 28 | 90;
  const { fromIso, toIso } = useMemo(() => {
    const to = summary?.today ?? localTodayIso();
    return { fromIso: addDaysIso(to, -(rangeDays - 1)), toIso: to };
  }, [rangeDays, summary?.today]);

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <View style={styles.tabBarWrap}>
        <UnderlineTabs
          value={dimTab}
          onChange={setDimTab}
          options={[
            { value: "performance", label: "能力" },
            { value: "load", label: "负荷" },
            { value: "body", label: "身体" },
            { value: "strength", label: "力量" },
          ]}
        />
      </View>

      <View style={[styles.subBar, { borderBottomColor: colors.border }]}>
        <Text style={[styles.subBarLabel, { color: colors.textMuted }]} numberOfLines={1}>
          {dimTab === "performance" ? "基于近期完赛与阈值推算" : "统计窗口"}
        </Text>
        {dimTab === "performance" ? (
          <View style={[styles.staticBadge, { backgroundColor: colors.surface }]}>
            <Text style={[styles.staticBadgeText, { color: colors.textMuted }]} numberOfLines={1}>
              全周期模型
            </Text>
          </View>
        ) : (
          <View style={styles.rangeWrap}>
            <SegmentedControl
              compact
              value={rangeKey}
              onChange={setRangeKey}
              options={[
                { value: "14", label: "14天" },
                { value: "28", label: "28天" },
                { value: "90", label: "90天" },
              ]}
            />
          </View>
        )}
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
        showsVerticalScrollIndicator={false}
      >
        {dimTab === "performance" ? (
          <AnalysisPerformanceTab summary={summary} onScrubChange={setScrubbing} />
        ) : dimTab === "load" ? (
          <AnalysisLoadTab summary={summary} rangeDays={rangeDays} fromIso={fromIso} toIso={toIso} onScrubChange={setScrubbing} />
        ) : dimTab === "body" ? (
          <AnalysisBodyTab summary={summary} rangeDays={rangeDays} fromIso={fromIso} toIso={toIso} onScrubChange={setScrubbing} />
        ) : (
          <AnalysisStrengthTab fromIso={fromIso} toIso={toIso} rangeDays={rangeDays} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabBarWrap: { paddingHorizontal: 16 },
  subBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    height: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subBarLabel: { fontSize: 12, fontWeight: "500", includeFontPadding: false },
  rangeWrap: { width: 168 },
  staticBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  staticBadgeText: { fontSize: 11, fontWeight: "600", includeFontPadding: false },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
});
