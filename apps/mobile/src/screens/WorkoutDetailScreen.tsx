import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRoute } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { formatDistanceKm, formatDuration } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

export function WorkoutDetailScreen() {
  const route = useRoute<RouteProp<RootStackParamList, "WorkoutDetail">>();
  const { colors } = useTheme();
  const { event } = route.params;
  const steps = event.prescription?.steps ?? [];

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      <Card>
        <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "700" }}>
          {event.scheduled_date} · {event.workout_type || "计划处方"}
        </Text>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {event.title || "训练处方"}
        </Text>
        <View style={styles.metaRow}>
          <View style={[styles.pillBox, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={[styles.pillText, { color: colors.textPrimary }]}>
              目标距离 {formatDistanceKm(event.target_distance_m)}
            </Text>
          </View>
          <View style={[styles.pillBox, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={[styles.pillText, { color: colors.textPrimary }]}>
              目标时长 {formatDuration(event.target_duration_s)}
            </Text>
          </View>
          <View style={[styles.pillBox, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={[styles.pillText, { color: colors.textPrimary }]}>
              {event.target_tss ? `${Math.round(event.target_tss)} TSS` : "-- TSS"}
            </Text>
          </View>
        </View>
      </Card>

      <Card>
        <Text style={[styles.section, { color: colors.textPrimary }]}>执行步骤</Text>
        {steps.length > 0 ? (
          <View style={{ gap: 10 }}>
            {steps.map((s, idx) => (
              <View key={idx} style={[styles.stepCard, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={{ color: colors.textPrimary, fontWeight: "700", fontSize: 15 }}>
                  {idx + 1}. {s.label || s.phase || "训练段"}
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 4 }}>
                  {s.duration_min ? `时长 ${s.duration_min} min  ` : ""}
                  {s.distance_km ? `距离 ${s.distance_km} km  ` : ""}
                  {s.target_pace ? `配速 ${s.target_pace}  ` : ""}
                  {s.target_hr ? `心率 ${s.target_hr}` : ""}
                </Text>
                {s.notes ? (
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>{s.notes}</Text>
                ) : null}
              </View>
            ))}
          </View>
        ) : (
          <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>
            {event.description || "按计划强度平稳完成热身、主课与放松阶段。"}
          </Text>
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: "700", marginTop: 4 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  pillBox: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, justifyContent: "center" },
  pillText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  section: { fontSize: 16, fontWeight: "700", marginBottom: 10 },
  stepCard: { padding: 12, borderRadius: 12 },
});
