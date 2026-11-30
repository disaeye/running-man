"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function ActivitiesRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();
  useEffect(() => {
    const next = new URLSearchParams();
    next.set("view", "log");
    for (const [key, value] of searchParams.entries()) {
      if (key !== "view") next.set(key, value);
    }
    router.replace(`/training?${next.toString()}`);
  }, [router, searchParams]);
  return null;
}

export default function LegacyActivitiesIndexPage() {
  return (
    <Suspense fallback={null}>
      <ActivitiesRedirect />
    </Suspense>
  );
}
