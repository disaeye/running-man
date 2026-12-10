"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Badge } from "@shared/ui/Badge";
import { Card, PageCard } from "@shared/ui/Card";
import { PageHeader } from "@shared/ui/PageHeader";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { Switch } from "@shared/ui/Switch";
import { useAgentAccess } from "@features/agent/useAgentAccess";
import { EvalsTab } from "@features/agent-console/EvalsTab";
import { JobsEventsTab } from "@features/agent-console/JobsEventsTab";
import { KnowledgeRecallPanel } from "@features/agent-console/KnowledgeRecallPanel";
import { KnowledgeTab } from "@features/agent-console/KnowledgeTab";
import { ModelsPolicyTab } from "@features/agent-console/ModelsPolicyTab";
import { OverviewTab } from "@features/agent-console/OverviewTab";
import { useAgentConsole } from "@features/agent-console/useAgentConsole";
import { useKnowledgeConsole } from "@features/agent-console/useKnowledgeConsole";

type ConsoleTab = "overview" | "models" | "knowledge" | "jobs" | "evals";

function parseInitialTab(raw: string | null): ConsoleTab {
  if (raw === "models" || raw === "knowledge" || raw === "jobs" || raw === "evals" || raw === "overview") return raw;
  return "overview";
}

export function ConsoleWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { access, loading } = useAgentAccess();
  const [tab, setTab] = useState<ConsoleTab>(() => parseInitialTab(searchParams.get("tab")));
  const consoleData = useAgentConsole(access.is_admin);
  const knowledgeData = useKnowledgeConsole(access.is_admin);

  if (loading) {
    return (
      <div className="page-stack">
        <PageHeader title="智能体控制台" back onBack={() => router.back()} />
        <PageCard><p className="text-subheadline text-text-muted">正在核验管理员权限…</p></PageCard>
      </div>
    );
  }

  if (!access.is_admin) {
    return (
      <div className="page-stack">
        <PageHeader title="智能体控制台" back onBack={() => router.back()} />
        <PageCard title="无权访问 (403)" subtitle="仅限服务端管理员白名单账号访问">
          <p className="text-subheadline text-text-secondary">
            当前账号不在 AGENT_ADMIN_EMAILS 管理员允许列表中，所有配置与轨迹接口均拒绝访问。
          </p>
        </PageCard>
      </div>
    );
  }

  const enabled = consoleData.config?.agent_enabled ?? false;
  const capUsd = consoleData.config?.daily_cost_cap_usd ?? 3.0;
  const todayCostUsd = consoleData.overview?.todayCostUsd ?? 0;
  const costPct = Math.min(100, Math.round((todayCostUsd / Math.max(capUsd, 0.01)) * 100));

  return (
    <div className="page-stack space-y-4">
      <PageHeader
        title="智能体控制台"
        meta="Phase 1–3 全量管理面"
        back
        onBack={() => router.back()}
        inlineControl={
          <SegmentedTabs
            asTabs
            ariaLabel="控制台分区"
            value={tab}
            onChange={setTab}
            options={[
              { value: "overview", label: "总览与轨迹" },
              { value: "models", label: "模型与策略" },
              { value: "knowledge", label: "知识库" },
              { value: "jobs", label: "作业与事件" },
              { value: "evals", label: "评测闭环" },
            ]}
          />
        }
      />

      <Card padding="sm" className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Badge dot variant={enabled ? "success" : "warning"}>
            {enabled ? "服务运行中" : "已全局暂停"}
          </Badge>
          <div className="flex items-center gap-2 text-caption1 text-text-secondary">
            <span>今日费用进度</span>
            <span className="num font-semibold text-text-primary">
              ${todayCostUsd.toFixed(4)} / ${capUsd.toFixed(2)} ({costPct}%)
            </span>
            <div className="h-2 w-24 overflow-hidden rounded-full bg-surface-subtle">
              <div
                className={`h-full rounded-full ${costPct >= 80 ? "bg-fill-warm" : "bg-fill-recovery"}`}
                style={{ width: `${costPct}%` }}
              />
            </div>
          </div>
        </div>
        <Switch
          checked={enabled}
          disabled={!consoleData.config}
          label="全局服务开关"
          onChange={(next) => {
            void consoleData.patchConfig({ agent_enabled: next });
          }}
        />
      </Card>

      {tab === "overview" ? (
        <OverviewTab overview={consoleData.overview} runs={consoleData.runs} />
      ) : null}
      {tab === "models" ? (
        <ModelsPolicyTab
          providers={consoleData.providers}
          bindings={consoleData.bindings}
          config={consoleData.config}
          onSaveProvider={consoleData.saveProvider}
          onDeleteProvider={consoleData.removeProvider}
          onTestProvider={consoleData.testProvider}
          onSaveBinding={consoleData.saveBinding}
          onDeleteBinding={consoleData.removeBinding}
          onPatchConfig={consoleData.patchConfig}
        />
      ) : null}
      {tab === "knowledge" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <KnowledgeTab
            sources={knowledgeData.sources}
            activeProfile={knowledgeData.activeProfile}
            chunksBySource={knowledgeData.chunksBySource}
            busy={knowledgeData.busy}
            onImportSource={knowledgeData.importSource}
            onLoadChunks={knowledgeData.loadChunks}
            onWithdrawSource={knowledgeData.withdrawSource}
            onReindex={knowledgeData.reindexKnowledge}
          />
          <KnowledgeRecallPanel
            recallResult={knowledgeData.recallResult}
            busy={knowledgeData.busy}
            onDebugRecall={knowledgeData.debugRecall}
          />
        </div>
      ) : null}
      {tab === "jobs" ? (
        <JobsEventsTab
          jobs={consoleData.jobs}
          events={consoleData.events}
          queueRuns={consoleData.queueRuns}
          onTriggerJob={consoleData.triggerJob}
          onRetryJob={consoleData.retryJob}
          onReplayEvent={consoleData.replayEvent}
        />
      ) : null}
      {tab === "evals" ? (
        <EvalsTab
          summary={consoleData.evalSummary}
          evals={consoleData.evals}
          onUpdateEval={consoleData.updateEvalReview}
        />
      ) : null}
    </div>
  );
}
