"use client";

import { Suspense } from "react";
import { AthleteHomeView } from "@features/today/components/AthleteHomeView";

export default function AthleteHomePage() {
  return (
    <Suspense fallback={null}>
      <AthleteHomeView />
    </Suspense>
  );
}
