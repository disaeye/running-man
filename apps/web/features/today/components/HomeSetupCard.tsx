"use client";

import Link from "next/link";
import { Card } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import type { UserProfile } from "@shared/lib/auth";
import { countRecordedThresholds } from "@features/settings/lib/thresholds";

interface Props {
  readonly connection: "loading" | "error" | "connected" | "disconnected";
  readonly lastSync: string | null;
  readonly profile: UserProfile | null;
  readonly syncing?: boolean;
  readonly onSync?: () => void;
}

export function HomeSetupCard({ connection, lastSync, profile, syncing = false, onSync }: Props) {
  const recorded = countRecordedThresholds(profile);
  const connectedWithNoData = connection === "connected";

  return (
    <Card padding="lg" data-testid="home-starting-point" className="space-y-4">
      <div>
        <h2 className="text-title2 font-semibold text-text-primary">
          {connectedWithNoData ? "已连接，还没有同步到训练数据" : "还没有训练数据"}
        </h2>
        <p className="mt-1 text-subheadline text-text-secondary">
          连接 Intervals.icu 或添加训练后显示今日状态与课表。
        </p>
      </div>

      <div className="divide-y divide-border-subtle border-t border-border-subtle">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-subheadline font-medium text-text-primary">
              {connectedWithNoData ? "Intervals.icu 已连接" : "连接数据源"}
            </p>
            <p className="mt-0.5 text-caption1 text-text-muted">
              {connectedWithNoData
                ? lastSync
                  ? `最近同步 ${lastSync.slice(0, 10)}`
                  : "可同步近 30 天记录"
                : "同步历史活动、心率流与睡眠数据"}
            </p>
          </div>
          {connectedWithNoData && onSync ? (
            <Button type="button" size="sm" disabled={syncing} onClick={onSync}>
              {syncing ? "同步中" : "立即同步"}
            </Button>
          ) : (
            <Button asChild size="sm" variant="secondary">
              <Link href="/settings?section=data">去连接</Link>
            </Button>
          )}
        </div>

        {recorded < 4 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-subheadline font-medium text-text-primary">
                {recorded === 0 ? "配置生理阈值" : `完善阈值参数（${recorded}/4）`}
              </p>
              <p className="mt-0.5 text-caption1 text-text-muted">
                用于划定五区区间与计算 TSS
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link href="/settings?section=physiology#thresholds">前往填写</Link>
            </Button>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-subheadline font-medium text-text-primary">设定目标与课表</p>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link href="/goals">前往目标</Link>
          </Button>
        </div>
      </div>
    </Card>
  );
}
