"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { RefreshCw, ShieldAlert } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { EmptyState } from "@shared/ui/EmptyState";
import { GridSpan, PageGrid } from "@shared/ui/PageGrid";
import { PageHeader } from "@shared/ui/PageHeader";
import { Skeleton } from "@shared/ui/Skeleton";
import { useAgentAccess } from "@features/agent/useAgentAccess";
import { ConsoleLoadError } from "@features/agent-console/ConsoleLoadError";
import { ConsoleSidebarCard, type ConsoleTab } from "@features/agent-console/ConsoleSidebarCard";
import { EvalsTab } from "@features/agent-console/EvalsTab";
import { JobsEventsTab } from "@features/agent-console/JobsEventsTab";
import { KnowledgeRecallPanel } from "@features/agent-console/KnowledgeRecallPanel";
import { KnowledgeTab } from "@features/agent-console/KnowledgeTab";
import { ModelsPolicyTab } from "@features/agent-console/ModelsPolicyTab";
import { OverviewTab } from "@features/agent-console/OverviewTab";
import { useAgentConsole } from "@features/agent-console/useAgentConsole";
import { useKnowledgeConsole } from "@features/agent-console/useKnowledgeConsole";

function parseTab(raw: string | null): ConsoleTab {
  if (raw === "models" || raw === "knowledge" || raw === "jobs" || raw === "evals" || raw === "overview") {
    return raw;
  }
  return "overview";
}

function ConsoleLoadingSkeleton() {
  return (
    <PageGrid aria-busy="true">
      <GridSpan span={3}>
        <PageCard>
          <div className="space-y-3">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-10 w-1/2" />
            <Skeleton variant="rectangular" height={64} />
          </div>
        </PageCard>
      </GridSpan>
      <GridSpan span={9}>
        <div className="space-y-4">
          <PageCard>
            <Skeleton variant="rectangular" height={110} />
          </PageCard>
          <PageCard>
            <Skeleton variant="rectangular" height={240} />
          </PageCard>
        </div>
      </GridSpan>
    </PageGrid>
  );
}

