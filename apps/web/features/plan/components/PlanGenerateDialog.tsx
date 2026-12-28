"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@shared/ui/dialog";
import { Button } from "@shared/ui/button";
import { PlanGenerationSettings } from "@features/plan/components/PlanGenerationSettings";
import { createGoal, useGoals } from "@features/goals/hooks/useGoals";
import { useProfile } from "@shared/hooks/use-profile";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { useToast } from "@shared/ui/Toast";
import { DISTANCE_CATEGORY_METERS } from "@shared/types/marathons";
import { PlanPreview, type GeneratePreview } from "@features/plan/components/plan-preview";
import { PlanGoalPicker, PlanStatusPanel } from "@features/plan/components/PlanStatusPanel";
import {
  marathonDraftTargetSeconds,
  PlanMarathonQuickSetup,
  type MarathonPlanDraft,
} from "@features/plan/components/PlanMarathonQuickSetup";

interface Props {
  open: boolean;
  onClose: () => void;
  onGenerated: () => void | Promise<void>;
  trainingDays?: number;
  initialGoalId?: string | null;
}

type SourceMode = "existing" | "marathon";

type ActionState =
  | { kind: "ready" }
  | { kind: "previewing" }
  | { kind: "preview-error"; message: string }
  | { kind: "generating" };

type DialogState =
  | ActionState
  | { kind: "loading-goals" }
  | { kind: "goals-error"; message: string };

const EMPTY_DRAFT: MarathonPlanDraft = {
  event: null,
  edition: null,
  distance: "marathon",
  raceDate: "",
  hours: "",
  mins: "",
  secs: "",
};

