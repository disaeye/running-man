import React, { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { UnderlineTabs } from "../components/UiPrimitives";
import { AnalysisPerformanceTab } from "../components/AnalysisPerformanceTab";
import { AnalysisLoadTab } from "../components/AnalysisLoadTab";
import { AnalysisStrengthTab } from "../components/AnalysisStrengthTab";
import { AnalysisBodyTab } from "../components/AnalysisBodyTab";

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
    const to = summary?.today ?? new Date().toISOString().slice(0, 10);
    const d = new Date(`${to}T00:00:00`);
    d.setDate(d.getDate() - rangeDays);
    return { fromIso: d.toISOString().slice(0, 10), toIso: to };
  }, [rangeDays, summary?.today]);

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <View style={{ flex: 1 }}>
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
          <View style={[styles.rangeSeg, { backgroundColor: colors.surface }]}>
            {(["14", "28", "90"] as const).map((k) => {
              const active = rangeKey === k;
              return (
                <Pressable
                  key={k}
                  onPress={() => setRangeKey(k)}
                  style={[styles.rangeBtn, active ? { backgroundColor: colors.surfaceAlt } : null]}
                >
                  <Text style={{ fontSize: 11, fontWeight: active ? "700" : "500", color: active ? colors.textPrimary : colors.textMuted }}>
                    {k}天
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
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
        {dimTab === "performance" ? (
          <AnalysisPerformanceTab summary={summary} onScrubChange={setScrubbing} />
        ) : null}
        {dimTab === "load" ? (
          <AnalysisLoadTab summary={summary} rangeDays={rangeDays} fromIso={fromIso} toIso={toIso} onScrubChange={setScrubbing} />
        ) : null}
        {dimTab === "body" ? (
          <AnalysisBodyTab summary={summary} rangeDays={rangeDays} fromIso={fromIso} toIso={toIso} onScrubChange={setScrubbing} />
        ) : null}
        {dimTab === "strength" ? (
          <AnalysisStrengthTab fromIso={fromIso} toIso={toIso} rangeDays={rangeDays} />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  rangeSeg: { flexDirection: "row", padding: 2, borderRadius: 8, gap: 1, marginBottom: 4 },
  rangeBtn: { paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6 },
  scroll: { padding: 16, paddingTop: 14, gap: 14, paddingBottom: 32 },
});
