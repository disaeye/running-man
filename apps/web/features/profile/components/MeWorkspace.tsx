"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  resolveSettingsSection,
  settingsSectionUrl,
  type SettingsSectionId,
} from "@shared/config/canonical-routes";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { Page } from "@shared/ui/PageHeader";
import { TopBarQuickLinks } from "@shared/ui/TopBarQuickLinks";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { useSyncDetail } from "@features/data/hooks/useSyncDetail";
import { invalidateDataCards, invalidateTrainingParamDependents } from "@features/data/lib/invalidate-after-sync";
import { useCurrentReadings } from "@features/health/lib/physiology-display";
import { ProfileSidebarCard } from "@features/profile/components/ProfileSidebarCard";
import { ProfileSectionContent } from "@features/profile/components/ProfileSectionContent";
import { useProfile } from "@shared/hooks/use-profile";
import { useAbility } from "@features/today/hooks/useAbility";
import { useAthleteGrade } from "@features/today/hooks/useAthleteGrade";
import { useLifetimeTotals } from "@features/today/hooks/useLifetimeTotals";
import { tierLabel } from "@features/today/lib/grade-label";

/**
 * 「我的 (/me)」中国原生个人中心与配置工作区：
 * 收编跑者名片、个人 PB、生理与分区、数据源与动作库、跑鞋与赛事及系统偏好。
 * 非当前分区的生理阈值与分区请求下沉至分区内部按需触发，降低首屏并发。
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
  const gradeQuery = useAthleteGrade();
  const lifetime = useLifetimeTotals();
  const ability = useAbility();
  const sync = useSyncDetail("intervals_icu");
  const readings = useCurrentReadings();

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
  ];
  const lifetimeKm = lifetime.distance_m != null ? Math.round(lifetime.distance_m / 1000) : null;

  const connected = sync.data?.status === "connected";
  const lastSyncText = sync.data?.last_sync ? sync.data.last_sync.slice(0, 10) : NO_VALUE;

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
    router.push("/");
  };

  return (
    <Page title="我的" back onBack={handleBack} right={<TopBarQuickLinks showProfile={false} />}>
      <div data-testid="athlete-settings-page">
        <PageGrid>
          <GridSpan span={3}>
            <ProfileSidebarCard
              activeSection={activeSection}
              onSelectSection={selectSection}
              name={profile?.name}
              gradeLabel={gradeLabel}
              weeklyDays={profile?.weekly_training_days}
              bodyNotes={bodyNotes}
              lifetimeKm={lifetimeKm}
              connected={connected}
              lastSyncText={lastSyncText}
            />
          </GridSpan>
          <GridSpan span={9}>
            <ProfileSectionContent
              section={activeSection}
              profile={profile}
              onSaved={handleSaved}
            />
          </GridSpan>
        </PageGrid>
      </div>
    </Page>
  );
}
