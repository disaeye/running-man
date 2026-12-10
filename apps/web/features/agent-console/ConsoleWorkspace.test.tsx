// @vitest-environment jsdom
// pyright: reportMissingImports=false
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConsoleWorkspace } from "@features/agent-console/ConsoleWorkspace";

const mockReplace = vi.fn();
const mockBack = vi.fn();
const mockPush = vi.fn();
const mockPatchConfig = vi.fn().mockResolvedValue(true);
const mockRefreshAll = vi.fn().mockResolvedValue(undefined);
const mockRefreshKnowledge = vi.fn().mockResolvedValue(undefined);
let mockAccessState = { access: { enabled: true, is_admin: true }, loading: false };
let mockQueryTab = "overview";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, back: mockBack, push: mockPush }),
  useSearchParams: () => new URLSearchParams(`tab=${mockQueryTab}`),
}));

vi.mock("@features/agent/useAgentAccess", () => ({
  useAgentAccess: () => mockAccessState,
}));

vi.mock("@features/agent-console/useAgentConsole", () => ({
  useAgentConsole: () => ({
    overview: {
      totalRuns24h: 12,
      errorCount24h: 1,
      avgLatencyMs: 840,
      totalTokens24h: 4200,
      todayCostUsd: 0.12,
      guardrailShortCircuit24h: 0,
      guardrailDegrade24h: 0,
      activeSessions: 3,
    },
    runs: [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        session_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        trigger_type: "chat",
        status: "failed",
        provider_name: "DeepSeek",
        model_id: "deepseek-chat",
        route_kind: "chat_primary",
        trace_id: "trace-demo-001",
        tool_names: ["query_workouts"],
        input_tokens: 180,
        output_tokens: 45,
        cost_usd: 0.0021,
        latency_ms: 910,
        error_code: "TRANSIENT",
        error_summary: "upstream timeout",
        started_at: "2026-12-10T08:30:00Z",
      },
    ],
    providers: [],
    bindings: [
      {
        purpose: "chat_primary",
        provider_id: "prov-1",
        model_id: "deepseek-chat",
        dimensions: null,
        enabled: true,
        updated_at: "2026-12-10T08:00:00Z",
      },
    ],
    config: {
      agent_enabled: true,
      default_daily_budget_tokens: 120000,
      daily_cost_cap_usd: 3.0,
      max_tool_calls_per_turn: 6,
      q12_daily_window_days: 14,
      custom_redline_terms: [],
      updated_by_email: "admin@example.com",
      updated_at: "2026-12-10T08:00:00Z",
    },
    jobs: [],
    events: [],
    queueRuns: [],
    evalSummary: {
      totalEvals: 1,
      goldenCandidates: 1,
      reviewedCount: 0,
      avgScore: 0.9,
      guardrailPassRate: 1,
      faithfulRate: 1,
    },
    evals: [],
    loading: { overview: false, models: false, config: false, jobs: false, evals: false },
    refreshing: false,
    refreshAll: mockRefreshAll,
    saveProvider: vi.fn().mockResolvedValue(true),
    removeProvider: vi.fn().mockResolvedValue(undefined),
    testProvider: vi.fn().mockResolvedValue(undefined),
    saveBinding: vi.fn().mockResolvedValue(true),
    removeBinding: vi.fn().mockResolvedValue(undefined),
    patchConfig: mockPatchConfig,
    triggerJob: vi.fn().mockResolvedValue(undefined),
    retryJob: vi.fn().mockResolvedValue(undefined),
    replayEvent: vi.fn().mockResolvedValue(undefined),
    updateEvalReview: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock("@features/agent-console/useKnowledgeConsole", () => ({
  useKnowledgeConsole: () => ({
    sources: [],
    activeProfile: null,
    profiles: [],
    chunksBySource: {},
    recallResult: null,
    loading: false,
    refreshing: false,
    busy: false,
    refresh: mockRefreshKnowledge,
    importSource: vi.fn().mockResolvedValue(true),
    loadChunks: vi.fn().mockResolvedValue(undefined),
    withdrawSource: vi.fn().mockResolvedValue(undefined),
    reindexKnowledge: vi.fn().mockResolvedValue(undefined),
    debugRecall: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock("@shared/ui/TelemetryChart", () => ({
  TelemetryChart: () => <div data-testid="mock-telemetry-chart" />,
}));

describe("ConsoleWorkspace", () => {
  beforeEach(() => {
    mockAccessState = { access: { enabled: true, is_admin: true }, loading: false };
    mockQueryTab = "overview";
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows 403 empty state for non-admin accounts", () => {
    mockAccessState = { access: { enabled: false, is_admin: false }, loading: false };
    render(<ConsoleWorkspace />);
    expect(screen.getByText("无权访问 (403)")).toBeTruthy();
  });

  it("renders HeroCard, 5 responsive tabs, pause confirmation, and run detail modal", async () => {
    render(<ConsoleWorkspace />);

    expect(screen.getByText("$0.12")).toBeTruthy();
    expect(screen.getByText("服务运行中")).toBeTruthy();

    const mobileTablist = screen.getByRole("tablist", { name: "控制台分区" });
    expect(within(mobileTablist).getAllByRole("tab")).toHaveLength(5);

    fireEvent.click(screen.getByRole("button", { name: /DeepSeek\/deepseek-chat/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("trace-demo-001")).toBeTruthy();
    expect(within(dialog).getByText("upstream timeout")).toBeTruthy();
    const closeBtns = within(dialog).getAllByRole("button", { name: "关闭" });
    fireEvent.click(closeBtns[0]!);

    const pauseSwitch = screen.getByRole("switch");
    fireEvent.click(pauseSwitch);
    expect(screen.getByText("暂停全局智能体服务？")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "确认暂停" }));
    await waitFor(() => {
      expect(mockPatchConfig).toHaveBeenCalledWith({ agent_enabled: false });
    });

    fireEvent.click(within(mobileTablist).getByRole("tab", { name: "模型" }));
    expect(mockReplace).toHaveBeenCalledWith("/console/agent?tab=models", { scroll: false });
    expect(screen.getByText("模型提供商与密钥池")).toBeTruthy();
  });
});
