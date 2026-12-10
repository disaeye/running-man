// @vitest-environment jsdom
// pyright: reportMissingImports=false
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EvalsTab } from "@features/agent-console/EvalsTab";
import { JobsEventsTab } from "@features/agent-console/JobsEventsTab";
import { ModelsPolicyTab } from "@features/agent-console/ModelsPolicyTab";
import type {
  ConsoleBindingItem,
  ConsoleEvalItem,
  ConsoleEvalSummary,
  ConsoleInboundEvent,
  ConsoleJobItem,
  ConsoleProviderItem,
  ConsoleQueueRunItem,
} from "@features/agent-console/types";

vi.mock("@shared/ui/TelemetryChart", () => ({
  TelemetryChart: ({ labels }: { readonly labels: ReadonlyArray<string> }) => (
    <div data-testid="mock-eval-chart">chart:{labels.length}</div>
  ),
}));

const JOBS: ConsoleJobItem[] = [
  { key: "horizon-evaluator", label: "时间窗口巡检作业", mode: "scheduled", status: "active", description: "每小时巡检" },
];

const QUEUE_RUNS: ConsoleQueueRunItem[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    job_name: "proactive-coach",
    athlete_id: null,
    status: "failed",
    attempts: 3,
    max_attempts: 3,
    run_after: "2026-12-10T05:00:00Z",
    last_error: "network timeout",
    created_at: "2026-12-10T05:00:00Z",
    updated_at: "2026-12-10T05:01:00Z",
  },
];

const EVENTS: ConsoleInboundEvent[] = [
  {
    event_id: "evt-fail-1",
    event_type: "notification_raised",
    subject_id: "22222222-2222-4222-8222-222222222222",
    status: "failed",
    received_at: "2026-12-10T05:00:00Z",
    processed_at: null,
  },
];

const EVAL_SUMMARY: ConsoleEvalSummary = {
  totalEvals: 2,
  goldenCandidates: 1,
  reviewedCount: 1,
  avgScore: 0.78,
  guardrailPassRate: 1.0,
  faithfulRate: 0.5,
};

const EVAL_ITEMS: ConsoleEvalItem[] = [
  {
    id: "33333333-3333-4333-8333-333333333333",
    run_id: "44444444-4444-4444-8444-444444444444",
    athlete_id: "22222222-2222-4222-8222-222222222222",
    skill_name: "workout_analysis",
    overall_score: 0.55,
    numeric_faithful: false,
    guardrail_compliant: true,
    citation_supported: true,
    dimensions_json: {},
    review_status: "golden_candidate",
    reviewer_note: null,
    created_at: "2026-12-10T05:00:00Z",
    updated_at: "2026-12-10T05:00:00Z",
  },
  {
    id: "55555555-5555-4555-8555-555555555555",
    run_id: "66666666-6666-4666-8666-666666666666",
    athlete_id: "22222222-2222-4222-8222-222222222222",
    skill_name: "chat",
    overall_score: 1.0,
    numeric_faithful: true,
    guardrail_compliant: true,
    citation_supported: true,
    dimensions_json: {},
    review_status: "reviewed",
    reviewer_note: "verified",
    created_at: "2026-12-10T04:00:00Z",
    updated_at: "2026-12-10T04:00:00Z",
  },
];

describe("Phase 3 Console tabs", () => {
  afterEach(() => {
    cleanup();
  });

  it("triggers scheduled jobs, retries failed queue jobs, and replays failed inbound events", async () => {
    const onTriggerJob = vi.fn().mockResolvedValue(undefined);
    const onRetryJob = vi.fn().mockResolvedValue(undefined);
    const onReplayEvent = vi.fn().mockResolvedValue(undefined);

    render(
      <JobsEventsTab
        jobs={JOBS}
        events={EVENTS}
        queueRuns={QUEUE_RUNS}
        onTriggerJob={onTriggerJob}
        onRetryJob={onRetryJob}
        onReplayEvent={onReplayEvent}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "手动触发" }));
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    fireEvent.click(screen.getByRole("button", { name: "重投事件" }));

    await waitFor(() => {
      expect(onTriggerJob).toHaveBeenCalledWith("horizon-evaluator");
      expect(onRetryJob).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111");
      expect(onReplayEvent).toHaveBeenCalledWith("evt-fail-1");
    });
  });

  it("renders eval KPI summary, filters by golden_candidate, and submits review updates", async () => {
    const onUpdateEval = vi.fn().mockResolvedValue(undefined);
    render(<EvalsTab summary={EVAL_SUMMARY} evals={EVAL_ITEMS} onUpdateEval={onUpdateEval} />);

    expect(screen.getByTestId("mock-eval-chart").textContent).toBe("chart:2");
    expect(screen.getByText("78%")).toBeTruthy();
    expect(screen.getByText("工具证据筛查率")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "黄金候选" }));
    expect(screen.queryByText(/备注: verified/)).toBeNull();
    expect(screen.getByText("55 分")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "通过复核" }));
    await waitFor(() => {
      expect(onUpdateEval).toHaveBeenCalledWith("33333333-3333-4333-8333-333333333333", "reviewed");
    });
  });

  it("renders decision capability option in provider modal, inline probe drawer, and optional decision binding", async () => {
    const providers: ConsoleProviderItem[] = [{
      id: "prov-1", name: "DeepSeek", protocol: "openai", base_url: "https://api.deepseek.com/v1",
      api_key_last4: "9876", capabilities: ["chat", "decision"], enabled: true,
    }];
    const bindings: ConsoleBindingItem[] = [{
      purpose: "decision", provider_id: "prov-1", model_id: "deepseek-reasoner",
      dimensions: null, enabled: true, updated_at: "2026-12-10T09:00:00Z",
    }];
    const onDeleteBinding = vi.fn().mockResolvedValue(undefined);
    const onTestProvider = vi.fn().mockResolvedValue(undefined);

    render(
      <ModelsPolicyTab
        providers={providers} bindings={bindings} config={null}
        onSaveProvider={vi.fn().mockResolvedValue(true)} onDeleteProvider={vi.fn().mockResolvedValue(undefined)}
        onTestProvider={onTestProvider} onSaveBinding={vi.fn().mockResolvedValue(true)}
        onDeleteBinding={onDeleteBinding} onPatchConfig={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getByText("决策模型 (decision · 可选)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "连通测试" }));
    fireEvent.change(screen.getByPlaceholderText("测试 model_id"), { target: { value: "deepseek-reasoner" } });
    fireEvent.click(screen.getByRole("button", { name: "测决策" }));
    fireEvent.click(screen.getByRole("button", { name: "解绑 decision" }));

    await waitFor(() => {
      expect(onTestProvider).toHaveBeenCalledWith("prov-1", { purpose: "decision", model_id: "deepseek-reasoner" });
      expect(onDeleteBinding).toHaveBeenCalledWith("decision");
    });

    fireEvent.click(screen.getByRole("button", { name: "添加提供商" }));
    expect(screen.getByLabelText("支持决策")).toBeTruthy();
  });
});
