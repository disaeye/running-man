"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Award, ChevronRight, Flag, Settings } from "lucide-react";
import {
  resolveSettingsSection,
  settingsSectionUrl,
} from "@shared/config/canonical-routes";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { Page } from "@shared/ui/PageHeader";
import { Badge } from "@shared/ui/Badge";
import { HeroCard, PageCard } from "@shared/ui/Card";
import { Skeleton } from "@shared/ui/Skeleton";
import { useSyncDetail } from "@features/data/hooks/useSyncDetail";
import { useCurrentReadings } from "@features/health/lib/physiology-display";
import { useProfile } from "@shared/hooks/use-profile";
import { useAbility } from "@features/today/hooks/useAbility";
import { useAthleteGrade } from "@features/today/hooks/useAthleteGrade";
import { useLifetimeTotals } from "@features/today/hooks/useLifetimeTotals";
import { tierLabel } from "@features/today/lib/grade-label";

const ShoeManager = dynamic(
  () => import("@features/settings/components/ShoeManager").then((m) => m.ShoeManager),
  { ssr: false, loading: () => <Skeleton variant="rectangular" height={140} className="w-full" /> },
);

function formatPace(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return NO_VALUE;
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  return `${m}'${String(s).padStart(2, "0")}"`;
}

/**
 * 「我的 (/me)」一级个人主页：
 * 只展示跑者身份、个人资产（赛季目标、马拉松护照与四项 PB、跑鞋装备）及只读生理参数快照。
 * 所有系统配置、数据源绑定、阈值编辑与账号偏好均收口至「设置 (/settings)」。
 */
