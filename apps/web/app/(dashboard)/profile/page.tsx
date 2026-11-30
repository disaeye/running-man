"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { resolveSettingsSection, settingsSectionUrl } from "@shared/config/canonical-routes";

function ProfileRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();
  useEffect(() => {
    const sec = resolveSettingsSection(
      searchParams.get("section"),
      searchParams.get("drawer") ?? searchParams.get("tab"),
    );
    router.replace(settingsSectionUrl(sec));
  }, [router, searchParams]);
  return null;
}

export default function LegacyProfilePage() {
  return (
    <Suspense fallback={null}>
      <ProfileRedirect />
    </Suspense>
  );
}
