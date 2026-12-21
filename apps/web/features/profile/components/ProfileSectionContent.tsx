"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import type { TermKey } from "@shared/config/terms";
import type { ProfileSectionId } from "@shared/config/canonical-routes";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { PageCard } from "@shared/ui/Card";
import { MetricInlineDisclosure } from "@shared/ui/MetricInlineDisclosure";
import { Skeleton } from "@shared/ui/Skeleton";
import { ThemeModeSelector } from "@shared/ui/ThemeToggle";
import { useCurrentReadings } from "@features/health/lib/physiology-display";
import { ProfilePbGrid, ProfilePendingSetup } from "@features/profile/components/ProfilePortraitCards";
import { ProfileZonesCard } from "@features/profile/components/ProfileZonesCard";
import {
  buildPhysiologyParameters,
  type ParameterSource,
  type PhysiologyParameter,
} from "@features/profile/lib/physiology-parameters";
import type { UserProfile } from "@shared/lib/auth";
import { useThresholdHistory } from "@features/settings/hooks/useThresholdHistory";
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

const PROFILE_PARAM_TERMS: Record<string, TermKey> = {
  vo2max: "VO2MAX",
  lthr: "LTHR",
  threshold_pace: "THRESHOLD_PACE",
  resting_hr: "RHR",
};

const SOURCE_VIEW: Record<ParameterSource, { label: string; variant: BadgeVariant }> = {
  device: { label: "设备同步", variant: "info" },
  manual: { label: "人工设置", variant: "neutral" },
  estimate: { label: "系统估算", variant: "warning" },
};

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
  const thresholds = useThresholdHistory();
  const readings = useCurrentReadings();

  const parameters = useMemo(
    () =>
      buildPhysiologyParameters({
        entries: thresholds.entries,
        readings,
        lthrFallback: zones?.lthr ?? profile?.lthr ?? null,
        hrMaxFallback: zones?.hr_max ?? profile?.hr_max ?? null,
        thresholdPaceFallback: zones?.threshold_pace ?? profile?.threshold_pace ?? null,
        restingHrFallback: profile?.resting_hr ?? zones?.resting_hr ?? null,
      }),
    [thresholds.entries, readings, zones, profile],
  );

  const handleSavedWithZones = () => {
    reloadZones();
    onSaved();
  };

  return (
    <>
      <ProfilePbGrid />

      <PageCard title="生理参数">
        <div className="divide-y divide-border-subtle">
          {parameters.map((parameter) => (
            <ParameterRow key={parameter.key} parameter={parameter} />
          ))}
        </div>
      </PageCard>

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

function ParameterRow({ parameter }: { parameter: PhysiologyParameter }) {
  const termKey = PROFILE_PARAM_TERMS[parameter.key];
  const src = parameter.source ? SOURCE_VIEW[parameter.source] : null;
  return (
    <div className="flex items-center justify-between gap-2 py-2.5" data-testid={`physiology-${parameter.key}`}>
      <div className="min-w-0">
        <div className="flex items-center text-subheadline font-medium text-text-primary">
          <span className="whitespace-nowrap">{parameter.label}</span>
          {termKey ? <MetricInlineDisclosure termKey={termKey} /> : null}
        </div>
        <div className="text-caption1 text-text-muted">{parameter.dateLabel ?? "尚未记录"}</div>
      </div>
      <div className="flex shrink-0 items-center justify-end gap-2">
        <span className="num text-callout font-semibold text-text-primary">{parameter.value ?? NO_VALUE}</span>
        {src ? <Badge variant={src.variant}>{src.label}</Badge> : null}
      </div>
    </div>
  );
}
