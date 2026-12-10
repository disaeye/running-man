"use client";

import { Suspense } from "react";
import { ConsoleWorkspace } from "@features/agent-console/ConsoleWorkspace";

export default function AgentConsolePage() {
  return (
    <Suspense fallback={null}>
      <ConsoleWorkspace />
    </Suspense>
  );
}
