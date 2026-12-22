"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { ChevronRight } from "lucide-react";
import type { ProfileSectionId } from "@shared/config/canonical-routes";
import { PageCard } from "@shared/ui/Card";
import { Skeleton } from "@shared/ui/Skeleton";
import { ThemeModeSelector } from "@shared/ui/ThemeToggle";
import { ProfilePbGrid, ProfilePendingSetup } from "@features/profile/components/ProfilePortraitCards";
import { ProfileZonesCard } from "@features/profile/components/ProfileZonesCard";
import type { UserProfile } from "@shared/lib/auth";
import { useZoneOverrides, type ZoneOverride } from "@features/settings/hooks/useZoneOverrides";
import { SettingsTrainingParams } from "@features/settings/components/SettingsTrainingParams";
import { SettingsZones } from "@features/settings/components/SettingsZones";

const SectionSkeleton = () => (
  <Skeleton variant="rectangular" height={180} className="w-full" />
);

const NoticeStrip = dynamic(
  () => import("@features/profile/components/NoticeStrip").then((m) => m.NoticeStrip),
  { ssr: false, loading: () => null },
);

const SettingsDataSection = dynamic(
  () => import("@features/settings/components/SettingsDataSection").then((m) => m.SettingsDataSection),
  { ssr: false, loading: SectionSkeleton },
);
const ExerciseDatasetSourceCard = dynamic(
  () => import("@features/data/components/ExerciseDatasetSourceCard").then((m) => m.ExerciseDatasetSourceCard),
  { ssr: false, loading: SectionSkeleton },
);
const ShoeManager = dynamic(
  () => import("@features/settings/components/ShoeManager").then((m) => m.ShoeManager),
  { ssr: false, loading: SectionSkeleton },
);
const RaceResultsSection = dynamic(
  () => import("@features/settings/components/RaceResultsSection").then((m) => m.RaceResultsSection),
  { ssr: false, loading: SectionSkeleton },
);
const MemoryWorkspace = dynamic(
  () => import("@features/memory/MemoryWorkspace").then((m) => m.MemoryWorkspace),
  { ssr: false, loading: SectionSkeleton },
);
const SettingsProfile = dynamic(
  () => import("@features/settings/components/SettingsProfile").then((m) => m.SettingsProfile),
  { ssr: false, loading: SectionSkeleton },
);
const SettingsPreferences = dynamic(
  () => import("@features/settings/components/SettingsPreferences").then((m) => m.SettingsPreferences),
  { ssr: false, loading: SectionSkeleton },
);
const SettingsNotifications = dynamic(
  () => import("@features/settings/components/SettingsNotifications").then((m) => m.SettingsNotifications),
  { ssr: false, loading: SectionSkeleton },
);
const SettingsSignOut = dynamic(
  () => import("@features/settings/components/SettingsSignOut").then((m) => m.SettingsSignOut),
  { ssr: false, loading: SectionSkeleton },
);

interface ProfileSectionContentProps {
  readonly section: ProfileSectionId;
  readonly profile: UserProfile | null;
  readonly onSaved: () => void;
}

function ProfileTrainingSection({
  profile,
  onSaved,
}: {
  readonly profile: UserProfile | null;
  readonly onSaved: () => void;
}) {
  const {
    zones,
    loading: zonesLoading,
    saving: zonesSaving,
    saveOverrides,
    resetZones,
    selectScheme,
    reload: reloadZones,
  } = useZoneOverrides();

  const handleSavedWithZones = () => {
    reloadZones();
    onSaved();
  };

  return (
    <>
      <ProfilePbGrid />

      <Link
        href="/analysis?tab=performance"
        className="focus-ring tactile flex items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-surface-card px-4 py-3 text-caption1 text-text-secondary transition-colors hover:border-border-default hover:text-text-primary"
      >
        <span>跑力、阈值与身体基线走势已收归「趋势」页查看</span>
        <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      </Link>

      {profile ? (
        <>
          <div id="thresholds" className="scroll-mt-20">
            <SettingsTrainingParams profile={profile} onSaved={handleSavedWithZones} />
          </div>
          <div id="pace-zones" className="scroll-mt-20">
            <SettingsZones
              hrZones={zones?.hr_zones ?? []}
              paceZones={zones?.pace_zones ?? null}
              thresholdPace={zones?.threshold_pace ?? profile.threshold_pace ?? null}
              hrScheme={zones?.hr_scheme ?? "hrmax"}
              hrSchemeOptions={zones?.hr_scheme_options ?? []}
              hrSchemeCitation={zones?.hr_scheme_citation ?? null}
              unavailableRequirements={zones?.unavailable_requirements ?? []}
              hrMax={zones?.hr_max ?? null}
              hrMaxEstimated={zones?.hr_max_estimated ?? false}
              lthr={zones?.lthr ?? null}
              restingHr={zones?.resting_hr ?? null}
              hasOverrides={zones?.has_overrides ?? false}
              loading={zonesLoading}
              saving={zonesSaving}
              onSave={async (hrOverrides: ZoneOverride[]) => {
                const ok = await saveOverrides(hrOverrides);
                if (ok) handleSavedWithZones();
                return ok;
              }}
              onReset={async () => {
                const ok = await resetZones();
                if (ok) handleSavedWithZones();
                return ok;
              }}
              onSelectScheme={selectScheme}
            />
          </div>
        </>
      ) : (
        <div id="pace-zones" className="scroll-mt-20">
          <ProfileZonesCard zones={zones} fallbackThresholdPace={null} />
        </div>
      )}
    </>
  );
}

export function ProfileSectionContent({
  section,
  profile,
  onSaved,
}: ProfileSectionContentProps) {
  return (
    <div className="max-w-3xl space-y-4" data-testid={`profile-section-${section}`}>
      <ProfilePendingSetup />

      {section === "training" ? (
        <ProfileTrainingSection profile={profile} onSaved={onSaved} />
      ) : null}

      {section === "data" ? (
        <>
          <NoticeStrip />
          <SettingsDataSection />
          <ExerciseDatasetSourceCard />
        </>
      ) : null}

      {section === "gear" ? (
        <>
          <ShoeManager defaultOpen />
          <RaceResultsSection defaultOpen />
        </>
      ) : null}

      {section === "memory" ? <MemoryWorkspace /> : null}

      {section === "account" ? (
        <>
          <PageCard title="外观主题">
            <ThemeModeSelector />
          </PageCard>
          {profile ? (
            <>
              <SettingsProfile profile={profile} onSaved={onSaved} />
              <SettingsPreferences profile={profile} onSaved={onSaved} />
              <SettingsNotifications profile={profile} onSaved={onSaved} />
            </>
          ) : null}
          <SettingsSignOut />
        </>
      ) : null}
    </div>
  );
}
