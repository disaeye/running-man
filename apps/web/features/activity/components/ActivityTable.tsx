"use client";

import { EmptyState } from "@shared/ui/EmptyState";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { DataTable, type DataColumn } from "@shared/ui/DataTable";
import { Badge } from "@shared/ui/Badge";
import { SportGlyph } from "@shared/ui/SportGlyph";
import { MiniRouteThumbnail } from "./MiniRouteThumbnail";
import { ListPager } from "@shared/ui/ListPager";
import { Card } from "@shared/ui/Card";
import { formatDistance, formatDuration, formatDate, formatPace } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import type { ActivitySummary } from "@shared/types/activity";
import type { SessionClassificationItem } from "@features/activity/hooks/useSessionClassifications";
import { activityDetailUrl } from "@shared/config/training-nav";
import { getSportConfig } from "@shared/config/sport-config";
import { useSessionClassifications } from "@features/activity/hooks/useSessionClassifications";
import { activityDisplayName } from "@features/activity/lib/activity-display-name";
import { sharedElementStyle } from "@shared/lib/shared-element";
import { toneStyle, workoutDomainFromActivity } from "@features/calendar/lib/workout-tone";
import { ActivitySummaryRow } from "@features/activity/components/ActivitySummaryRow";

const PAGE_SIZE = 20;

interface ActivityTableProps {
  readonly activities: ActivitySummary[];
  readonly classifications?: ReadonlyMap<string, SessionClassificationItem>;
  readonly loading: boolean;
  readonly error: string | null;
  readonly returnPathBase?: string;
}

export function ActivityTable({
  activities,
  classifications,
  loading,
  error,
  returnPathBase = "/training?view=log",
}: ActivityTableProps) {
  const router = useRouter();
  const { byActivityId } = useSessionClassifications(
    undefined,
    undefined,
    classifications === undefined,
  );
  const searchParams = useSearchParams();
  const pageParam = Number(searchParams.get("page") ?? "0");
  const page = Number.isInteger(pageParam) && pageParam >= 0 ? pageParam : 0;
  const totalPages = Math.max(1, Math.ceil(activities.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageData = activities.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const buildUrlWithParams = (nextPage: number) => {
    const params = new URLSearchParams(searchParams);
    if (returnPathBase.includes("view=log")) params.set("view", "log");
    if (nextPage === 0) params.delete("page");
    else params.set("page", String(nextPage));
    const q = params.toString();
    return q ? `/training?${q}` : "/training";
  };

  const activityHref = (activityId: string) =>
    activityDetailUrl(activityId, buildUrlWithParams(safePage));

  const setPage = (nextPage: number) => {
    router.replace(buildUrlWithParams(nextPage), { scroll: false });
  };

  const getCls = (id: string) => classifications?.get(id) ?? byActivityId.get(id);

  if (error) {
    return (
      <Card padding="lg" id="activities" data-testid="activity-table">
        <p className="text-center text-subheadline text-error">{error}</p>
      </Card>
    );
  }
  if (loading) {
    return (
      <Card padding="lg" id="activities" data-testid="activity-table">
        <p className="text-center text-subheadline text-text-muted">加载训练记录…</p>
      </Card>
    );
  }

  const columns: readonly DataColumn<ActivitySummary>[] = [
    {
      key: "date",
      header: "日期",
      sortValue: (row) => row.start_time,
      render: (row) => (
        <span className="num whitespace-nowrap text-text-secondary">{formatDate(row.start_time)}</span>
      ),
    },
    {
      key: "name",
      header: "训练名称",
      sortValue: (row) => activityDisplayName(row, getCls(row.activity_id)),
      render: (row) => (
        <div className="flex items-center gap-2">
          <SportGlyph sport={row.sport} className="text-text-muted" />
          <Link
            href={activityHref(row.activity_id)}
            className="focus-ring truncate font-medium text-text-primary hover:text-accent-strong hover:underline"
            title={activityDisplayName(row, getCls(row.activity_id))}
            // PC 表格与移动卡片都要成对，否则桌面端点进去只是整页淡入。
            style={sharedElementStyle("activity-title", row.activity_id)}
          >
            {activityDisplayName(row, getCls(row.activity_id))}
          </Link>
          <MiniRouteThumbnail polyline={row.summary_polyline} sportColor={getSportConfig(row.sport).color} compact />
        </div>
      ),
    },
    {
      key: "type",
      header: "分类",
      render: (row) => {
        const clsName = getCls(row.activity_id)?.session_classification.display_name;
        const cfg = getSportConfig(row.sport);
        const domain = workoutDomainFromActivity(row, clsName);
        const badgeVariant = row.is_race ? "warning" : toneStyle(domain).badge;
        return (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Badge
              dot
              variant={badgeVariant}
              data-testid={clsName ? "activity-table-classification" : undefined}
            >
              {clsName ?? cfg.label}
            </Badge>
          </span>
        );
      },
    },
    {
      key: "distance",
      header: "距离",
      align: "right",
      sortValue: (row) => row.distance_m ?? -1,
      render: (row) =>
        getSportConfig(row.sport).isStrength ? NO_VALUE : formatDistance(row.distance_m),
    },
    {
      key: "duration",
      header: "用时",
      align: "right",
      sortValue: (row) => row.duration_s ?? -1,
      render: (row) => formatDuration(row.duration_s),
    },
    {
      key: "pace",
      header: "配速",
      align: "right",
      sortValue: (row) => row.avg_speed ?? -1,
      render: (row) =>
        getSportConfig(row.sport).isStrength ? NO_VALUE : formatPace(row.avg_speed),
    },
    {
      key: "hr",
      header: "心率",
      align: "right",
      sortValue: (row) => row.avg_hr ?? -1,
      render: (row) => (row.avg_hr != null ? `${Math.round(row.avg_hr)}` : NO_VALUE),
    },
    {
      key: "tss",
      header: "TSS",
      align: "right",
      sortValue: (row) => row.tss ?? -1,
      render: (row) => (row.tss != null ? `${Math.round(row.tss)}` : NO_VALUE),
    },
  ];

  return (
    <div id="activities" data-testid="activity-table" className="space-y-3">
      <DataTable
        rows={pageData}
        rowKey={(row) => row.activity_id}
        columns={columns}
        initialSortKey="date"
        initialSortDir="desc"
        stagger
        onRowClick={(row) => router.push(activityHref(row.activity_id))}
        renderMobileRow={(row) => (
          <ActivitySummaryRow
            activity={row}
            classification={getCls(row.activity_id)}
            href={activityHref(row.activity_id)}
          />
        )}
        empty={
          <Card padding="lg">
            <EmptyState variant="inline" title="所选范围内暂无活动记录" />
          </Card>
        }
      />
      {totalPages > 1 ? (
        <ListPager
          page={safePage}
          totalPages={totalPages}
          totalItems={activities.length}
          onPageChange={setPage}
        />
      ) : null}
    </div>
  );
}
