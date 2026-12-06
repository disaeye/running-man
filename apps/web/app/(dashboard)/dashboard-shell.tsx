"use client";

import { useSWRConfig } from "swr";
import { AppShell } from "@shared/layout/AppShell";
import { SWRProvider } from "@shared/lib/swr-provider";
import { PullToRefresh } from "@shared/ui/PullToRefresh";
import { DataCompletionListeners } from "@features/data/components/DataCompletionListeners";

/**
 * 下拉刷新接到移动端壳层。
 *
 * A training app is opened to check whether today's numbers moved, and on a
 * phone that question is a pull, not a hunt for a sync button. Revalidating
 * every cached key is the honest answer to "is this current?" — the same thing
 * the sync button does, minus the round trip to the provider.
 */
function RefreshableShell({ children }: { children: React.ReactNode }) {
  const { mutate } = useSWRConfig();
  return (
    <PullToRefresh onRefresh={() => mutate(() => true, undefined, { revalidate: true })}>
      <AppShell>{children}</AppShell>
    </PullToRefresh>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <SWRProvider>
      {/* Every signed-in surface refreshes when a sync or a recompute settles. */}
      <DataCompletionListeners />
      <RefreshableShell>{children}</RefreshableShell>
    </SWRProvider>
  );
}
