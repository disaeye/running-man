// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@shared/lib/api";
import { invalidateDataCards } from "@features/data/lib/invalidate-after-sync";
import {
  RECOMPUTE_ACTIVE_POLL_MS,
  RECOMPUTE_IDLE_POLL_MS,
  recomputePollInterval,
  useRecomputeStatus,
} from "./useRecomputeStatus";

vi.mock("@shared/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@features/data/lib/invalidate-after-sync", () => ({
  invalidateDataCards: vi.fn().mockResolvedValue(undefined),
}));

function wrapper({ children }: { readonly children: ReactNode }) {
  return <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("recompute status polling", () => {
  it("polls active work quickly but keeps discovering jobs while idle or failed", () => {
    expect(recomputePollInterval(undefined)).toBe(RECOMPUTE_IDLE_POLL_MS);
    for (const status of [null, "succeeded", "failed"] as const) {
      expect(recomputePollInterval({ attempts: 0, status })).toBe(RECOMPUTE_IDLE_POLL_MS);
    }
    for (const status of ["pending", "running"] as const) {
      expect(recomputePollInterval({ attempts: 0, status })).toBe(RECOMPUTE_ACTIVE_POLL_MS);
    }
  });

  it("discovers background work on the idle timer and switches to active polling", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(apiFetch)
        .mockResolvedValueOnce({ status: "succeeded", attempts: 0, generation: 1, finished_at: "2026-12-01T11:00:00Z" })
        .mockResolvedValueOnce({ status: "running", attempts: 1, generation: 2 })
        .mockResolvedValueOnce({ status: "succeeded", attempts: 0, generation: 2, finished_at: "2026-12-01T12:00:00Z" });
      const { result, unmount } = renderHook(() => useRecomputeStatus(), { wrapper });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(result.current.status).toBe("succeeded");
      expect(apiFetch).toHaveBeenCalledTimes(1);
      expect(invalidateDataCards).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(RECOMPUTE_IDLE_POLL_MS - 1); });
      expect(apiFetch).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(result.current.status).toBe("running");
      expect(apiFetch).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(RECOMPUTE_ACTIVE_POLL_MS); });
      expect(result.current.status).toBe("succeeded");
      expect(apiFetch).toHaveBeenCalledTimes(3);
      expect(invalidateDataCards).toHaveBeenCalledTimes(2);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("discovers a new generation on revalidation and refreshes data when it completes", async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce({ status: null, attempts: 0 })
      .mockResolvedValueOnce({ status: "running", attempts: 1, generation: 2 })
      .mockResolvedValueOnce({
        status: "succeeded", attempts: 0, generation: 2, finished_at: "2026-12-01T12:00:00Z",
      });
    const { result } = renderHook(() => useRecomputeStatus(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.status).toBeNull();
    await act(async () => result.current.reload());
    await waitFor(() => expect(result.current.status).toBe("running"));
    await act(async () => result.current.reload());
    await waitFor(() => expect(result.current.status).toBe("succeeded"));
    await waitFor(() => expect(invalidateDataCards).toHaveBeenCalledTimes(1));
  });
});