export function ConsoleWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { access, error: accessError, loading, refreshing: accessRefreshing, reload } = useAgentAccess();
  const isAdmin = !accessError && access.is_admin;
  const tab = parseTab(searchParams.get("tab"));
  const consoleData = useAgentConsole(isAdmin);
  const knowledgeData = useKnowledgeConsole(isAdmin);
  const tabError = tab === "knowledge" ? knowledgeData.error : consoleData.errors[tab];
  const contentTab = tabError ? null : tab;

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/me");
  };

  const handleSelectTab = (next: ConsoleTab) => {
    if (next === tab) return;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  };

  const refreshing = consoleData.refreshing || knowledgeData.refreshing;
  const handleRefresh = () => {
    void Promise.all([consoleData.refreshAll(), knowledgeData.refresh()]);
  };

  if (loading) {
    return (
      <div className="page-stack">
        <PageHeader title="智能体控制台" back onBack={handleBack} />
        <ConsoleLoadingSkeleton />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="page-stack">
        <PageHeader title="智能体控制台" back onBack={handleBack} />
        {accessError ? (
          <ConsoleLoadError error={accessError} retrying={accessRefreshing} onRetry={() => void reload().catch(() => undefined)} />
        ) : (
          <PageCard>
            <EmptyState
              variant="inline"
              icon={<ShieldAlert aria-hidden="true" />}
              title="无权访问 (403)"
              description="当前账号不在管理员允许列表中，配置与运行轨迹接口已拒绝访问。"
              action={<Button type="button" variant="outline" onClick={() => router.push("/me")}>返回个人中心</Button>}
            />
          </PageCard>
        )}
      </div>
    );
  }

  const enabled = consoleData.config?.agent_enabled ?? false;
  const capUsd = consoleData.config?.daily_cost_cap_usd ?? 3.0;
  const todayCostUsd = consoleData.overview?.todayCostUsd ?? 0;
  const activeSourceCount = knowledgeData.sources.filter((s) => s.status === "active").length;
  const failedJobOrEventCount =
    consoleData.queueRuns.filter((r) => r.status === "failed").length +
    consoleData.events.filter((e) => e.status === "failed").length;
  const goldenCount = consoleData.evalSummary?.goldenCandidates ?? 0;

  return (
    <div className="page-stack">
      <PageHeader
        title="智能体控制台"
        back
        onBack={handleBack}
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            className="hidden sm:inline-flex"
            onClick={handleRefresh}
          >
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} aria-hidden="true" />
            <span>刷新</span>
          </Button>
        }
      />

      <PageGrid>
        <GridSpan span={3} className="lg:sticky lg:top-6 lg:self-start">
          <ConsoleSidebarCard
            activeTab={tab}
            onSelectTab={handleSelectTab}
            enabled={enabled}
            configReady={Boolean(consoleData.config)}
            configLoading={consoleData.loading.config}
            todayCostUsd={todayCostUsd}
            capUsd={capUsd}
            totalRuns24h={consoleData.overview?.totalRuns24h ?? 0}
            boundCount={consoleData.bindings.length}
            activeSourceCount={activeSourceCount}
            failedJobOrEventCount={failedJobOrEventCount}
            goldenCount={goldenCount}
            refreshing={refreshing}
            onRefresh={handleRefresh}
            onToggleEnabled={(next) => consoleData.patchConfig({ agent_enabled: next })}
          />
        </GridSpan>

        <GridSpan span={9}>
          <div key={tab} className="view-swap space-y-4">
            {tabError ? <ConsoleLoadError error={tabError} onRetry={handleRefresh} retrying={refreshing} /> : null}
            {contentTab === "overview" ? (
              <OverviewTab
                overview={consoleData.overview}
                runs={consoleData.runs}
                loading={consoleData.loading.overview}
              />
            ) : null}

            {contentTab === "models" ? (
              <ModelsPolicyTab
                providers={consoleData.providers}
                bindings={consoleData.bindings}
                config={consoleData.config}
                loading={consoleData.loading.models || consoleData.loading.config}
                onSaveProvider={consoleData.saveProvider}
                onDeleteProvider={consoleData.removeProvider}
                onTestProvider={consoleData.testProvider}
                onSaveBinding={consoleData.saveBinding}
                onDeleteBinding={consoleData.removeBinding}
                onPatchConfig={consoleData.patchConfig}
              />
            ) : null}

            {contentTab === "knowledge" ? (
              <div className="grid gap-4 xl:grid-cols-12">
                <div className="min-w-0 xl:col-span-7">
                  <KnowledgeTab
                    sources={knowledgeData.sources}
                    activeProfile={knowledgeData.activeProfile}
                    chunksBySource={knowledgeData.chunksBySource}
                    loading={knowledgeData.loading}
                    busy={knowledgeData.busy}
                    onImportSource={knowledgeData.importSource}
                    onLoadChunks={knowledgeData.loadChunks}
                    onWithdrawSource={knowledgeData.withdrawSource}
                    onReindex={knowledgeData.reindexKnowledge}
                  />
                </div>
                <div className="min-w-0 xl:col-span-5">
                  <KnowledgeRecallPanel
                    recallResult={knowledgeData.recallResult}
                    busy={knowledgeData.busy}
                    onDebugRecall={knowledgeData.debugRecall}
                  />
                </div>
              </div>
            ) : null}

            {contentTab === "jobs" ? (
              <JobsEventsTab
                jobs={consoleData.jobs}
                events={consoleData.events}
                queueRuns={consoleData.queueRuns}
                loading={consoleData.loading.jobs}
                onTriggerJob={consoleData.triggerJob}
                onRetryJob={consoleData.retryJob}
                onReplayEvent={consoleData.replayEvent}
              />
            ) : null}

            {contentTab === "evals" ? (
              <EvalsTab
                summary={consoleData.evalSummary}
                evals={consoleData.evals}
                loading={consoleData.loading.evals}
                onUpdateEval={consoleData.updateEvalReview}
              />
            ) : null}
          </div>
        </GridSpan>
      </PageGrid>
    </div>
  );
}
