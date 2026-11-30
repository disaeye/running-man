"use client";

import { useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import { getSportConfig } from "@shared/config/sport-config";
import {
  resolveSettingsSection,
  settingsSectionUrl,
  type SettingsSectionId,
} from "@shared/config/canonical-routes";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { Page } from "@shared/ui/PageHeader";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { MetricHelpTip } from "@shared/ui/MetricHelpTip";
import { useSyncDetail } from "@features/data/hooks/useSyncDetail";
import { invalidateDataCards, invalidateTrainingParamDependents } from "@features/data/lib/invalidate-after-sync";
import { useCurrentReadings } from "@features/health/lib/physiology-display";
import { ProfileSidebarCard } from "@features/profile/components/ProfileSidebarCard";
import { ProfileSectionContent } from "@features/profile/components/ProfileSectionContent";
import { buildPhysiologyParameters } from "@features/profile/lib/physiology-parameters";
import { timezoneDisplayLabel, timezoneOffsetLabel } from "@features/profile/lib/timezone-label";
import { useProfile } from "@features/settings/hooks/useProfile";
import { useThresholdHistory } from "@features/settings/hooks/useThresholdHistory";
import { useZoneOverrides } from "@features/settings/hooks/useZoneOverrides";
import { useAbility } from "@features/today/hooks/useAbility";
import { useAthleteGrade } from "@features/today/hooks/useAthleteGrade";
import { useLifetimeTotals } from "@features/today/hooks/useLifetimeTotals";
import { tierLabel } from "@features/today/lib/grade-label";

/**
 * 「我的 (/me)」中国原生个人中心与配置工作区：
 * 收编跑者名片、个人 PB、生理与分区、数据源与动作库、跑鞋与赛事及系统偏好。
 */
export function MeWorkspace() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { mutate } = useSWRConfig();

  const activeSection = resolveSettingsSection(
    searchParams.get("section"),
    searchParams.get("drawer") ?? searchParams.get("tab"),
  );
  const selectSection = (next: SettingsSectionId) => {
    router.replace(settingsSectionUrl(next, "/me"), { scroll: true });
  };

  const { profile, reload: reloadProfile } = useProfile();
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
  const gradeQuery = useAthleteGrade();
  const lifetime = useLifetimeTotals();
  const ability = useAbility();
  const sync = useSyncDetail("intervals_icu");

  const timezone = profile?.timezone ?? "Asia/Shanghai";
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

  const sportLabel = profile?.preferred_sport ? getSportConfig(profile.preferred_sport).label : "跑步";
  const grade = gradeQuery.data?.grade ?? null;
  const ageGradedPct = gradeQuery.data?.age_graded_pct ?? null;
  const gradeLabel = grade
    ? `${tierLabel(grade.tier)}${ageGradedPct != null ? ` · ${ageGradedPct.toFixed(1)}%` : ""}`
    : null;

  const bodyNotes = [
    readings.weight ? `体重 ${readings.weight.value.toFixed(1)} kg` : null,
    readings.bodyFatPct ? `体脂 ${readings.bodyFatPct.value.toFixed(1)}%` : null,
    profile?.height_cm ? `身高 ${Math.round(profile.height_cm)} cm` : null,
    ability.data?.vdot ? `VDOT ${ability.data.vdot.toFixed(1)}` : null,
    lifetime.distance_m != null ? `累计 ${Math.round(lifetime.distance_m / 1000)} km` : null,
  ];

  const connected = sync.data?.status === "connected";
  const lastSyncText = sync.data?.last_sync ? sync.data.last_sync.slice(0, 10) : NO_VALUE;

  const handleSaved = () => {
    reloadProfile();
    reloadZones();
    void invalidateTrainingParamDependents(mutate);
    void invalidateDataCards(mutate);
  };

  return (
    <Page
      title="我的"
      meta={
        <span className="inline-flex items-center gap-1">
          <span>{timezoneDisplayLabel(timezone)} · {timezoneOffsetLabel(timezone)}</span>
          <MetricHelpTip label="时区" text="时区用于判定跨午夜活动的日期归属，可在「账号偏好」中调整。" />
        </span>
      }
    >
      <div data-testid="athlete-settings-page">
        <PageGrid>
          <GridSpan span={3}>
            <ProfileSidebarCard
              activeSection={activeSection}
              onSelectSection={selectSection}
              name={profile?.name}
              gradeLabel={gradeLabel}
              sportLabel={sportLabel}
              weeklyDays={profile?.weekly_training_days}
              bodyNotes={bodyNotes}
              connected={connected}
              lastSyncText={lastSyncText}
            />
          </GridSpan>
          <GridSpan span={9}>
            <ProfileSectionContent
              section={activeSection}
              profile={profile}
              parameters={parameters}
              zones={zones}
              zonesLoading={zonesLoading}
              zonesSaving={zonesSaving}
              onSaveOverrides={async (overrides) => {
                const ok = await saveOverrides(overrides);
                if (ok) handleSaved();
                return ok;
              }}
              onResetZones={async () => {
                const ok = await resetZones();
                if (ok) handleSaved();
                return ok;
              }}
              onSelectScheme={selectScheme}
              onSaved={handleSaved}
            />
          </GridSpan>
        </PageGrid>
      </div>
    </Page>
  );
}
