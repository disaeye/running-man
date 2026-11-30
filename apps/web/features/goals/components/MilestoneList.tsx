"use client";

import { useState } from "react";
import { Check, Circle, Flag, Pencil, Plus } from "lucide-react";
import { Button } from "@shared/ui/button";
import { formatDate } from "@shared/lib/format";
import type { Milestone } from "@shared/types/goals";
import type { MilestoneDraft } from "@features/goals/hooks/useGoals";
import { MilestoneEditor } from "@features/goals/components/MilestoneEditor";

interface MilestoneListProps {
  milestones: Milestone[];
  goalId: string;
  onToggle: (milestoneId: string) => Promise<void>;
  onSave: (milestoneId: string | null, draft: MilestoneDraft) => Promise<void>;
  goalUnit?: string | null;
}

export function MilestoneList({
  milestones,
  goalId,
  onToggle,
  onSave,
  goalUnit,
}: MilestoneListProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (milestoneId: string | null, draft: MilestoneDraft) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(milestoneId, draft);
      setEditingId(null);
      setCreating(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存里程碑失败");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (milestoneId: string) => {
    setSaving(true);
    setError(null);
    try {
      await onToggle(milestoneId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "更新里程碑状态失败");
    } finally {
      setSaving(false);
    }
  };

  const ordered = [...milestones].sort((left, right) => {
    if (left.achieved !== right.achieved) return left.achieved ? 1 : -1;
    const leftDate = left.target_date ?? "9999-12-31";
    const rightDate = right.target_date ?? "9999-12-31";
    return leftDate.localeCompare(rightDate);
  });

  return (
    <div className="flex h-full flex-col">
      {ordered.length === 0 && !creating ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border-default bg-surface-overlay/45 px-4 py-6 text-center">
          <Flag className="mb-2 size-5 text-domain-warm" aria-hidden="true" />
          <p className="text-subheadline font-medium text-text-primary">还没有里程碑</p>
          <p className="mt-1 max-w-[24ch] text-caption1 text-text-muted">
            添加阶段测试赛、周跑量节点或配速检验目标，跟踪备赛进程。
          </p>
          <Button
            variant="secondary"
            size="sm"
            disabled={saving}
            className="mt-3"
            onClick={() => { setCreating(true); setEditingId(null); setError(null); }}
          >
            <Plus aria-hidden="true" className="size-4" />添加
          </Button>
        </div>
      ) : (
        <div className="mb-3 flex items-center justify-end">
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => { setCreating(true); setEditingId(null); setError(null); }}>
            <Plus aria-hidden="true" className="size-4" />添加
          </Button>
        </div>
      )}
      {error ? <p role="alert" className="mb-2 text-caption1 text-error">{error}</p> : null}
      {creating ? (
        <MilestoneEditor
          goalId={goalId}
          initial={null}
          goalUnit={goalUnit}
          saving={saving}
          onCancel={() => setCreating(false)}
          onSave={(draft) => save(null, draft)}
        />
      ) : null}
      {ordered.length > 0 ? (
        <ul className="flex flex-col">
          {ordered.map((milestone) => (
            <MilestoneRow
              key={milestone.milestone_id}
              milestone={milestone}
              goalId={goalId}
              goalUnit={goalUnit}
              saving={saving}
              editing={editingId === milestone.milestone_id}
              onToggle={() => toggle(milestone.milestone_id)}
              onEdit={() => {
                setCreating(false);
                setEditingId(milestone.milestone_id);
                setError(null);
              }}
              onCancelEdit={() => setEditingId(null)}
              onSaveEdit={(draft) => save(milestone.milestone_id, draft)}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function MilestoneRow({
  milestone,
  goalId,
  goalUnit,
  saving,
  editing,
  onToggle,
  onEdit,
  onCancelEdit,
  onSaveEdit,
}: {
  milestone: Milestone;
  goalId: string;
  goalUnit?: string | null;
  saving: boolean;
  editing: boolean;
  onToggle: () => Promise<void>;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (draft: MilestoneDraft) => Promise<void>;
}) {
  if (editing) {
    return (
      <li>
        <MilestoneEditor
          goalId={goalId}
          initial={milestone}
          goalUnit={goalUnit}
          saving={saving}
          onCancel={onCancelEdit}
          onSave={onSaveEdit}
        />
      </li>
    );
  }

  const displayUnit = milestone.unit || goalUnit;
  return (
    <li className="flex items-center gap-3 border-b border-border-subtle py-3 last:border-b-0">
      <button
        type="button"
        onClick={() => void onToggle()}
        disabled={saving}
        aria-label={milestone.achieved ? `取消完成${milestone.title}` : `标记完成${milestone.title}`}
        className="focus-ring tactile flex size-11 shrink-0 items-center justify-center rounded-full"
      >
        {milestone.achieved ? (
          <Check aria-hidden="true" className="check-pop size-5 text-success" />
        ) : (
          <Circle aria-hidden="true" className="size-5 text-text-muted" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <span className="block truncate text-subheadline text-text-primary">{milestone.title}</span>
        {milestone.result_text || milestone.achieved_at ? (
          <span className="block truncate text-caption1 text-text-muted">
            {[
              milestone.result_text,
              milestone.achieved_at ? `达成于 ${formatDate(milestone.achieved_at)}` : null,
            ].filter(Boolean).join(" · ")}
          </span>
        ) : null}
      </div>
      <span className="w-16 shrink-0 text-right font-mono text-caption1 tabular-nums text-text-secondary">
        {milestone.target_value != null ? `${milestone.target_value}${displayUnit ? ` ${displayUnit}` : ""}` : ""}
      </span>
      <span className="w-20 shrink-0 text-right font-mono text-caption1 tabular-nums text-text-muted">
        {milestone.target_date ? formatDate(milestone.target_date) : ""}
      </span>
      <Button variant="ghost" size="icon" aria-label={`编辑${milestone.title}`} onClick={onEdit}>
        <Pencil aria-hidden="true" className="size-4" />
      </Button>
    </li>
  );
}
