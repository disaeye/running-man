"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { DraftRuleIssue, HitlDraftCardPayload, PlanDraftStatus } from "@features/agent/types";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";

interface RemoteDraftSnapshot {
  readonly draft_id: string;
  readonly status: PlanDraftStatus;
  readonly revision_id?: string | null;
  readonly resolution_reason?: string | null;
  readonly warnings?: ReadonlyArray<DraftRuleIssue>;
  readonly violations?: ReadonlyArray<DraftRuleIssue>;
}

interface DraftMutationResponse {
  readonly draft: RemoteDraftSnapshot;
}

const STATUS_BADGE: Record<PlanDraftStatus, { readonly label: string; readonly variant: BadgeVariant }> = {
  pending: { label: "待确认", variant: "warning" },
  committing: { label: "确认提交中", variant: "current" },
  applied: { label: "已应用到课表", variant: "success" },
  rejected: { label: "已拒绝", variant: "neutral" },
  expired: { label: "已失效", variant: "error" },
};

const SCOPE_LABELS: Record<string, string> = {
  daily_adjust: "单日课表微调",
  weekly_replan: "本周课表重排",
  macro_cycle: "周期计划调整",
};

const REASON_LABELS: Record<string, string> = {
  USER_REJECTED: "已由你手动拒绝，未修改线上课表",
  TTL_EXPIRED: "草案确认窗口已过期",
  DEADLINE_EXPIRED: "提交确认超时，草案已自动失效",
  plan_manually_changed: "线上课表已发生其他变更，本草案已自动失效",
  plan_adjustment_applied: "已有其他调整应用，本草案已自动失效",
};

function formatDeadline(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function isTerminalStatus(status: PlanDraftStatus): boolean {
  return status === "applied" || status === "rejected" || status === "expired";
}

export function HitlDraftCard({ draft }: { readonly draft: HitlDraftCardPayload }) {
  const [override, setOverride] = useState<RemoteDraftSnapshot | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const resolutionIdsRef = useRef<Map<string, string>>(new Map());

  const activeOverride = override?.draft_id === draft.draft_id ? override : null;
  const status: PlanDraftStatus = isTerminalStatus(draft.status)
    ? draft.status
    : (activeOverride?.status ?? draft.status);
  const revisionId = activeOverride?.revision_id ?? draft.revision_id ?? null;
  const resolutionReason = activeOverride?.resolution_reason ?? draft.resolution_reason ?? null;
  const warnings = activeOverride?.warnings ?? draft.warnings;
  const violations = activeOverride?.violations ?? draft.violations ?? [];

  useEffect(() => {
    if (status !== "committing") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const pollOnce = async () => {
      attempts += 1;
      try {
        const res = await apiFetch<DraftMutationResponse>(`/agent/drafts/${encodeURIComponent(draft.draft_id)}`);
        if (!active) return;
        setOverride(res.draft);
        if (!isTerminalStatus(res.draft.status) && attempts < 10) {
          timer = setTimeout(() => { void pollOnce(); }, 2000);
        }
      } catch {
        if (active && attempts < 10) timer = setTimeout(() => { void pollOnce(); }, 2000);
      }
    };

    timer = setTimeout(() => { void pollOnce(); }, 2000);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [draft.draft_id, status]);

  const handleConfirm = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    let resolutionId = resolutionIdsRef.current.get(draft.draft_id);
    if (!resolutionId) {
      resolutionId = crypto.randomUUID();
      resolutionIdsRef.current.set(draft.draft_id, resolutionId);
    }
    try {
      const res = await apiFetch<DraftMutationResponse>(`/agent/drafts/${encodeURIComponent(draft.draft_id)}/confirm`, {
        method: "POST",
        body: JSON.stringify({
          resolution_id: resolutionId,
          payload_sha256: draft.payload_sha256,
        }),
      });
      setOverride(res.draft);
    } catch (err) {
      setErrorMsg(apiErrorMessage(err, "确认提交失败，可点击重试"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<DraftMutationResponse>(`/agent/drafts/${encodeURIComponent(draft.draft_id)}/reject`, {
        method: "POST",
      });
      setOverride(res.draft);
    } catch (err) {
      setErrorMsg(apiErrorMessage(err, "拒绝草案失败，请稍后重试"));
    } finally {
      setSubmitting(false);
    }
  };

  const badge = STATUS_BADGE[status];
  const scopeLabel = SCOPE_LABELS[draft.scope] ?? draft.scope;
  const terminal = isTerminalStatus(status);

  return (
    <div className="space-y-3 rounded-lg bg-surface-card p-3 text-caption1 text-text-secondary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={badge.variant} dot>{badge.label}</Badge>
          <span className="text-caption1 font-medium text-text-muted">{scopeLabel}</span>
        </div>
        <span className="text-caption1 text-text-muted">有效期至 {formatDeadline(draft.expires_at)}</span>
      </div>

      {draft.diff_summary.length > 0 ? (
        <ul className="space-y-1 text-text-primary">
          {draft.diff_summary.map((line, idx) => (
            <li key={`${idx}-${line.slice(0, 16)}`} className="flex items-start gap-1.5">
              <span aria-hidden className="mt-1 size-1.5 shrink-0 rounded-full bg-accent-strong" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {draft.rationale ? <p className="text-caption1 text-text-muted">依据：{draft.rationale}</p> : null}

      {warnings.length > 0 ? (
        <ul className="space-y-1 rounded-lg border border-domain-warm/30 bg-tint-warm px-2.5 py-2 text-domain-warm">
          {warnings.map((w, idx) => (
            <li key={`${w.code}-${idx}`}>提示：{w.message}</li>
          ))}
        </ul>
      ) : null}

      {draft.notes && draft.notes.length > 0 ? (
        <ul className="space-y-1 text-caption1 text-text-muted">
          {draft.notes.map((n, idx) => <li key={`${idx}-${n.slice(0, 12)}`}>· {n}</li>)}
        </ul>
      ) : null}

      {violations.length > 0 ? (
        <ul className="space-y-1 rounded-lg border border-error/30 bg-error/10 px-2.5 py-2 text-error">
          {violations.map((v, idx) => (
            <li key={`${v.code}-${idx}`}>冲突：{v.message}</li>
          ))}
        </ul>
      ) : null}

      {terminal && resolutionReason ? (
        <p className="text-caption1 text-text-muted">
          状态说明：{REASON_LABELS[resolutionReason] ?? resolutionReason}
          {revisionId ? `（修订 ${revisionId.slice(0, 8)}）` : ""}
        </p>
      ) : null}

      {errorMsg ? <p role="alert" className="text-caption1 text-error">{errorMsg}</p> : null}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {!terminal ? (
          <>
            <Button type="button" size="sm" disabled={submitting} onClick={() => void handleConfirm()}>
              {submitting ? "提交中..." : status === "committing" || errorMsg ? "重试确认" : "确认应用到课表"}
            </Button>
            {status === "pending" ? (
              <Button type="button" size="sm" variant="outline" disabled={submitting} onClick={() => void handleReject()}>
                拒绝草案
              </Button>
            ) : null}
          </>
        ) : null}
        {status === "applied" ? (
          <Link
            href="/plan"
            className="focus-ring inline-flex min-h-11 items-center rounded-lg border border-border-default px-3 text-caption1 font-medium text-accent-strong hover:bg-surface-overlay lg:min-h-10"
          >
            查看已更新课表
          </Link>
        ) : null}
      </div>
    </div>
  );
}
