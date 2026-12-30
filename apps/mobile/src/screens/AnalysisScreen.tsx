import React, { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { UnderlineTabs } from "../components/UiPrimitives";
import { AnalysisPerformanceTab } from "../components/AnalysisPerformanceTab";
import { AnalysisLoadTab } from "../components/AnalysisLoadTab";
import { AnalysisStrengthTab } from "../components/AnalysisStrengthTab";
import { AnalysisBodyTab } from "../components/AnalysisBodyTab";
import { addDaysIso, localTodayIso } from "../core/format";

type DimensionTab = "load" | "performance" | "body" | "strength";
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
            统计窗口
          </Text>
          <View style={[styles.rangeSeg, { backgroundColor: colors.surface }]}>
            {(["14", "28", "90"] as const).map((k) => {
              const active = rangeKey === k;
              return (
                <Pressable
                  key={k}
                  onPress={() => setRangeKey(k)}
                  style={[styles.rangeBtn, active ? { backgroundColor: colors.surfaceAlt } : null]}
                >
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.15}
                    style={[
                      styles.rangeText,
                      { fontWeight: active ? "700" : "500", color: active ? colors.textPrimary : colors.textMuted },
                    ]}
                  >
                    {k}天
                  </Text>
                </Pressable>
              );
            })}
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
  tabBarWrap: { paddingHorizontal: 16 },
  subBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subBarLabel: { fontSize: 12, fontWeight: "500", includeFontPadding: false },
  rangeSeg: { flexDirection: "row", padding: 2, borderRadius: 8, gap: 2 },
  rangeBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
  rangeText: { fontSize: 12, includeFontPadding: false },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
});
