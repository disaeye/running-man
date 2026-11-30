"use client";

import { Suspense } from "react";
import { MeWorkspace } from "@features/profile/components/MeWorkspace";

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <MeWorkspace />
    </Suspense>
  );
}
