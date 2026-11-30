"use client";

import { AppShell } from "@shared/layout/AppShell";
import { SWRProvider } from "@shared/lib/swr-provider";
import { DataCompletionListeners } from "@features/data/components/DataCompletionListeners";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <SWRProvider>
      {/* Every signed-in surface refreshes when a sync or a recompute settles. */}
      <DataCompletionListeners />
      <AppShell>{children}</AppShell>
    </SWRProvider>
  );
}
