"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function CalendarRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();
  useEffect(() => {
    const view = searchParams.get("view");
    if (view === "list" || view === "log") {
      router.replace("/training?view=log");
      return;
    }
    if (view === "strength") {
      router.replace("/strength");
      return;
    }
    const next = new URLSearchParams();
    if (view === "month") next.set("view", "month");
    for (const key of ["date", "sport", "added"] as const) {
      const val = searchParams.get(key);
      if (val) next.set(key, val);
    }
    const qs = next.toString();
    router.replace(qs ? `/training?${qs}` : "/training");
  }, [router, searchParams]);
  return null;
}

export default function LegacyCalendarPage() {
  return (
    <Suspense fallback={null}>
      <CalendarRedirect />
    </Suspense>
  );
}
