import React, { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { UnderlineTabs } from "../components/UiPrimitives";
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
      <View style={styles.tabsWrap}>
        <UnderlineTabs
          value={dimTab}
          onChange={setDimTab}
          options={[
            { value: "performance", label: "能力" },
            { value: "load", label: "负荷" },
            { value: "strength", label: "力量" },
            { value: "body", label: "身体" },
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
        {dimTab !== "performance" ? (
          <View style={styles.rangeRow}>
            <Text style={[styles.rangeCaption, { color: colors.textMuted }]}>统计周期</Text>
            <View style={styles.rangePills}>
              {(["14", "28", "90"] as const).map((k) => {
                const active = rangeKey === k;
                return (
                  <Pressable
                    key={k}
                    onPress={() => setRangeKey(k)}
                    style={[
                      styles.rangeChip,
                      { backgroundColor: active ? colors.surfaceAlt : "transparent" },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: active ? "700" : "500",
                        color: active ? colors.textPrimary : colors.textMuted,
                      }}
                    >
                      {k}天
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {dimTab === "performance" ? (
          <AnalysisPerformanceTab summary={summary} onScrubChange={setScrubbing} />
        ) : null}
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
  tabsWrap: { paddingHorizontal: 16, paddingTop: 2 },
  scroll: { padding: 16, paddingTop: 12, gap: 14, paddingBottom: 32 },
  rangeRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: -2 },
  rangeCaption: { fontSize: 12, fontWeight: "600" },
  rangePills: { flexDirection: "row", gap: 4 },
  rangeChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
});