export function MeWorkspace() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const legacySection = searchParams.get("section") ?? searchParams.get("tab") ?? searchParams.get("drawer");

  useEffect(() => {
    if (!legacySection) return;
    if (legacySection === "gear") return;
    const target = settingsSectionUrl(resolveSettingsSection(legacySection), "/settings");
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    router.replace(`${target}${hash}`);
  }, [legacySection, router]);

  const { profile } = useProfile();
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
  ].filter((item): item is string => Boolean(item));

  const lifetimeKm = lifetime.distance_m != null ? Math.round(lifetime.distance_m / 1000) : null;
  const connected = sync.data?.status === "connected";
  const lastSyncText = sync.data?.last_sync ? sync.data.last_sync.slice(0, 10) : NO_VALUE;
  const initial = profile?.name?.trim().slice(0, 1) || "跑";
  const conclusion =
    lifetimeKm != null && profile?.weekly_training_days != null
      ? `累计 ${lifetimeKm} km · 每周训练 ${profile.weekly_training_days} 天`
      : lifetimeKm != null
        ? `已累计 ${lifetimeKm} km 跑量`
        : profile?.weekly_training_days != null
          ? `每周计划训练 ${profile.weekly_training_days} 天`
          : "连接数据源后自动生成跑者档案";

  return (
    <Page
      title="我的"
      right={
        <Link
          href="/settings"
          data-testid="me-settings-link"
          aria-label="设置"
          title="系统设置"
          className="focus-ring tactile inline-flex h-9 items-center gap-1.5 rounded-full border border-border-subtle bg-surface-card px-3 text-caption1 font-medium text-text-secondary transition-colors hover:bg-surface-active hover:text-text-primary"
        >
          <Settings className="size-4" aria-hidden="true" />
          <span>设置</span>
        </Link>
      }
    >
      <div data-testid="athlete-me-page" className="mx-auto max-w-4xl space-y-4">
        <HeroCard className="gap-3">
          <div className="flex items-center gap-3.5">
            <div className="num grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface-overlay text-title3 font-bold text-text-secondary ring-1 ring-border-subtle">
              {initial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="truncate text-title3 font-bold text-text-primary">
                  {profile?.name?.trim() || "跑者"}
                </h2>
                {gradeLabel ? <Badge dot variant="info">{gradeLabel}</Badge> : null}
              </div>
              <p data-testid="me-hero-conclusion" className="mt-0.5 text-caption1 text-text-secondary">
                {conclusion}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <div data-testid="me-hero-metric" className="num text-title2 font-bold tabular-nums text-text-primary">
                {lifetimeKm ?? NO_VALUE}
              </div>
              <div className="text-caption1 text-text-muted">
                {lifetimeKm == null ? "累计里程" : "km 累计"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5 text-caption1 text-text-muted">
            <div className="num flex flex-wrap gap-x-3 gap-y-1 text-text-secondary">
              {bodyNotes.length > 0 ? bodyNotes.map((item) => <span key={item}>{item}</span>) : <span>身体指标待同步</span>}
            </div>
            <Link
              href="/settings?section=data"
              className="focus-ring inline-flex shrink-0 items-center gap-1.5 rounded-full transition-colors hover:text-text-primary"
            >
              <Badge dot variant={connected ? "success" : "neutral"} className="shrink-0 whitespace-nowrap">
                {connected ? `已连接 · ${lastSyncText}` : "未连接数据源"}
              </Badge>
            </Link>
          </div>
        </HeroCard>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <PageCard title="跑者资产">
            <div className="divide-y divide-border-subtle">
              <Link
                href="/goals"
                data-testid="me-goals-link"
                className="focus-ring tactile -mx-2 flex min-h-12 items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-surface-subtle"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-overlay text-primary">
                  <Flag className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-subheadline font-medium text-text-primary">赛季目标与周期</p>
                  <p className="text-caption1 text-text-muted">设定赛事目标并生成备赛课表</p>
                </div>
                <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
              </Link>
              <Link
                href="/passport"
                data-testid="me-passport-link"
                className="focus-ring tactile -mx-2 flex min-h-12 items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-surface-subtle"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-overlay text-accent-strong">
                  <Award className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-subheadline font-medium text-text-primary">马拉松护照与 PB</p>
                  <p className="text-caption1 text-text-muted">5K / 10K / 半马 / 全马最佳成绩与完赛印章</p>
                </div>
                <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
              </Link>
            </div>
          </PageCard>

          <PageCard
            title="生理参数快照"
            action={
              <Link
                href="/settings?section=physiology"
                className="focus-ring inline-flex items-center gap-0.5 text-caption1 font-medium text-accent-strong hover:underline"
              >
                调整参数
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Link>
            }
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-surface-overlay/45 p-3">
                <p className="text-caption1 text-text-muted">跑力 VDOT</p>
                <p className="num mt-1 text-title3 font-semibold tabular-nums text-text-primary">
                  {ability.data?.vdot != null ? ability.data.vdot.toFixed(1) : NO_VALUE}
                </p>
              </div>
              <div className="rounded-xl bg-surface-overlay/45 p-3">
                <p className="text-caption1 text-text-muted">阈值配速</p>
                <p className="num mt-1 text-title3 font-semibold tabular-nums text-text-primary">
                  {formatPace(profile?.threshold_pace)}
                </p>
              </div>
              <div className="rounded-xl bg-surface-overlay/45 p-3">
                <p className="text-caption1 text-text-muted">乳酸阈心率</p>
                <p className="num mt-1 text-title3 font-semibold tabular-nums text-text-primary">
                  {profile?.lthr != null ? `${Math.round(profile.lthr)} bpm` : NO_VALUE}
                </p>
              </div>
              <div className="rounded-xl bg-surface-overlay/45 p-3">
                <p className="text-caption1 text-text-muted">最大心率</p>
                <p className="num mt-1 text-title3 font-semibold tabular-nums text-text-primary">
                  {profile?.hr_max != null ? `${Math.round(profile.hr_max)} bpm` : NO_VALUE}
                </p>
              </div>
            </div>
          </PageCard>
        </div>

        <div id="shoes" className="scroll-mt-20">
          <ShoeManager defaultOpen />
        </div>
      </div>
    </Page>
  );
}
