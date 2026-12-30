import React, { useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { UnderlineTabs } from "../components/UiPrimitives";
import { PressableScale } from "../components/motion/PressableScale";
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

      {dimTab !== "performance" ? (
        <View style={[styles.subBar, { borderBottomColor: colors.border }]}>
          <Text style={[styles.subBarLabel, { color: colors.textMuted }]} numberOfLines={1}>
            窗口
          </Text>
          <View style={styles.rangeSwitch}>
            {([
              ["14", "14天"],
              ["28", "28天"],
              ["90", "90天"],
            ] as const).map(([key, label], idx) => (
              <React.Fragment key={key}>
                {idx > 0 ? <Text style={{ color: colors.borderStrong, fontSize: 12 }}>/</Text> : null}
                <PressableScale hitSlop={8} onPress={() => setRangeKey(key)}>
                  <Text
                    style={[
                      styles.rangeTxt,
                      { color: rangeKey === key ? colors.textPrimary : colors.textMuted, fontWeight: rangeKey === key ? "700" : "400" },
                    ]}
                  >
                    {label}
                  </Text>
                </PressableScale>
              </React.Fragment>
            ))}
          </View>
        </View>
      ) : null}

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
  tabBarWrap: { paddingHorizontal: 18 },
  subBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    height: 38,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subBarLabel: { fontSize: 12, fontWeight: "500", includeFontPadding: false },
  rangeSwitch: { flexDirection: "row", alignItems: "center", gap: 10 },
  rangeTxt: { fontSize: 12, fontVariant: ["tabular-nums"], includeFontPadding: false },
  scroll: { paddingHorizontal: 18, paddingTop: 16, gap: 16, paddingBottom: 40 },
});
