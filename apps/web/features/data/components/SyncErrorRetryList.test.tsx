// @vitest-environment jsdom
// pyright: reportMissingImports=false
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SyncErrorRetryList } from "./SyncErrorRetryList";

const retry = vi.fn();
vi.mock("@shared/api/generated/clients", () => ({
  retrySyncJobApiV1IntegrationsSourceJobsJobIdRetryPost: (...args: unknown[]) => retry(...args),
}));
const invalidate = vi.fn();
vi.mock("@features/data/lib/invalidate-after-sync", () => ({
  invalidateDataCards: (mutate: unknown) => invalidate(mutate),
}));
const toast = vi.fn();
vi.mock("@shared/ui/Toast", () => ({ useToast: () => ({ toast }) }));

describe("SyncErrorRetryList", () => {
  beforeEach(() => {
    retry.mockReset();
    invalidate.mockReset();
    toast.mockReset();
    retry.mockResolvedValue({
      data: { kind: "weather", retried: 1, failed: 0 },
      status: 200,
      headers: {},
    });
  });

  it("retries a failed item in the phase that failed, under the job that owns it", async () => {
    render(
      <SyncErrorRetryList
        source="intervals_icu"
        jobId="job-1"
        errors={[{ activity_id: "a1", message: "weather service down", kind: "weather" }]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "重试天气" }));

    await waitFor(() => expect(retry).toHaveBeenCalledTimes(1));
    expect(retry.mock.calls[0]?.slice(0, 3)).toEqual([
      "intervals_icu",
      "job-1",
      { kind: "weather", activity_id: "a1" },
    ]);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("treats an item without a kind as a stream failure", async () => {
    render(
      <SyncErrorRetryList
        source="intervals_icu"
        jobId="job-1"
        errors={[{ activity_id: "a2", message: "fit download failed" }]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "重试流数据" }));

    await waitFor(() => expect(retry).toHaveBeenCalledTimes(1));
    expect(retry.mock.calls[0]?.[2]).toEqual({ kind: "streams", activity_id: "a2" });
  });

  it("disables retry when the record carries no job id", () => {
    render(
      <SyncErrorRetryList
        source="intervals_icu"
        jobId=""
        errors={[{ activity_id: "a3", kind: "intervals" }]}
      />,
    );
    const button = screen.getByRole("button", { name: "重试区间" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(retry).not.toHaveBeenCalled();
  });
});
