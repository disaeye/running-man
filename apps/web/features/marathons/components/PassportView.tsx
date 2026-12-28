"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Award, Compass, ExternalLink, MapPin, Plus, RefreshCw, Trash2, Trophy } from "lucide-react";
import { Page } from "@shared/ui/PageHeader";
import { PageCard } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { useToast } from "@shared/ui/Toast";
import { apiErrorMessage } from "@shared/lib/api";
import {
  DISTANCE_CATEGORY_LABELS,
  formatRaceClock,
  type DistanceCategory,
} from "@shared/types/marathons";
import {
  deletePassportStamp,
  triggerMarathonSync,
  useMarathonPassport,
  useMarathonSyncStatus,
} from "../hooks/useMarathons";
import { StampFormDialog } from "./StampFormDialog";

type TabFilter = "all" | DistanceCategory;

const TABS: readonly { id: TabFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "marathon", label: "全马" },
  { id: "half", label: "半马" },
  { id: "10k", label: "10K" },
  { id: "5k", label: "5K" },
];

export function PassportView() {
  const router = useRouter();
  const { toast } = useToast();
  const { passport, loading, error, refresh } = useMarathonPassport();
  const { syncStatus, refresh: refreshSync } = useMarathonSyncStatus();
  const [tab, setTab] = useState<TabFilter>("all");
  const [stampOpen, setStampOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/me");
  };

  const filteredStamps = useMemo(() => {
    const all = passport?.stamps ?? [];
    if (tab === "all") return all;
    return all.filter((s) => s.distance_category === tab);
  }, [passport, tab]);

  const handleSyncCatalog = async () => {
    setSyncing(true);
    try {
      const res = await triggerMarathonSync();
      await Promise.all([refreshSync(), refresh()]);
      toast(`已同步 ${res.events_upserted} 场赛事 / ${res.editions_upserted} 届信息`, "success");
    } catch (caught) {
      toast(apiErrorMessage(caught), "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deletePassportStamp(id);
      await refresh();
      toast("已移除该印章记录", "success");
    } catch (caught) {
      toast(apiErrorMessage(caught), "error");
    }
  };

  return (
    <Page
      title="马拉松护照"
      meta="5K · 10K · 半马 · 全马完赛印章"
      back
      onBack={handleBack}
      right={
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={handleSyncCatalog} disabled={syncing}>
            <RefreshCw className={`size-4 ${syncing ? "animate-spin" : ""}`} aria-hidden />
            <span className="hidden sm:inline">{syncing ? "同步中…" : "更新赛事库"}</span>
          </Button>
          <Button size="sm" onClick={() => setStampOpen(true)}>
            <Plus className="size-4" aria-hidden />
            盖章录入
          </Button>
        </div>
      }
    >
      {error ? (
        <PageCard>
          <p className="text-subheadline text-error">{error}</p>
        </PageCard>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <PageCard className="p-4">
          <p className="text-caption1 text-text-muted">累计完赛</p>
          <p className="mt-1 text-title2 font-semibold tabular-nums text-text-primary">
            {loading ? "—" : passport?.total_finishes ?? 0}
            <span className="ml-1 text-caption1 font-normal text-text-secondary">场</span>
          </p>
        </PageCard>
        <PageCard className="p-4">
          <p className="text-caption1 text-text-muted">点亮城市</p>
          <p className="mt-1 text-title2 font-semibold tabular-nums text-text-primary">
            {loading ? "—" : passport?.cities_count ?? 0}
            <span className="ml-1 text-caption1 font-normal text-text-secondary">城</span>
          </p>
        </PageCard>
        <PageCard className="p-4">
          <p className="text-caption1 text-text-muted">覆盖国家/地区</p>
          <p className="mt-1 text-title2 font-semibold tabular-nums text-text-primary">
            {loading ? "—" : passport?.countries_count ?? 0}
            <span className="ml-1 text-caption1 font-normal text-text-secondary">个</span>
          </p>
        </PageCard>
        <PageCard className="p-4">
          <p className="text-caption1 text-text-muted">田协 A1 认证</p>
          <p className="mt-1 text-title2 font-semibold tabular-nums text-text-primary">
            {loading ? "—" : passport?.a1_certified_count ?? 0}
            <span className="ml-1 text-caption1 font-normal text-text-secondary">场</span>
          </p>
        </PageCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <PageCard className="p-4">
          <div className="flex items-center gap-2">
            <Trophy className="size-4 text-accent-strong" aria-hidden />
            <h2 className="text-headline font-semibold text-text-primary">四项最佳成绩（PB）</h2>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            {(passport?.personal_bests ?? []).map((pb) => (
              <div key={pb.distance_category} className="rounded-xl border border-border-subtle bg-surface-overlay/35 p-3">
                <p className="text-caption1 text-text-muted">
                  {DISTANCE_CATEGORY_LABELS[pb.distance_category]}
                </p>
                <p className="mt-1 text-title3 font-semibold tabular-nums text-text-primary">
                  {formatRaceClock(pb.time_s)}
                </p>
                <p className="mt-0.5 truncate text-caption1 text-text-secondary">
                  {pb.event_name ? `${pb.event_name} · ${pb.race_date}` : "尚无完赛记录"}
                </p>
              </div>
            ))}
          </div>
        </PageCard>

        <PageCard className="p-4">
          <div className="flex items-center gap-2">
            <Award className="size-4 text-accent-strong" aria-hidden />
            <h2 className="text-headline font-semibold text-text-primary">大满贯收集进度</h2>
          </div>
          <div className="mt-3 flex flex-col gap-3">
            {(passport?.series_progress ?? []).map((series) => {
              const pct = series.total_count > 0
                ? Math.round((series.completed_count / series.total_count) * 100)
                : 0;
              return (
                <div key={series.series_key} className="rounded-xl border border-border-subtle bg-surface-overlay/35 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-subheadline font-medium text-text-primary">{series.title}</span>
                    <span className="text-caption1 font-semibold tabular-nums text-accent-strong">
                      {series.completed_count} / {series.total_count}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-overlay">
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {syncStatus ? (
              <p className="text-caption1 text-text-muted">
                赛事目录已收录 {syncStatus.total_events} 场赛事 · {syncStatus.total_editions} 届信息
                {syncStatus.last_run?.finished_at
                  ? `（最近同步 ${syncStatus.last_run.finished_at.slice(0, 10)}）`
                  : ""}
              </p>
            ) : null}
          </div>
        </PageCard>
      </div>

      {(passport?.lit_cities.length ?? 0) > 0 ? (
        <PageCard className="p-4">
          <div className="flex items-center gap-2">
            <Compass className="size-4 text-accent-strong" aria-hidden />
            <h2 className="text-headline font-semibold text-text-primary">点亮城市足迹</h2>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {passport?.lit_cities.map((city) => (
              <span
                key={`${city.country_code ?? ""}-${city.city_zh}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface-overlay/40 px-3 py-1 text-caption1 text-text-primary"
              >
                <MapPin className="size-3.5 text-accent-strong" aria-hidden />
                {city.city_zh}
                <span className="text-caption1 text-text-muted">×{city.count}</span>
              </span>
            ))}
          </div>
        </PageCard>
      ) : null}

      <PageCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-headline font-semibold text-text-primary">电子完赛印章</h2>
          <div className="flex flex-wrap gap-1.5">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`min-h-8 rounded-full border px-3 text-caption1 ${
                  tab === item.id
                    ? "border-accent bg-accent/15 text-accent-strong"
                    : "border-border-default text-text-secondary"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {filteredStamps.length === 0 ? (
          <div className="mt-6 flex flex-col items-center gap-2 py-6 text-center">
            <p className="text-subheadline text-text-secondary">还没有对应的完赛印章</p>
            <p className="text-caption1 text-text-muted">
              点击右上角「盖章录入」，或在目标页完成比赛结案时自动盖章。
            </p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {filteredStamps.map((stamp) => (
              <div
                key={stamp.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-border-default bg-surface-overlay/30 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-accent/15 px-2 py-0.5 text-caption1 font-medium text-accent-strong">
                        {DISTANCE_CATEGORY_LABELS[stamp.distance_category]}
                      </span>
                      {stamp.a1_certified ? (
                        <span className="rounded-full border border-border-default px-2 py-0.5 text-caption1 text-text-secondary">
                          A1 认证
                        </span>
                      ) : null}
                      {stamp.series.includes("WMM") ? (
                        <span className="rounded-full border border-accent/40 px-2 py-0.5 text-caption1 text-accent-strong">
                          WMM
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-1.5 truncate text-headline font-semibold text-text-primary">
                      {stamp.event_name}
                    </h3>
                    <p className="mt-0.5 text-caption1 text-text-muted">
                      {stamp.race_date}
                      {stamp.city_zh ? ` · ${stamp.city_zh}` : ""}
                      {stamp.bib_number ? ` · 号码布 ${stamp.bib_number}` : ""}
                    </p>
                  </div>
                  <p className="shrink-0 text-title3 font-semibold tabular-nums text-text-primary">
                    {formatRaceClock(stamp.time_s)}
                  </p>
                </div>

                {stamp.notes ? (
                  <p className="text-caption1 text-text-secondary">{stamp.notes}</p>
                ) : null}

                <div className="flex items-center justify-between border-t border-border-subtle pt-2.5 text-caption1">
                  {stamp.activity_id ? (
                    <Link
                      href={`/activities/${stamp.activity_id}`}
                      className="inline-flex items-center gap-1 text-accent-strong hover:underline"
                    >
                      查看活动数据
                      <ExternalLink className="size-3.5" aria-hidden />
                    </Link>
                  ) : (
                    <span className="text-caption1 text-text-muted">手动录入 / 目标结案</span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDelete(stamp.id)}
                    aria-label="删除印章"
                    className="inline-flex items-center gap-1 text-caption1 text-text-muted hover:text-error"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    移除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </PageCard>

      <StampFormDialog open={stampOpen} onClose={() => setStampOpen(false)} onSaved={refresh} />
    </Page>
  );
}
