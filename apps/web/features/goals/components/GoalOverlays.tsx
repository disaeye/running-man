"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { DialogSkeleton } from "@shared/ui/DialogSkeleton";
import type { GoalFormData } from "@features/goals/components/GoalForm";
import type { Goal } from "@shared/types/goals";

const GoalManageSheet = dynamic(
  () => import("@features/goals/components/GoalManageSheet").then((m) => m.GoalManageSheet),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const GoalForm = dynamic(
  () => import("@features/goals/components/GoalForm").then((m) => m.GoalForm),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const GoalAbandonDialog = dynamic(
  () => import("@features/goals/components/GoalAbandonDialog").then((m) => m.GoalAbandonDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const PlanGenerateDialog = dynamic(
  () => import("@features/plan/components/PlanGenerateDialog").then((m) => m.PlanGenerateDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);

interface GoalOverlaysProps {
  readonly manageOpen: boolean;
  readonly sortedGoals: readonly Goal[];
  readonly selectedGoalId: string | null;
  readonly onManageOpenChange: (open: boolean) => void;
  readonly onSelectGoal: (id: string) => void;
  readonly onEditGoal: (goal: Goal) => void;
  readonly onAbandonGoal: (goal: Goal) => void;
  readonly formOpen: boolean;
  readonly editingGoal: Goal | null;
  readonly initialPreset: Partial<GoalFormData> | null;
  readonly submitting: boolean;
  readonly submitError: string | null;
  readonly onCloseForm: () => void;
  readonly onSubmitForm: (data: GoalFormData) => Promise<void>;
  readonly abandoningGoal: Goal | null;
  readonly abandoning: boolean;
  readonly abandonError: string | null;
  readonly onCancelAbandon: () => void;
  readonly onConfirmAbandon: () => void;
  readonly generateOpen: boolean;
  readonly onCloseGenerate: () => void;
  readonly onGenerated: () => void;
}

export function GoalOverlays(props: GoalOverlaysProps) {
  const [manageMounted, setManageMounted] = useState(props.manageOpen);
  const [formMounted, setFormMounted] = useState(props.formOpen);
  const [abandonMounted, setAbandonMounted] = useState(props.abandoningGoal != null);
  const [generateMounted, setGenerateMounted] = useState(props.generateOpen);

  if (props.manageOpen && !manageMounted) setManageMounted(true);
  if (props.formOpen && !formMounted) setFormMounted(true);
  if (props.abandoningGoal != null && !abandonMounted) setAbandonMounted(true);
  if (props.generateOpen && !generateMounted) setGenerateMounted(true);

  return (
    <>
      {manageMounted ? (
        <GoalManageSheet
          open={props.manageOpen}
          goals={props.sortedGoals}
          selectedId={props.selectedGoalId}
          onOpenChange={props.onManageOpenChange}
          onSelect={props.onSelectGoal}
          onEdit={props.onEditGoal}
          onAbandon={props.onAbandonGoal}
        />
      ) : null}
      {formMounted ? (
        <GoalForm
          open={props.formOpen}
          onClose={props.onCloseForm}
          onSubmit={props.onSubmitForm}
          editingGoal={props.editingGoal}
          initialPreset={props.initialPreset}
          submitting={props.submitting}
          submitError={props.submitError}
        />
      ) : null}
      {abandonMounted ? (
        <GoalAbandonDialog
          open={props.abandoningGoal != null}
          goalTitle={props.abandoningGoal?.title ?? ""}
          abandoning={props.abandoning}
          error={props.abandonError}
          onCancel={props.onCancelAbandon}
          onConfirm={props.onConfirmAbandon}
        />
      ) : null}
      {generateMounted ? (
        <PlanGenerateDialog
          open={props.generateOpen}
          onClose={props.onCloseGenerate}
          onGenerated={props.onGenerated}
          initialGoalId={props.selectedGoalId ?? undefined}
        />
      ) : null}
    </>
  );
}
