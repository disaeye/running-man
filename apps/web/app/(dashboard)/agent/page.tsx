"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AgentWorkspace } from "@features/agent/AgentWorkspace";

function AgentPageInner() {
  const params = useSearchParams();
  const prompt = params.get("ask") ?? params.get("prompt") ?? "";
  return <AgentWorkspace key={prompt} initialPrompt={prompt} />;
}

export default function AgentPage() {
  return (
    <Suspense fallback={<div className="page-stack" />}>
      <AgentPageInner />
    </Suspense>
  );
}
