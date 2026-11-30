"use client";

import { Suspense } from "react";
import { Page } from "@shared/ui/PageHeader";
import { AnalysisContent } from "@features/analysis/components/AnalysisContent";

export default function AnalysisPage() {
  return (
    <Page title="分析">
      <Suspense fallback={null}>
        <AnalysisContent />
      </Suspense>
    </Page>
  );
}
