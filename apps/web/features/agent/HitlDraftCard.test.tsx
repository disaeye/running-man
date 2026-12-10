// @vitest-environment jsdom
// pyright: reportMissingImports=false
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HitlDraftCard } from "@features/agent/HitlDraftCard";
import type { HitlDraftCardPayload } from "@features/agent/types";

const apiFetchMock = vi.fn();

vi.mock("@shared/lib/api", () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
  apiErrorMessage: (err: unknown, fallback?: string) => (err instanceof Error ? err.message : (fallback ?? "请求失败")),
}));

function makeDraft(overrides: Partial<HitlDraftCardPayload> = {}): HitlDraftCardPayload {
  return {
    draft_id: "11111111-1111-4111-8111-111111111111",
    scope: "daily_adjust",
    status: "pending",
    payload_sha256: "a".repeat(64),
    diff_summary: ["12月12日：恢复跑（30 分钟）"],
    warnings: [{ code: "high_acwr_soft", severity: "warning", message: "近期 ACWR 偏高，建议控制配速" }],
    notes: ["基于当前训练配速档位物化"],
    expires_at: "2026-12-13T12:00:00Z",
    rationale: "降低本日强度以保证周日长距离",
    ...overrides,
  };
}

describe("HitlDraftCard", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it("renders pending draft diff, warnings, rationale, and expiry", () => {
    render(<HitlDraftCard draft={makeDraft()} />);
    expect(screen.getByText("待确认")).toBeTruthy();
    expect(screen.getByText("12月12日：恢复跑（30 分钟）")).toBeTruthy();
    expect(screen.getByText("提示：近期 ACWR 偏高，建议控制配速")).toBeTruthy();
    expect(screen.getByText("依据：降低本日强度以保证周日长距离")).toBeTruthy();
    expect(screen.getByRole("button", { name: "确认应用到课表" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "拒绝草案" })).toBeTruthy();
  });

  it("reuses the exact same resolution_id across retries after failure and transitions to applied with /plan link", async () => {
    const draft = makeDraft();
    apiFetchMock
      .mockRejectedValueOnce(new Error("网络波动"))
      .mockResolvedValueOnce({
        draft: {
          draft_id: draft.draft_id,
          status: "applied",
          revision_id: "22222222-2222-4222-8222-222222222222",
          resolution_reason: null,
        },
      });

    render(<HitlDraftCard draft={draft} />);
    fireEvent.click(screen.getByRole("button", { name: "确认应用到课表" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("网络波动"));
    fireEvent.click(screen.getByRole("button", { name: "重试确认" }));

    await waitFor(() => expect(screen.getByText("已应用到课表")).toBeTruthy());
    expect(apiFetchMock).toHaveBeenCalledTimes(2);

    const firstBody = JSON.parse((apiFetchMock.mock.calls[0]?.[1] as { body: string }).body) as {
      resolution_id: string;
      payload_sha256: string;
    };
    const secondBody = JSON.parse((apiFetchMock.mock.calls[1]?.[1] as { body: string }).body) as {
      resolution_id: string;
      payload_sha256: string;
    };
    expect(firstBody.resolution_id).toBeTruthy();
    expect(secondBody.resolution_id).toBe(firstBody.resolution_id);
    expect(secondBody.payload_sha256).toBe(draft.payload_sha256);

    const planLink = screen.getByRole("link", { name: "查看已更新课表" });
    expect(planLink.getAttribute("href")).toBe("/plan");
  });

  it("submits reject action and displays rejected badge", async () => {
    const draft = makeDraft();
    apiFetchMock.mockResolvedValueOnce({
      draft: { draft_id: draft.draft_id, status: "rejected", resolution_reason: "USER_REJECTED" },
    });

    render(<HitlDraftCard draft={draft} />);
    fireEvent.click(screen.getByRole("button", { name: "拒绝草案" }));

    await waitFor(() => expect(screen.getByText("已拒绝")).toBeTruthy());
    expect(apiFetchMock).toHaveBeenCalledWith(
      `/agent/drafts/${draft.draft_id}/reject`,
      expect.objectContaining({ method: "POST" }),
    );
  });
});
