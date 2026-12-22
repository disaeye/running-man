"use client";

import { Suspense } from "react";
import { Page } from "@shared/ui/PageHeader";
import { TopBarQuickLinks } from "@shared/ui/TopBarQuickLinks";
import { AnalysisContent } from "@features/analysis/components/AnalysisContent";

export default function AnalysisPage() {
  return (
    <Page title="趋势" right={<TopBarQuickLinks />}>
      <Suspense fallback={null}>
        <AnalysisContent />
      </Suspense>
    </Page>
  );
}
