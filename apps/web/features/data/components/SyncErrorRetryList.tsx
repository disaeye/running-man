"use client";

import { useState } from "react";
import { useSWRConfig } from "swr";
import { Button } from "@shared/ui/button";
import { useToast } from "@shared/ui/Toast";
import { callOrvalValidated } from "@shared/api/orval-adapter";
import { retrySyncJobApiV1IntegrationsSourceJobsJobIdRetryPost } from "@shared/api/generated/clients";
import * as Generated from "@shared/api/generated/model";
import { apiErrorMessage } from "@shared/lib/api";
import { invalidateDataCards } from "@features/data/lib/invalidate-after-sync";
import type { IntegrationSource } from "@features/data/hooks/useIntegrations";

export interface SyncErrorItem {
  activity_id?: string;
  activityId?: string;
  message?: string;
  /** The phase that failed; an older job without it is retried as a stream failure. */
  kind?: string | null;
}

type RetryKind = "streams" | "intervals" | "weather";

const KIND_LABEL: Record<RetryKind, string> = {
  streams: "流数据",
  intervals: "区间",
  weather: "天气",
};

function retryKindOf(item: SyncErrorItem): RetryKind {
  return item.kind === "intervals" || item.kind === "weather" ? item.kind : "streams";
}

interface SyncErrorRetryListProps {
  errors: SyncErrorItem[];
  source: IntegrationSource;
  /** The job whose failures these are; empty disables retry when a record predates job ids. */
  jobId: string;
}

/**
 * One retry button per failed item, and each one retries only that item in the
 * phase that failed: a weather lookup is not retried as a stream download.
 */
export function SyncErrorRetryList({ errors, source, jobId }: SyncErrorRetryListProps) {
  const { mutate } = useSWRConfig();
  const { toast } = useToast();
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [fixedIds, setFixedIds] = useState<Set<string>>(() => new Set());

  if (errors.length === 0) return null;

  const handleRetry = async (item: SyncErrorItem, activityId: string, kind: RetryKind) => {
    setRetryingId(activityId);
    try {
      const outcome = await callOrvalValidated(
        (f) =>
          retrySyncJobApiV1IntegrationsSourceJobsJobIdRetryPost(
            source,
            jobId,
            { kind, activity_id: activityId },
            {},
            f,
          ),
        Generated.SyncJobRetryResponse,
      );
      await invalidateDataCards(mutate);
      if (outcome.failed > 0) {
        // Still failing: leave it retryable instead of marking it done.
        toast(`活动 ${activityId} 的${KIND_LABEL[kind]}重试后仍有 ${outcome.failed} 项失败`, "error");
        return;
      }
      setFixedIds((prev) => new Set(prev).add(activityId));
      toast(`活动 ${activityId} 的${KIND_LABEL[kind]}已重试（成功 ${outcome.retried}）`, "success");
    } catch (err) {
      toast(`${KIND_LABEL[kind]}重试失败: ${apiErrorMessage(err, "重试失败")}`, "error");
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-2">
      <h4 className="text-subheadline font-semibold text-text-primary">
        失败活动项（按失败阶段单条重试）
      </h4>
      <div className="space-y-2 max-h-56 overflow-y-auto">
        {errors.map((item, idx) => {
          const actId = item.activity_id ?? item.activityId ?? `error-${idx}`;
          const kind = retryKindOf(item);
          const isFixed = fixedIds.has(actId);
          const isBusy = retryingId === actId;

          return (
            <div
              key={actId}
              className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border-default bg-surface-sunken/60 text-caption1"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-medium text-text-primary truncate">
                    {actId}
                  </span>
                  <span className="text-caption1 rounded-lg bg-surface-sunken px-1.5 py-0.5 text-text-muted">
                    {KIND_LABEL[kind]}
                  </span>
                  {isFixed && (
                    <span className="text-caption1 rounded-lg bg-success/15 px-1.5 py-0.5 font-medium text-success">
                      已重试
                    </span>
                  )}
                </div>
                {item.message && (
                  <p className="text-caption1 text-error truncate mt-0.5">
                    {item.message}
                  </p>
                )}
              </div>
              <Button
                size="xs"
                variant={isFixed ? "outline" : "secondary"}
                disabled={isFixed || isBusy || !jobId}
                onClick={() => handleRetry(item, actId, kind)}
              >
                {isBusy ? "重试中…" : isFixed ? "已完成" : `重试${KIND_LABEL[kind]}`}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
