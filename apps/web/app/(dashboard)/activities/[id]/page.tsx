"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import Link from "next/link";
import { AlertTriangle, BarChart3, ChevronRight, List, MoreHorizontal, RotateCcw, Share2, Sparkles } from "lucide-react";
import { useAgentAccess } from "@features/agent/useAgentAccess";
import { Card } from "@shared/ui/Card";
import { Page } from "@shared/ui/PageHeader";
import { DialogSkeleton } from "@shared/ui/DialogSkeleton";
import { ActivityDetailSkeleton } from "@features/activity/components/ActivityDetailSkeleton";
import { Button } from "@shared/ui/button";
import { useToast } from "@shared/ui/Toast";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { invalidateDataCards } from "@features/data/lib/invalidate-after-sync";
import { trainingReturnUrl } from "@shared/config/training-nav";
import { getSportConfig } from "@shared/config/sport-config";
import { useActivityDetail } from "@features/activity/hooks/useActivityDetail";
import { useSessionClassifications } from "@features/activity/hooks/useSessionClassifications";
import { useActivityStreams } from "@features/activity/hooks/useActivityStreams";
import { useActivityReportPrefetch } from "@features/activity/hooks/useActivityReportPrefetch";
import { groupStreams } from "@shared/types/activity";
import { computeAvailability, extractId } from "@features/activity/lib/activity-detail";
import { ActivityReport } from "@features/activity/components/ActivityReport";
import { SessionClassificationPanel } from "@features/activity/components/SessionClassificationPanel";
import { activityDisplayName, activityOriginalName } from "@features/activity/lib/activity-display-name";
import { sharedElementStyle } from "@shared/lib/shared-element";

const ShareDialog = dynamic(
  () => import("@features/activity/components/ShareDialog").then((m) => m.ShareDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const ActivityAdminSheet = dynamic(
  () => import("@features/activity/components/ActivityAdminSheet").then((m) => m.ActivityAdminSheet),
  { ssr: false, loading: () => <DialogSkeleton /> },
);

export default function ActivityDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { mutate } = useSWRConfig();
  const { toast } = useToast();
  const id = extractId(params);
  const activityQuery = useActivityDetail(id);
  const { byActivityId } = useSessionClassifications();
  const classification = byActivityId.get(id) ?? null;
  const streamsQuery = useActivityStreams(id);
  const { access } = useAgentAccess();
  const [shareOpen, setShareOpen] = useState(false);
  const [shareMounted, setShareMounted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [retryingStreams, setRetryingStreams] = useState(false);
  useActivityReportPrefetch(id);

  if (activityQuery.loading) {
    return (
      <div className="page-stack">
        <div className="space-y-2 pb-2"><div className="h-4 w-28" /><div className="h-8 w-52" /></div>
        <ActivityDetailSkeleton />
      </div>
    );
  }

  if (activityQuery.error) {
    return <DetailError message={activityQuery.error} onRetry={activityQuery.reload} />;
  }

  if (!activityQuery.data) {
    return (
      <Card padding="lg" className="text-center">
        <p className="text-subheadline text-text-secondary">未找到这条活动记录。</p>
      </Card>
    );
  }

  const activity = activityQuery.data;
  const config = getSportConfig(activity.sport);
  const availability = computeAvailability(
    activity,
    groupStreams(streamsQuery.data),
    null,
  );

  const handleBack = () => {
    const returnTo = trainingReturnUrl(searchParams.get("returnTo"));
    if (returnTo) {
      router.push(returnTo);
      return;
    }
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/training?view=log");
  };

  const canRetryStreams =
    activity.source === "intervals_icu" &&
    (!availability.hasGps || !(activity.has_hr ?? false));

  const handleRetryStreams = async () => {
    setRetryingStreams(true);
    try {
      await apiFetch(`/activities/${id}/streams/sync`, { method: "POST" });
      activityQuery.reload();
      streamsQuery.reload();
      await invalidateDataCards(mutate);
      toast("已重新拉取活动流数据", "success");
    } catch (caught) {
      toast(apiErrorMessage(caught, "拉取运动流失败"), "error");
    } finally {
      setRetryingStreams(false);
    }
  };

  return (
    <div className="content-arrival">
      <Page
        title={activityDisplayName(activity, classification)}
        titleStyle={sharedElementStyle("activity-title", activity.activity_id)}
        meta={formatTime(activity.start_time)}
        back
        onBack={handleBack}
        right={
          <div className="flex items-center gap-2">
            {access.enabled ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={`/agent?ask=${encodeURIComponent(`结合我的近期恢复情况，复盘训练「${activityDisplayName(activity, classification)}」`)}`}>
                  <Sparkles className="size-4" aria-hidden="true" />
                  智能复盘
                </Link>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setShareMounted(true);
                setShareOpen(true);
              }}
            >
              <Share2 className="size-4" aria-hidden="true" />
              分享
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="更多操作"
              onClick={() => {
                setMenuMounted(true);
                setMenuOpen(true);
              }}
              data-testid="activity-admin-menu"
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </Button>
          </div>
        }
      >
        <div data-testid="activity-detail-page" className="space-y-4">
          <ActivityReport
            activityId={id}
            classificationSlot={!config.isStrength ? <SessionClassificationPanel activityId={id} originalName={activityOriginalName(activity)} /> : null}
          />
        </div>

        {menuMounted ? (
          <ActivityAdminSheet
            open={menuOpen}
            onOpenChange={setMenuOpen}
            activityId={id}
            hasGps={availability.hasGps}
            hasHr={activity.has_hr ?? false}
            hasCadence={activity.has_cadence ?? false}
            hasWeather={activity.weather != null}
            source={activity.source || ""}
            fileType={activity.file_type || ""}
            canRetryStreams={canRetryStreams}
            retryingStreams={retryingStreams}
            onRetryStreams={() => void handleRetryStreams()}
            onFlagDone={() => {
              setMenuOpen(false);
              router.push("/training?view=log");
            }}
          />
        ) : null}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Link
            href="/analysis?tab=load"
            className="focus-ring tactile flex items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-surface-card px-4 py-3 text-caption1 font-medium text-text-secondary transition-colors hover:bg-surface-active/60 hover:text-text-primary"
          >
            <span className="flex items-center gap-2">
              <BarChart3 className="size-4 shrink-0 text-domain-sleep" aria-hidden="true" />
              <span>查看这次训练对负荷趋势的影响</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
          </Link>
          <Link
            href="/training?view=log"
            className="focus-ring tactile flex items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-surface-card px-4 py-3 text-caption1 font-medium text-text-secondary transition-colors hover:bg-surface-active/60 hover:text-text-primary"
          >
            <span className="flex items-center gap-2">
              <List className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>返回全部训练记录</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
          </Link>
        </div>

        {shareMounted ? (
          <ShareDialog activityId={id} open={shareOpen} onClose={() => setShareOpen(false)} />
        ) : null}
      </Page>
    </div>
  );
}

function formatTime(startTime: string): string {
  return new Date(startTime).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function DetailError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card padding="lg" className="text-center">
      <AlertTriangle className="mx-auto size-5 text-error" aria-hidden="true" />
      <h2 className="mt-2 text-subheadline font-medium text-error">活动详情加载失败</h2>
      <p className="mt-1 text-caption1 text-text-secondary">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="focus-ring mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-default px-4 text-caption1 font-medium text-text-primary hover:bg-surface-overlay"
      >
        <RotateCcw className="size-3.5" aria-hidden="true" />
        重新加载
      </button>
    </Card>
  );
}
