"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { Award, Calendar, ListFilter, Sparkles, Target } from "lucide-react";
import { Page } from "@shared/ui/PageHeader";
import { PageCard } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { useToast } from "@shared/ui/Toast";
import { apiErrorMessage } from "@shared/lib/api";
import {
  invalidateGoalDependents,
  invalidatePlanDependents,
} from "@features/data/lib/invalidate-after-sync";
import {
  useGoals,
  createGoal,
  updateGoal,
  deleteGoal,
} from "@features/goals/hooks/useGoals";
import type { GoalFormData } from "@features/goals/components/GoalForm";
import { GoalSelector } from "@features/goals/components/GoalSelector";
import { GoalOverlays } from "@features/goals/components/GoalOverlays";
import { GoalDetailArea } from "@features/goals/components/GoalDetailArea";
import { GoalsPageSkeleton } from "@features/goals/components/GoalsPageSkeleton";
import type { Goal } from "@shared/types/goals";

export default function GoalsPage() {
  const { goals: rawGoals, loading, error, refresh } = useGoals();
  const goals = rawGoals;
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/");
  };
  const [formOpen, setFormOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [initialPreset, setInitialPreset] = useState<Partial<GoalFormData> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [abandoningGoal, setAbandoningGoal] = useState<Goal | null>(null);
  const [abandoning, setAbandoning] = useState(false);
  const [abandonError, setAbandonError] = useState<string | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const sorted = [...goals].sort((left, right) => {
    if (left.is_primary !== right.is_primary) return left.is_primary ? -1 : 1;
    if (left.status !== right.status) return left.status === "active" ? -1 : 1;
    return (right.target_date ?? "").localeCompare(left.target_date ?? "");
  });
  const detailGoal = sorted.find((goal) => goal.goal_id === selectedId) ?? sorted[0] ?? null;

  const openCreate = () => {
    setEditingGoal(null);
    setInitialPreset(null);
    setSubmitError(null);
    setFormOpen(true);
  };
  const openPreset = (preset: Partial<GoalFormData>) => {
    setEditingGoal(null);
    setInitialPreset(preset);
    setSubmitError(null);
    setFormOpen(true);
  };
  const openEdit = (goal: Goal) => {
    setEditingGoal(goal);
    setInitialPreset(null);
    setSubmitError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (data: GoalFormData) => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (editingGoal) {
        await updateGoal(editingGoal.goal_id, data);
      } else {
        const created = await createGoal(data);
        setSelectedId(created.goal_id);
      }
      setFormOpen(false);
      setEditingGoal(null);
      await invalidateGoalDependents(mutate, editingGoal?.goal_id ?? null);
      await refresh();
      toast(editingGoal ? "目标已更新" : "目标已创建", "success");
    } catch (cause) {
      setSubmitError(apiErrorMessage(cause, "保存目标失败，请重试。"));
    } finally {
      setSubmitting(false);
    }
  };

  const { toast } = useToast();

  const confirmAbandon = async () => {
    if (!abandoningGoal) return;
    const goal = abandoningGoal;
    setAbandoning(true);
    setAbandonError(null);
    try {
      await deleteGoal(goal.goal_id);
      if (selectedId === goal.goal_id) setSelectedId(null);
      setAbandoningGoal(null);
      await invalidateGoalDependents(mutate, goal.goal_id);
      await refresh();
      toast(`目标「${goal.title}」已移除，历史记录保留`, "info");
    } catch (cause) {
      setAbandonError(apiErrorMessage(cause, `目标「${goal.title}」移除失败，请重试。`));
    } finally {
      setAbandoning(false);
    }
  };

  return (
    <Page
      title="目标"
      back
      onBack={handleBack}
      right={
        <div className="flex items-center gap-1.5 sm:gap-2">
          <Button asChild type="button" variant="outline" size="sm" className="rounded-full">
            <Link href="/passport">
              <Award className="size-3.5 text-accent-strong" aria-hidden="true" />
              <span className="hidden sm:inline">马拉松护照</span>
            </Link>
          </Button>
          <Button asChild type="button" variant="outline" size="sm" className="rounded-full">
            <Link href="/training">
              <Calendar className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">训练课表</span>
            </Link>
          </Button>
          <Button asChild type="button" variant="outline" size="sm" className="rounded-full">
            <Link href={`/agent?ask=${encodeURIComponent("请结合我当前体能和目标，评估备赛进度并给出建议")}`}>
              <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
              <span className="hidden sm:inline">问教练</span>
            </Link>
          </Button>
          {goals.length > 0 ? (
            <Button type="button" size="sm" className="rounded-full" onClick={openCreate}>创建目标</Button>
          ) : null}
        </div>
      }
    >
      {goals.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <GoalSelector
            goals={sorted}
            selectedId={detailGoal?.goal_id ?? null}
            onSelect={(id) => setSelectedId(id)}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setManageOpen(true)}
            className="shrink-0 text-caption1 text-text-secondary"
          >
            <ListFilter className="size-3.5" aria-hidden />
            管理全部 ({sorted.length})
          </Button>
        </div>
      ) : null}

      {loading && rawGoals.length === 0 ? (
        <GoalsPageSkeleton />
      ) : error && rawGoals.length === 0 ? (
        <PageCard>
          <div className="py-6 text-center">
            <p role="alert" className="text-subheadline text-error">{error}</p>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mt-3 text-caption1 text-accent-strong hover:underline"
            >
              重新加载
            </button>
          </div>
        </PageCard>
      ) : detailGoal ? (
        <GoalDetailArea
          key={detailGoal.goal_id}
          goalId={detailGoal.goal_id}
          onGenerate={() => setGenerateOpen(true)}
        />
      ) : (
        <PageCard>
          <div className="py-6 text-center">
            <Target className="mx-auto size-8 text-text-muted" aria-hidden />
            <h2 className="mt-3 text-title3 font-semibold text-text-primary">还没有目标</h2>
            <p className="mt-1.5 text-subheadline text-text-secondary">
              设定赛事或训练目标，生成备赛周期与课表。
            </p>
            <div className="mt-4 flex justify-center">
              <Button type="button" size="lg" onClick={openCreate}>
                创建目标
              </Button>
            </div>
            <div className="mt-5 border-t border-border-subtle pt-4">
              <p className="text-caption1 text-text-muted">快速预设：</p>
              <div className="mt-2.5 flex flex-wrap justify-center gap-2">
                {[
                  { label: "全马破 3:30", title: "全程马拉松破 3:30", race_distance_m: 42195, race_target_time_s: 12600 },
                  { label: "半马破 1:40", title: "半程马拉松破 1:40", race_distance_m: 21097.5, race_target_time_s: 6000 },
                  { label: "10K 破 40 分", title: "10 公里破 40 分钟", race_distance_m: 10000, race_target_time_s: 2400 },
                ].map((preset) => (
                  <Button
                    key={preset.label}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      openPreset({
                        type: "event",
                        title: preset.title,
                        race_distance_m: preset.race_distance_m,
                        race_target_time_s: preset.race_target_time_s,
                        is_primary: true,
                      })
                    }
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </PageCard>
      )}

      <GoalOverlays
        manageOpen={manageOpen}
        sortedGoals={sorted}
        selectedGoalId={detailGoal?.goal_id ?? null}
        onManageOpenChange={setManageOpen}
        onSelectGoal={(id) => setSelectedId(id)}
        onEditGoal={openEdit}
        onAbandonGoal={(goal) => {
          setAbandonError(null);
          setAbandoningGoal(goal);
        }}
        formOpen={formOpen}
        editingGoal={editingGoal}
        initialPreset={initialPreset}
        submitting={submitting}
        submitError={submitError}
        onCloseForm={() => {
          setFormOpen(false);
          setEditingGoal(null);
          setInitialPreset(null);
        }}
        onSubmitForm={handleSubmit}
        abandoningGoal={abandoningGoal}
        abandoning={abandoning}
        abandonError={abandonError}
        onCancelAbandon={() => setAbandoningGoal(null)}
        onConfirmAbandon={() => void confirmAbandon()}
        generateOpen={generateOpen}
        onCloseGenerate={() => setGenerateOpen(false)}
        onGenerated={() => {
          void Promise.all([
            invalidatePlanDependents(mutate, detailGoal?.goal_id ?? null),
            refresh(),
          ]);
        }}
      />
    </Page>
  );
}
