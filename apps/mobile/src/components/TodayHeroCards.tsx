import { StyleSheet, Text, View } from "react-native";
import { SlidersHorizontal } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { ActionButton, StatusPill } from "./UiPrimitives";
import { WorkoutProfileChart } from "./WorkoutProfileChart";
import { PressableScale } from "./motion/PressableScale";
import { formatDistanceKm, formatDuration, formatPaceFromSpeed } from "../core/format";
import { getActivityDisplayTitle } from "../core/sport";
import type { ActivitySummary, CalendarEvent, HomeSummary } from "../core/types";

interface PostWorkoutHeroCardProps {
  readonly activity: ActivitySummary;
  readonly activeRpe: number | null;
  readonly onSelectRpe: (rpe: number) => void;
  readonly onOpenDetail: () => void;
}

export function PostWorkoutHeroCard({ activity, activeRpe, onSelectRpe, onOpenDetail }: PostWorkoutHeroCardProps) {
  const { colors } = useTheme();
  const dist = formatDistanceKm(activity.distance_m).replace(" 公里", "");

  return (
    <Card variant="hero" style={styles.heroCard}>
      <View style={styles.rowBetween}>
        <StatusPill label="今日已完成" tone="success" />
        <ActionButton label="复盘详情" variant="ghost" size="sm" onPress={onOpenDetail} />
      </View>
      <Text style={[TYPO.title, styles.titleBlock, { color: colors.textPrimary }]} numberOfLines={2}>
        {getActivityDisplayTitle(activity)}
      </Text>

      <View style={[styles.postMetricGrid, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
        <View style={styles.postCell}>
          <Text style={[styles.postVal, { color: colors.textPrimary }]}>{dist}</Text>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>距离（公里）</Text>
        </View>
        <View style={styles.postCell}>
          <Text style={[styles.postVal, { color: colors.textPrimary }]}>{formatDuration(activity.moving_time_s)}</Text>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>用时</Text>
        </View>
        <View style={styles.postCell}>
          <Text style={[styles.postVal, { color: colors.textPrimary }]}>{formatPaceFromSpeed(activity.average_speed)}</Text>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>平均配速</Text>
        </View>
      </View>

      <View style={styles.rpeHead}>
        <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>跑后体感评分</Text>
        <Text style={[TYPO.caption, { color: activeRpe ? colors.accent : colors.textMuted }]}>
          {activeRpe ? `${activeRpe} / 10` : "点选记录"}
        </Text>
      </View>
      <View style={styles.rpeWrap}>
        {[3, 4, 5, 6, 7, 8, 9].map((v) => {
          const active = activeRpe === v;
          return (
            <PressableScale
              key={v}
              scaleTo={0.95}
              onPress={() => onSelectRpe(v)}
              accessibilityRole="button"
              accessibilityLabel={`体感 ${v} 分`}
              style={[
                styles.rpeBtn,
                {
                  backgroundColor: active ? colors.accent : colors.surfaceAlt,
                  borderColor: active ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={[TYPO.body, styles.tabular, { color: active ? colors.onAccent : colors.textPrimary, fontWeight: "700" }]}>
                {v}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </Card>
  );
}

const REC_TITLE_MAP: Record<string, string> = {
  quality: "高质量强度课",
  endurance: "有氧耐力轻松跑",
  recovery: "低强度恢复慢跑",
  rest: "主动恢复与休息",
};

interface WorkoutHeroCardProps {
  readonly workout: CalendarEvent | null;
  readonly isRestDay: boolean;
  readonly isEvening: boolean;
  readonly primaryHint: string;
  readonly recommendation?: NonNullable<HomeSummary["coach_context"]>["recommendation"] | null;
  readonly nextWorkout?: CalendarEvent | null;
  readonly hasAnyHistory?: boolean;
  readonly busyAction?: boolean;
  readonly onOpenDetail: (event: CalendarEvent) => void;
  readonly onOpenAdjust: () => void;
  readonly onOpenCalendar: () => void;
  readonly onAdoptRecommendation?: () => void;
  readonly onMarkRestDay?: () => void;
  readonly onOpenStrength?: () => void;
}

export function WorkoutHeroCard({
  workout,
  isRestDay,
  isEvening,
  primaryHint,
  recommendation,
  nextWorkout,
  hasAnyHistory = true,
  busyAction = false,
  onOpenDetail,
  onOpenAdjust,
  onOpenCalendar,
  onAdoptRecommendation,
  onMarkRestDay,
  onOpenStrength,
}: WorkoutHeroCardProps) {
  const { colors } = useTheme();

  // Rest day
  if (isRestDay) {
    return (
      <Card variant="hero" style={styles.heroCard}>
        <StatusPill label="计划休息日" tone="success" />
        <Text style={[TYPO.title, styles.titleBlock, { color: colors.textPrimary }]}>主动恢复，专注睡眠与放松</Text>
        <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 8 }]}>{primaryHint}</Text>
        {nextWorkout ? (
          <View style={[styles.nextBox, { backgroundColor: colors.surfaceAlt }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[TYPO.caption, { color: colors.textMuted }]}>下一节 · {nextWorkout.scheduled_date.slice(5)}</Text>
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600", marginTop: 3 }]} numberOfLines={1}>
                {nextWorkout.title || "计划训练"}
              </Text>
            </View>
            {nextWorkout.target_tss ? (
              <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted }]}>负荷 {Math.round(nextWorkout.target_tss)}</Text>
            ) : null}
          </View>
        ) : null}
        <ActionButton label="查看本周日程" variant="secondary" onPress={onOpenCalendar} style={{ marginTop: 16 }} />
      </Card>
    );
  }

  // No planned workout -> recommendation or cold-start
  if (!workout) {
    if (!hasAnyHistory && !recommendation?.duration_min && !recommendation?.target_tss) {
      return (
        <Card variant="hero" style={styles.heroCard}>
          <StatusPill label="开始记录" tone="neutral" />
          <Text style={[TYPO.title, styles.titleBlock, { color: colors.textPrimary }]}>同步第一次跑步记录</Text>
          <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 8 }]}>{primaryHint}</Text>
          <ActionButton label="查看日程或记录训练" variant="primary" onPress={onOpenCalendar} style={{ marginTop: 16 }} />
        </Card>
      );
    }

    const recTitle = recommendation?.headline || REC_TITLE_MAP[recommendation?.workout_type ?? ""] || "有氧轻松跑";
    const recPace = recommendation?.pace_targets?.[0] ?? "轻松体感";
    const recDur = recommendation?.duration_min ? `${Math.round(recommendation.duration_min)}` : "45";
    const recTss = recommendation?.target_tss ? `${Math.round(recommendation.target_tss)}` : "--";

    return (
      <Card variant="hero" style={styles.heroCard}>
        <View style={styles.rowBetween}>
          <StatusPill label="今日建议" tone="accent" />
          {onMarkRestDay ? (
            <ActionButton label="设为休息日" variant="ghost" size="sm" disabled={busyAction} onPress={onMarkRestDay} />
          ) : null}
        </View>
        <Text style={[TYPO.title, styles.titleBlock, { color: colors.textPrimary }]} numberOfLines={2}>
          {recTitle}
        </Text>
        <View style={[styles.postMetricGrid, { borderTopColor: colors.border, borderBottomColor: colors.border, marginTop: 14 }]}>
          <View style={styles.postCell}>
            <Text style={[styles.postVal, { color: colors.textPrimary }]}>{recDur}</Text>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>分钟</Text>
          </View>
          <View style={styles.postCell}>
            <Text style={[styles.postVal, { color: colors.textPrimary }]}>{recPace}</Text>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>目标配速</Text>
          </View>
          <View style={styles.postCell}>
            <Text style={[styles.postVal, { color: colors.textPrimary }]}>{recTss}</Text>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>建议负荷</Text>
          </View>
        </View>
        {recommendation?.rationale || primaryHint ? (
          <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 12 }]} numberOfLines={3}>
            {recommendation?.rationale || primaryHint}
          </Text>
        ) : null}
        <View style={styles.actionStack}>
          {onAdoptRecommendation ? (
            <ActionButton label="采纳为今日课表" variant="primary" busy={busyAction} onPress={onAdoptRecommendation} />
          ) : null}
          {onOpenStrength ? (
            <ActionButton label="记力量训练" variant="secondary" onPress={onOpenStrength} />
          ) : null}
        </View>
      </Card>
    );
  }

  // Planned workout (primary focal surface)
  const distText = formatDistanceKm(workout.target_distance_m).replace(" 公里", "");
  const paceTargets = recommendation?.pace_targets ?? [];
  const steps = workout.prescription?.steps ?? [];
  const mainStep =
    steps.find((s) => /阈值|间歇|节奏|主课|速度|强度/i.test(`${s.phase ?? ""}${s.label ?? ""}`)) ??
    steps.find((s) => s.target_pace) ?? null;
  const mainPaceRaw = mainStep?.target_pace || paceTargets.find((p) => !/热身|冷身/i.test(p)) || paceTargets[0] || "按计划体感";
  // Keep pace numeric range crisp: strip leading label words like "阈值 4'18"–4'25"" -> "4'18"–4'25""
  const paceRangeMatch = mainPaceRaw.match(/(\d+'\d{2}"(?:[–-]\d+'\d{2}")?)/);
  const mainPace = paceRangeMatch ? paceRangeMatch[1]! : mainPaceRaw;
  const hasProfile = (workout.prescription?.steps?.length ?? 0) > 0;

  return (
    <Card variant="hero" style={styles.heroCard}>
      <View style={styles.rowBetween}>
        <StatusPill label={isEvening ? "今日待完成" : "今日课表"} tone="accent" />
        <ActionButton
          label="调整"
          variant="secondary"
          size="sm"
          icon={<SlidersHorizontal size={13} color={colors.textPrimary} />}
          onPress={onOpenAdjust}
        />
      </View>

      <Text style={[TYPO.title, styles.titleBlock, { color: colors.textPrimary }]} numberOfLines={2}>
        {workout.title || "今日计划训练"}
      </Text>

      {/* Execution-first metrics: pace leads for intensity, distance & duration alongside */}
      <View style={[styles.paceLeadBox, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[TYPO.caption, { color: colors.textMuted }]}>目标配速</Text>
          <Text style={[styles.paceMain, { color: colors.accent }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {mainPace}
          </Text>
        </View>
        <View style={[styles.paceDivider, { backgroundColor: colors.borderStrong }]} />
        <View style={styles.metaPairCol}>
          <View style={styles.metaPairRow}>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>距离</Text>
            <Text style={[styles.metaVal, { color: colors.textPrimary }]}>{distText} 公里</Text>
          </View>
          <View style={styles.metaPairRow}>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>时长</Text>
            <Text style={[styles.metaVal, { color: colors.textPrimary }]}>{formatDuration(workout.target_duration_s)}</Text>
          </View>
          {workout.target_tss ? (
            <View style={styles.metaPairRow}>
              <Text style={[TYPO.caption, { color: colors.textMuted }]}>负荷</Text>
              <Text style={[styles.metaVal, { color: colors.textPrimary }]}>{Math.round(workout.target_tss)}</Text>
            </View>
          ) : null}
        </View>
      </View>

      <View style={{ marginTop: 16 }}>
        {hasProfile ? (
          <WorkoutProfileChart workout={workout} />
        ) : workout.description || paceTargets.length > 0 ? (
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]} numberOfLines={3}>
            {workout.description ? workout.description : paceTargets.slice(0, 3).join("  ·  ")}
          </Text>
        ) : null}
      </View>


      <View style={styles.actionStack}>
        <PressableScale
          onPress={() => onOpenDetail(workout)}
          style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
          accessibilityRole="button"
        >
          <View style={styles.primaryBtnInner}>
            <Text style={styles.primaryBtnTxt}>查看课表与执行分段</Text>
            <Text style={styles.primaryBtnArrow}>›</Text>
          </View>
        </PressableScale>
      </View>
    </Card>
  );
}

export function RecoveryInlineGrid({ slots }: { readonly slots: readonly { label: string; value: string; unit?: string }[] }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.recGrid, { borderTopColor: colors.border }]}>
      {slots.map((sl) => (
        <View key={sl.label} style={styles.recCell}>
          <Text style={[TYPO.caption, { color: colors.textMuted }]} numberOfLines={1}>
            {sl.label}
          </Text>
          <Text style={styles.recVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            <Text style={{ color: colors.textPrimary }}>{sl.value}</Text>
            {sl.unit ? <Text style={{ color: colors.textMuted, fontSize: 11 }}> {sl.unit}</Text> : null}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  heroCard: { padding: 16 },
  tabular: { fontVariant: ["tabular-nums"] },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  titleBlock: { marginTop: 8 },
  postMetricGrid: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 14, marginTop: 14 },
  postCell: { flex: 1, minWidth: 0, alignItems: "center", gap: 4 },
  postVal: { fontSize: 19, fontWeight: "700", fontVariant: ["tabular-nums"], includeFontPadding: false },
  rpeHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 16, marginBottom: 10 },
  rpeWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  rpeBtn: { width: "13%", flexGrow: 1, maxWidth: "23%", minHeight: 44, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  nextBox: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, padding: 12, marginTop: 14 },
  actionStack: { gap: 8, marginTop: 12 },
  paceLeadBox: { flexDirection: "row", alignItems: "center", gap: 14, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 14, marginTop: 12 },
  paceMain: { fontSize: 26, lineHeight: 32, fontWeight: "700", letterSpacing: -0.6, fontVariant: ["tabular-nums"], marginTop: 2, includeFontPadding: false },
  paceDivider: { width: StyleSheet.hairlineWidth, alignSelf: "stretch", marginVertical: 2 },
  metaPairCol: { minWidth: 104, gap: 4 },
  metaPairRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10 },
  metaVal: { fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  primaryBtn: { minHeight: 48, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  primaryBtnInner: { flexDirection: "row", alignItems: "center", gap: 6 },
  primaryBtnTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  primaryBtnArrow: { color: "#FFFFFF", fontSize: 20, lineHeight: 22, fontWeight: "600" },
  recGrid: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, paddingBottom: 2 },
  recCell: { flex: 1, minWidth: 0, alignItems: "center", gap: 4 },
  recVal: { fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
