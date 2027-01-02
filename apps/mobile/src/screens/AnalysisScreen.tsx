import { useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { useTheme } from "../theme/ThemeProvider";
import { UnderlineTabs } from "../components/UiPrimitives";
import { ScreenHeader } from "../components/ScreenHeader";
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
  const { summary, syncAllSources } = useAppData();
  const { openCoach } = useCoach();
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [dimTab, setDimTab] = useState<AnalysisDimensionTab>(route.params?.tab ?? "load");
  const [rangeKey, setRangeKey] = useState<RangeKey>("28");
  const [scrubbing, setScrubbing] = useState(false);

  useEffect(() => {
    if (route.params?.tab) setDimTab(route.params.tab);
  }, [route.params?.tab]);

  const rangeDays = Number(rangeKey) as 14 | 28 | 90;
  const { fromIso, toIso } = useMemo(() => {
    const to = summary?.today ?? localTodayIso();
    return { fromIso: addDaysIso(to, -(rangeDays - 1)), toIso: to };
  }, [rangeDays, summary?.today]);

  const handlePullRefresh = () => {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    void syncAllSources().finally(() => setPullRefreshing(false));
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScreenHeader
        title="分析"
        coachAction={{
          onPress: () =>
            openCoach({
              contextLabel: "训练负荷与能力分析",
              initialPrompts: [
                "为什么最近感觉越来越累？",
                "我现在的体能和恢复趋势有什么变化？",
                "按当前能力预测，距离目标比赛成绩还有多少差距？",
              ],
            }),
        }}
      />

      <View style={styles.tabBarWrap}>
        <UnderlineTabs
          value={dimTab}
          onChange={setDimTab}
          options={[
            { value: "load", label: "负荷" },
            { value: "body", label: "身体" },
            { value: "performance", label: "能力" },
            { value: "strength", label: "力量" },
          ]}
        />
      </View>

      {dimTab === "performance" ? null : (
        <View style={styles.rangeBar}>
          <Text style={[styles.rangeLabel, { color: colors.textSecondary }]}>时间窗口</Text>
          <View style={styles.rangeSeg}>
            <SegmentedControl
              compact
              value={rangeKey}
              onChange={setRangeKey}
              options={[
                { value: "14", label: "14 天" },
                { value: "28", label: "28 天" },
                { value: "90", label: "90 天" },
              ]}
            />
          </View>
        </View>
      )}

      <ScrollView
        scrollEnabled={!scrubbing}
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={handlePullRefresh}
            tintColor={colors.accent}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {dimTab === "load" ? (
          <AnalysisLoadTab summary={summary} rangeDays={rangeDays} fromIso={fromIso} toIso={toIso} onScrubChange={setScrubbing} />
        ) : null}
        {dimTab === "body" ? (
          <AnalysisBodyTab summary={summary} rangeDays={rangeDays} fromIso={fromIso} toIso={toIso} onScrubChange={setScrubbing} />
        ) : null}
        {dimTab === "performance" ? <AnalysisPerformanceTab summary={summary} onScrubChange={setScrubbing} /> : null}
        {dimTab === "strength" ? (
          <AnalysisStrengthTab fromIso={fromIso} toIso={toIso} rangeDays={rangeDays} />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabBarWrap: { paddingHorizontal: 18, marginBottom: 14 },
  rangeBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingHorizontal: 18, paddingBottom: 14 },
  rangeLabel: { fontSize: 12, fontWeight: "600" },
  rangeSeg: { flex: 1, maxWidth: 216 },
  scroll: { paddingHorizontal: 18, paddingTop: 2, paddingBottom: 32, gap: 16 },
});
