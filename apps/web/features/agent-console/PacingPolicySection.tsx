"use client";

import { Input } from "@shared/ui/input";

export function PacingPolicySection({
  dailyCap,
  quietStart,
  quietEnd,
  minGapMinutes,
  onDailyCapChange,
  onQuietStartChange,
  onQuietEndChange,
  onMinGapMinutesChange,
}: {
  readonly dailyCap: string;
  readonly quietStart: string;
  readonly quietEnd: string;
  readonly minGapMinutes: string;
  readonly onDailyCapChange: (v: string) => void;
  readonly onQuietStartChange: (v: string) => void;
  readonly onQuietEndChange: (v: string) => void;
  readonly onMinGapMinutesChange: (v: string) => void;
}) {
  return (
    <div className="space-y-3 border-t border-border-subtle pt-4">
      <div className="space-y-0.5">
        <p className="text-subheadline font-semibold text-text-primary">主动触达频控与静默时段</p>
        <p className="text-caption1 text-text-muted">事实事件与销户清理不受频控限制</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
          <span>每日主动提醒上限</span>
          <Input type="number" min={1} max={10} value={dailyCap} onChange={(e) => onDailyCapChange(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
          <span>静默开始 (0–23 点)</span>
          <Input type="number" min={0} max={23} value={quietStart} onChange={(e) => onQuietStartChange(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
          <span>静默结束 (0–23 点)</span>
          <Input type="number" min={0} max={23} value={quietEnd} onChange={(e) => onQuietEndChange(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
          <span>最小提醒间隔 (分钟)</span>
          <Input type="number" min={1} max={1440} value={minGapMinutes} onChange={(e) => onMinGapMinutesChange(e.target.value)} />
        </label>
      </div>
    </div>
  );
}
