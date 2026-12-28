"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useSWRConfig } from "swr";
import {
  resolveSettingsSection,
  settingsSectionUrl,
  type SettingsSectionId,
} from "@shared/config/canonical-routes";
import { Page } from "@shared/ui/PageHeader";
import { Card, PageCard } from "@shared/ui/Card";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { Skeleton } from "@shared/ui/Skeleton";
import { ThemeModeSelector } from "@shared/ui/ThemeToggle";
import { useProfile } from "@shared/hooks/use-profile";
import { useAgentAccess } from "@features/agent/useAgentAccess";
import { invalidateDataCards, invalidateTrainingParamDependents } from "@features/data/lib/invalidate-after-sync";
import { useZoneOverrides, type ZoneOverride } from "@features/settings/hooks/useZoneOverrides";
import { SettingsTrainingParams } from "@features/settings/components/SettingsTrainingParams";
import { SettingsZones } from "@features/settings/components/SettingsZones";
import { ProfileZonesCard } from "@features/profile/components/ProfileZonesCard";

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

const SETTINGS_SECTIONS: readonly { readonly id: SettingsSectionId; readonly label: string }[] = [
  { id: "physiology", label: "生理与区间" },
  { id: "data", label: "数据源与同步" },
  { id: "memory", label: "教练与记忆" },
  { id: "account", label: "通用与账号" },
];

function PhysiologySettingsSection({
  profile,
  onSaved,
}: {
  readonly profile: ReturnType<typeof useProfile>["profile"];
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

  if (!profile) {
    return (
      <div id="pace-zones" className="scroll-mt-20">
        <ProfileZonesCard zones={zones} fallbackThresholdPace={null} />
      </div>
    );
  }

  return (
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
  );
}

/**
 * 独立的「设置 (/settings)」二级配置工作区：
 * 只承载系统参数、数据源同步、AI 教练记忆与账号偏好，与展示个人资产的「我的 (/me)」彻底解耦。
 */
export function SettingsWorkspace() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const { access } = useAgentAccess();
  const { profile, reload: reloadProfile } = useProfile();

  const activeSection = resolveSettingsSection(
    searchParams.get("section"),
    searchParams.get("drawer") ?? searchParams.get("tab"),
  );

  const selectSection = (next: SettingsSectionId) => {
    router.replace(settingsSectionUrl(next, "/settings"), { scroll: true });
  };

  const handleSaved = () => {
    reloadProfile();
    void invalidateTrainingParamDependents(mutate);
    void invalidateDataCards(mutate);
  };

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/me");
  };

  return (
    <Page title="设置" back onBack={handleBack}>
      <div data-testid="athlete-settings-page">
        <PageGrid>
          <GridSpan span={3}>
            <div className="space-y-3">
              <Card padding="sm" className="hidden lg:flex">
                <nav aria-label="设置分区" className="flex flex-col gap-1">
                  {SETTINGS_SECTIONS.map((item) => {
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-current={active ? "page" : undefined}
                        onClick={() => selectSection(item.id)}
                        className={`focus-ring tactile flex min-h-10 items-center justify-between rounded-xl px-3 text-left text-subheadline transition-colors ${
                          active
                            ? "bg-surface-overlay font-semibold text-text-primary ring-1 ring-border-subtle"
                            : "text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                        }`}
                      >
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </Card>

              <div className="lg:hidden">
                <SegmentedTabs
                  asTabs
                  fullWidth
                  ariaLabel="设置分区"
                  options={SETTINGS_SECTIONS.map((s) => ({ value: s.id, label: s.label }))}
                  value={activeSection}
                  onChange={selectSection}
                />
              </div>
            </div>
          </GridSpan>

          <GridSpan span={9}>
            <div className="max-w-3xl space-y-4" data-testid={`settings-section-${activeSection}`}>
              {activeSection === "physiology" ? (
                <PhysiologySettingsSection profile={profile} onSaved={handleSaved} />
              ) : null}

              {activeSection === "data" ? (
                <>
                  <NoticeStrip />
                  <SettingsDataSection />
                  <ExerciseDatasetSourceCard />
                </>
              ) : null}

              {activeSection === "memory" ? (
                <>
                  <MemoryWorkspace />
                  {access.is_admin ? (
                    <Card padding="sm">
                      <Link
                        href="/console/agent"
                        data-testid="settings-agent-console-link"
                        className="focus-ring tactile flex min-h-11 items-center justify-between rounded-xl px-3 text-subheadline font-medium text-text-primary transition-colors hover:bg-surface-subtle lg:min-h-10"
                      >
                        <span>智能体控制台（管理员）</span>
                        <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
                      </Link>
                    </Card>
                  ) : null}
                </>
              ) : null}

              {activeSection === "account" ? (
                <>
                  {profile ? <SettingsProfile profile={profile} onSaved={handleSaved} /> : null}
                  <PageCard title="外观主题">
                    <ThemeModeSelector />
                  </PageCard>
                  {profile ? (
                    <>
                      <SettingsPreferences profile={profile} onSaved={handleSaved} />
                      <SettingsNotifications profile={profile} onSaved={handleSaved} />
                    </>
                  ) : null}
                  <SettingsSignOut />
                </>
              ) : null}
            </div>
          </GridSpan>
        </PageGrid>
      </div>
    </Page>
  );
}