export function PlanGenerateDialog({
  open,
  onClose,
  onGenerated,
  trainingDays,
  initialGoalId = null,
}: Props) {
  const { toast } = useToast();
  const { profile } = useProfile();
  const goalsQuery = useGoals();
  const defaultTrainingDays = trainingDays ?? profile?.weekly_training_days ?? 5;
  const goals = useMemo(
    () =>
      goalsQuery.goals.filter(
        (goal) => goal.status === "active" && goal.target_date !== null && goal.race_distance_m !== null,
      ),
    [goalsQuery.goals],
  );
  const [modeOverride, setModeOverride] = useState<SourceMode | null>(null);
  const [selectedGoalOverride, setSelectedGoal] = useState<string>("");
  const [marathonDraft, setMarathonDraft] = useState<MarathonPlanDraft>(EMPTY_DRAFT);
  const [createdGoalId, setCreatedGoalId] = useState<string | null>(null);
  const [preview, setPreview] = useState<GeneratePreview | null>(null);
  const [restDays, setRestDays] = useState(() => Math.max(0, 7 - defaultTrainingDays));
  const [prevTrainingDays, setPrevTrainingDays] = useState(defaultTrainingDays);
  const [preferredDaysOff, setPreferredDaysOff] = useState<number[]>([]);
  const [longRunDay, setLongRunDay] = useState<number | null>(null);
  const [actionState, setActionState] = useState<ActionState>({ kind: "ready" });
  const [wasOpen, setWasOpen] = useState(open);

  if (prevTrainingDays !== defaultTrainingDays) {
    setPrevTrainingDays(defaultTrainingDays);
    setRestDays(Math.max(0, 7 - defaultTrainingDays));
  }
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setPreview(null);
      setCreatedGoalId(null);
      setActionState({ kind: "ready" });
    }
  }

  const mode: SourceMode = modeOverride ?? (goals.length === 0 ? "marathon" : "existing");

  const selectedGoal = useMemo(() => {
    if (selectedGoalOverride && goals.some((g) => g.goal_id === selectedGoalOverride)) {
      return selectedGoalOverride;
    }
    if (initialGoalId && goals.some((g) => g.goal_id === initialGoalId)) {
      return initialGoalId;
    }
    return goals[0]?.goal_id ?? "";
  }, [goals, initialGoalId, selectedGoalOverride]);

  const state: DialogState =
    actionState.kind !== "ready"
      ? actionState
      : goalsQuery.error
        ? { kind: "goals-error", message: goalsQuery.error }
        : goalsQuery.loading && goalsQuery.goals.length === 0
          ? { kind: "loading-goals" }
          : { kind: "ready" };

  const selected = useMemo(
    () => goals.find((goal) => goal.goal_id === selectedGoal) ?? null,
    [goals, selectedGoal],
  );

  const planRequest = (goalId: string) => ({
    goal_id: goalId,
    rest_days: restDays,
    preferred_days_off: preferredDaysOff,
    long_run_day: longRunDay,
  });

  const toggleDayOff = (day: number) => {
    setPreferredDaysOff((current) => {
      const next = current.includes(day)
        ? current.filter((value) => value !== day)
        : [...current, day];
      if (!current.includes(day)) {
        if (longRunDay === day) setLongRunDay(null);
        if (next.length > restDays) setRestDays(Math.min(6, next.length));
      }
      return next;
    });
    setPreview(null);
  };

  const handleLongRunDayChange = (day: number | null) => {
    setLongRunDay(day);
    if (day != null) {
      setPreferredDaysOff((current) => current.filter((value) => value !== day));
    }
    setPreview(null);
  };

  const ensureGoalIdForPlan = async (): Promise<string | null> => {
    if (mode === "existing") return selectedGoal || null;
    if (createdGoalId) return createdGoalId;
    if (!marathonDraft.event || !marathonDraft.raceDate) return null;
    const title = marathonDraft.edition
      ? `${marathonDraft.edition.year} ${marathonDraft.event.name_zh}`
      : marathonDraft.event.name_zh;
    const created = await createGoal({
      type: "event",
      title,
      target_value: null,
      current_value: 0,
      unit: null,
      start_date: null,
      sport_key: "run",
      is_primary: goals.length === 0,
      baseline_value: null,
      direction: "increase",
      target_date: marathonDraft.raceDate,
      race_distance_m: DISTANCE_CATEGORY_METERS[marathonDraft.distance],
      race_target_time_s: marathonDraftTargetSeconds(marathonDraft),
      marathon_event_key: marathonDraft.event.event_key,
      marathon_edition_id: marathonDraft.edition?.edition_id ?? null,
      status: "active",
    });
    setCreatedGoalId(created.goal_id);
    setSelectedGoal(created.goal_id);
    await goalsQuery.refresh();
    return created.goal_id;
  };

  const handlePreview = async () => {
    setActionState({ kind: "previewing" });
    try {
      const goalId = await ensureGoalIdForPlan();
      if (!goalId) {
        setActionState({ kind: "preview-error", message: "请先选择一场赛事并确认比赛日期" });
        return;
      }
      const result = await apiFetch<GeneratePreview>("/plan/generate", {
        method: "POST",
        params: { dry_run: "true" },
        body: JSON.stringify(planRequest(goalId)),
      });
      setPreview(result);
      setActionState({ kind: "ready" });
    } catch (caught) {
      const message = apiErrorMessage(caught);
      setActionState({ kind: "preview-error", message });
      toast("预览失败", "error");
    }
  };

  const handleGenerate = async () => {
    const goalId = mode === "marathon" ? createdGoalId : selectedGoal;
    if (!goalId || !preview) return;
    setActionState({ kind: "generating" });
    try {
      const result = await apiFetch<GeneratePreview>("/plan/generate", {
        method: "POST",
        body: JSON.stringify(planRequest(goalId)),
      });
      await onGenerated();
      toast(`已生成 ${result.events_created} 个训练`, "success");
      onClose();
    } catch (caught) {
      setActionState({ kind: "preview-error", message: apiErrorMessage(caught) });
      toast("生成失败", "error");
    }
  };

  const busy = state.kind === "previewing" || state.kind === "generating";
  const canPreview =
    mode === "existing"
      ? Boolean(selectedGoal)
      : Boolean(marathonDraft.event && marathonDraft.raceDate);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !busy) onClose(); }}>
      <DialogContent className={preview ? "sm:max-w-3xl" : "sm:max-w-lg"} mobileSheet>
        <DialogHeader>
          <DialogTitle>初始化备赛训练计划</DialogTitle>
          <DialogDescription>
            选择已有目标或明确马拉松赛事，预览确认后写入日程
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border-default bg-surface-overlay/30 p-1">
            {([
              ["existing", "从已有目标"],
              ["marathon", "选择马拉松赛事"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={mode === key}
                onClick={() => {
                  setModeOverride(key);
                  setPreview(null);
                  setActionState({ kind: "ready" });
                }}
                className={`min-h-9 rounded-lg text-caption1 font-medium transition-colors ${
                  mode === key
                    ? "bg-surface-card text-text-primary shadow-sm"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className={preview ? "grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] md:items-start" : "flex flex-col gap-5"}>
            <div className="flex flex-col gap-5">
              {mode === "marathon" ? (
                <PlanMarathonQuickSetup
                  draft={marathonDraft}
                  onChange={(next) => {
                    setMarathonDraft(next);
                    setCreatedGoalId(null);
                    setPreview(null);
                    setActionState({ kind: "ready" });
                  }}
                />
              ) : state.kind === "goals-error" ? (
                <PlanStatusPanel title="目标加载失败" body={state.message} tone="error" />
              ) : state.kind === "loading-goals" ? (
                <PlanStatusPanel title="正在加载目标" body="读取日期与距离齐全的进行中比赛目标。" />
              ) : goals.length === 0 ? (
                <PlanStatusPanel
                  title="没有资料完整的比赛目标"
                  body="可切换到「选择马拉松赛事」直接选赛建计划，或先前往目标页创建。"
                  action={<Link href="/goals" className="font-medium text-accent-strong hover:underline">前往目标</Link>}
                />
              ) : (
                <PlanGoalPicker
                  goals={goals}
                  selectedGoal={selectedGoal}
                  selected={selected}
                  onSelect={(value) => {
                    setSelectedGoal(value);
                    setPreview(null);
                    setActionState({ kind: "ready" });
                  }}
                />
              )}

              {(mode === "marathon" ? Boolean(marathonDraft.event) : goals.length > 0) && (
                <PlanGenerationSettings
                  restDays={restDays}
                  preferredDaysOff={preferredDaysOff}
                  longRunDay={longRunDay}
                  onRestDaysChange={(value) => { setRestDays(value); setPreview(null); }}
                  onToggleDayOff={toggleDayOff}
                  onLongRunDayChange={handleLongRunDayChange}
                />
              )}

              {state.kind === "preview-error" && (
                <PlanStatusPanel title="操作未完成" body={state.message} tone="error" />
              )}
            </div>

            {preview && <PlanPreview preview={preview} />}
          </div>

          <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 flex flex-col-reverse gap-2 border-t border-border-default bg-surface-card px-6 py-4 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={onClose} disabled={busy}>取消</Button>
            <Button
              onClick={preview ? handleGenerate : handlePreview}
              disabled={!canPreview || busy || state.kind === "loading-goals" || state.kind === "goals-error"}
            >
              {state.kind === "previewing"
                ? "正在预览…"
                : state.kind === "generating"
                  ? "正在生成…"
                  : preview
                    ? "确认生成"
                    : "预览计划"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
