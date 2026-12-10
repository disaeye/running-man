import type pg from "pg";
import {
  expirePendingDrafts,
  getPlanDraft,
  listStaleCommittingDrafts,
  resolvePlanDraft,
} from "../store/plan-drafts.js";
import type { PgJobQueue } from "../store/queue.js";
import { isAccountDeleted } from "../store/tombstone.js";
import type { PlanDraftRecord } from "../store/types.js";
import type { PlanCommitClient, RemoteResolutionReceipt } from "./plan-commit-client.js";

export interface HitlReconcileOutcome {
  readonly action: "noop" | "deleted" | "resolved" | "settled" | "pending";
  readonly status?: string;
}

async function applyReceiptToDraft(
  pool: pg.Pool,
  draft: PlanDraftRecord,
  receipt: RemoteResolutionReceipt,
): Promise<void> {
  const nextStatus = receipt.status === "applied" ? "applied" : "expired";
  await resolvePlanDraft(pool, {
    athleteId: draft.athlete_id,
    draftId: draft.id,
    resolutionId: draft.resolution_id,
    nextStatus,
    revisionId: receipt.revision_id ?? null,
    reason: receipt.reason_code ?? receipt.message ?? null,
    ...(receipt.warnings ? { warnings: receipt.warnings } : {}),
    ...(receipt.violations ? { violations: receipt.violations } : {}),
  });
}

async function settleIfPastDeadline(
  deps: { readonly pool: pg.Pool; readonly planClient: PlanCommitClient; readonly jobQueue?: PgJobQueue },
  draft: PlanDraftRecord,
): Promise<HitlReconcileOutcome> {
  if (!draft.commit_deadline || !draft.resolution_id) return { action: "pending" };
  const deadlineMs = Date.parse(draft.commit_deadline);
  if (Number.isFinite(deadlineMs) && Date.now() >= deadlineMs) {
    const settled = await deps.planClient.settleDeadline({
      athleteId: draft.athlete_id,
      draftId: draft.id,
      resolutionId: draft.resolution_id,
      commitDeadline: draft.commit_deadline,
      goalId: draft.goal_id,
      payloadSha256: draft.payload_sha256,
    });
    if (settled.status === "applied" || settled.status === "not_applied") {
      await applyReceiptToDraft(deps.pool, draft, settled);
      return { action: "settled", status: settled.status };
    }
  }
  if (deps.jobQueue) {
    const nextRun = new Date(Math.min(Date.now() + 10_000, Math.max(Date.now() + 2000, deadlineMs + 1000)));
    await deps.jobQueue.enqueue(
      "hitl-reconciler",
      { draft_id: draft.id, athlete_id: draft.athlete_id },
      { athleteId: draft.athlete_id, runAfter: nextRun },
    ).catch(() => undefined);
  }
  return { action: "pending" };
}

export async function reconcileCommittingDraft(
  deps: { readonly pool: pg.Pool; readonly planClient: PlanCommitClient; readonly jobQueue?: PgJobQueue },
  input: { readonly athleteId: string; readonly draftId: string },
): Promise<HitlReconcileOutcome> {
  if (await isAccountDeleted(deps.pool, input.athleteId)) return { action: "deleted" };
  const draft = await getPlanDraft(deps.pool, input.athleteId, input.draftId);
  if (!draft || draft.status !== "committing") return { action: "noop" };

  const receipt = await deps.planClient.fetchReceipt(draft.athlete_id, draft.id);
  if (receipt.status === "applied" || receipt.status === "not_applied") {
    await applyReceiptToDraft(deps.pool, draft, receipt);
    return { action: "resolved", status: receipt.status };
  }
  return settleIfPastDeadline(deps, draft);
}

export async function runHitlReconciliationSweep(deps: {
  readonly pool: pg.Pool;
  readonly planClient: PlanCommitClient;
  readonly jobQueue?: PgJobQueue;
}): Promise<{ readonly expiredPending: number; readonly checkedCommitting: number; readonly settled: number }> {
  const expiredPending = await expirePendingDrafts(deps.pool);
  const stale = await listStaleCommittingDrafts(deps.pool, 25);
  let settled = 0;
  for (const draft of stale) {
    const res = await reconcileCommittingDraft(deps, { athleteId: draft.athlete_id, draftId: draft.id });
    if (res.action === "resolved" || res.action === "settled") settled += 1;
  }
  return { expiredPending, checkedCommitting: stale.length, settled };
}
