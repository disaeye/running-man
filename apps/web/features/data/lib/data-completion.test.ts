// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { ScopedMutator } from "swr";
import * as Generated from "@shared/api/generated/model";
import { signOut } from "@features/auth/lib/sign-out";
import { isJobActive, mapJob } from "../hooks/useSyncJobs";
import { invalidateDataCards } from "./invalidate-after-sync";

vi.mock("@shared/lib/auth", () => ({ logout: vi.fn().mockResolvedValue(undefined) }));

/** A mutate that records every key predicate it is handed. */
function recordingMutate() {
  const predicates: Array<(key: unknown) => boolean> = [];
  const mutate = vi.fn((filter: unknown) => {
    if (typeof filter === "function") predicates.push(filter as (key: unknown) => boolean);
    return Promise.resolve([]);
  }) as unknown as ScopedMutator;
  return { mutate, predicates };
}

const rawJob = {
  id: "j1",
  source: "intervals_icu",
  kind: "incremental",
  trigger: "manual",
  phase: "activities",
  status: "partial",
  windows_total: 1,
  windows_done: 1,
  activities_seen: 2,
  activities_upserted: 2,
  activities_deduplicated: 0,
  streams_inserted: 0,
  wellness_days: 0,
  ghosts_deleted: 0,
  errors_count: 1,
  errors: [{ activity_id: "i1", message: "fit download failed" }],
  cancel_requested: false,
  created_at: "2026-11-30T00:00:00Z",
} as unknown as Generated.SyncJobResponseOutput;

describe("data completion", () => {
  it("refreshes the home summary along with the other data surfaces", async () => {
    const { mutate, predicates } = recordingMutate();
    await invalidateDataCards(mutate);
    expect(predicates.some((p) => p(["/home/summary", "2026-11-30"]))).toBe(true);
    expect(predicates.some((p) => p("/login"))).toBe(false);
  });

  it("keeps a partial sync as its own settled outcome", () => {
    const job = mapJob(rawJob);
    expect(job.status).toBe("partial");
    expect(isJobActive(job)).toBe(false);
  });

  it("forgets the account's drafts and caches on sign-out", async () => {
    window.localStorage.setItem("rm.strength.draft.v1", "{}");
    window.localStorage.setItem("rm_upload_history", "[]");
    window.localStorage.setItem("running-man:athlete-timezone", "Asia/Shanghai");
    const { mutate } = recordingMutate();

    await signOut(mutate);

    expect(window.localStorage.getItem("rm.strength.draft.v1")).toBeNull();
    expect(window.localStorage.getItem("rm_upload_history")).toBeNull();
    expect(window.localStorage.getItem("running-man:athlete-timezone")).toBeNull();
    expect(mutate).toHaveBeenCalledTimes(1);
  });
});
