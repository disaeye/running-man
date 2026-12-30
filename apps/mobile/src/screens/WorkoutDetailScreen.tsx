import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import { MessageSquare, SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { useCoach } from "../context/CoachContext";
import { Card } from "../components/Card";
import { PressableScale } from "../components/motion/PressableScale";
import { AdjustTodaySheet } from "../components/TodayActionSheets";
import { formatDistanceKm, formatDuration, localTodayIso } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

export function WorkoutDetailScreen() {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, "WorkoutDetail">>();
  const { colors } = useTheme();
  const { summary } = useAppData();
  const { openCoach } = useCoach();
  const { event } = route.params;
  const steps = event.prescription?.steps ?? [];
  const [adjustOpen, setAdjustOpen] = useState(false);

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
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
                {event.target_tss ? `负荷 ${Math.round(event.target_tss)}` : "--"}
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
                    {s.duration_min ? `时长 ${s.duration_min} 分钟  ` : ""}
                    {s.distance_km ? `距离 ${s.distance_km} 公里  ` : ""}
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

        <View style={styles.actionRow}>
          <PressableScale
            onPress={() => setAdjustOpen(true)}
            style={[styles.btnOutline, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <SlidersHorizontal size={15} color={colors.textPrimary} />
            <Text style={{ color: colors.textPrimary, fontWeight: "700", fontSize: 14 }}>调整本节课</Text>
          </PressableScale>
          <PressableScale
            onPress={() =>
              openCoach({
                contextLabel: `训练处方: ${event.title || "计划训练"} (${event.scheduled_date})`,
                initialPrompts: [
                  "帮我拆解这节课的配速分配和热身节奏",
                  "今天状态一般，这节课可以怎么降强度？",
                ],
              })
            }
            style={[styles.btnSolid, { backgroundColor: colors.accent }]}
          >
            <MessageSquare size={15} color={colors.onAccent} />
            <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 14 }}>问教练</Text>
          </PressableScale>
        </View>
      </ScrollView>

      <AdjustTodaySheet
        visible={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        workout={event}
        todayIso={summary?.today || localTodayIso()}
        onMutated={() => navigation.goBack()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontSize: 22, fontWeight: "700", marginTop: 4 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  pillBox: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, justifyContent: "center" },
  pillText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  section: { fontSize: 16, fontWeight: "700", marginBottom: 10 },
  stepCard: { padding: 12, borderRadius: 12 },
  actionRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  btnOutline: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
  },
  btnSolid: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 13,
    borderRadius: 12,
  },
});
