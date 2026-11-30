"use client";

import type { ProfileSectionId } from "@shared/config/canonical-routes";
import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { NO_VALUE } from "@shared/lib/use-data-state";

export const PROFILE_SECTIONS: readonly {
  readonly id: ProfileSectionId;
  readonly label: string;
  readonly mobileLabel: string;
}[] = [
  { id: "training", label: "生理参数与区间", mobileLabel: "生理区间" },
  { id: "data", label: "数据源与同步", mobileLabel: "同步与动作" },
  { id: "gear", label: "跑鞋与比赛台账", mobileLabel: "装备赛事" },
  { id: "account", label: "外观与账号安全", mobileLabel: "账号偏好" },
];

interface ProfileSidebarCardProps {
  readonly activeSection: ProfileSectionId;
  readonly onSelectSection: (next: ProfileSectionId) => void;
  readonly name: string | null | undefined;
  readonly gradeLabel: string | null;
  readonly sportLabel: string;
  readonly weeklyDays: number | null | undefined;
  readonly bodyNotes: readonly (string | null)[];
  readonly connected: boolean;
  readonly lastSyncText: string;
}

export function ProfileSidebarCard({
  activeSection,
  onSelectSection,
  name,
  gradeLabel,
  sportLabel,
  weeklyDays,
  bodyNotes,
  connected,
  lastSyncText,
}: ProfileSidebarCardProps) {
  const cleanNotes = bodyNotes.filter((item): item is string => Boolean(item));
  const initial = name?.trim().slice(0, 1) || "跑";

  return (
    <div className="space-y-3">
      <Card tone="dark" className="gap-3">
        <div className="flex items-center gap-3">
          <div className="num grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface-dark-elevated text-title3 font-semibold text-on-dark ring-2 ring-border-dark">
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="truncate text-title3 font-semibold text-on-dark">{name?.trim() || "未设置姓名"}</h2>
              {gradeLabel ? <Badge dot variant="dark">{gradeLabel}</Badge> : null}
            </div>
            <p className="mt-0.5 text-caption1 text-on-dark-soft">
              {sportLabel} · {weeklyDays != null ? `每周 ${weeklyDays} 天` : `训练天数${NO_VALUE}`}
            </p>
          </div>
        </div>

        {cleanNotes.length > 0 ? (
          <div className="num flex flex-wrap gap-x-3 gap-y-1 border-t border-border-dark pt-2.5 text-caption1 text-on-dark-soft">
            {cleanNotes.map((item) => <span key={item}>{item}</span>)}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-dark pt-2.5 text-caption1 text-on-dark-soft">
          <span className="shrink-0 whitespace-nowrap">Intervals.icu</span>
          <Badge dot variant={connected ? "success" : "dark"} className="shrink-0 whitespace-nowrap">
            {connected ? `已连接 · ${lastSyncText}` : "未连接"}
          </Badge>
        </div>
      </Card>

      <Card padding="sm" className="hidden lg:flex">
        <nav aria-label="设置分区" className="flex flex-col gap-1">
          {PROFILE_SECTIONS.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onSelectSection(item.id)}
                className={`focus-ring tactile flex min-h-10 items-center justify-between rounded-lg px-3 text-left text-subheadline transition-colors ${
                  active
                    ? "bg-tint-strain font-semibold text-accent-strong"
                    : "text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                }`}
              >
                <span>{item.label}</span>
                {active ? <span className="h-4 w-1 shrink-0 rounded-full bg-primary" aria-hidden="true" /> : null}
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
          options={PROFILE_SECTIONS.map((s) => ({ value: s.id, label: s.mobileLabel }))}
          value={activeSection}
          onChange={onSelectSection}
        />
      </div>
    </div>
  );
}
