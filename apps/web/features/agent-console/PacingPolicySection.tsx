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
    <div className="space-y-2 border-t border-border-subtle pt-3">
      <p className="text-caption1 font-semibold text-text-secondary">主动触达频控与静默时段（事实事件与销户永不丢弃）</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-caption1 text-text-secondary">
          <span>每日主动提醒上限</span>
          <Input type="number" min={1} max={10} value={dailyCap} onChange={(e) => onDailyCapChange(e.target.value)} />
        </label>
        <label className="space-y-1 text-caption1 text-text-secondary">
          <span>静默开始小时 (0–23)</span>
          <Input type="number" min={0} max={23} value={quietStart} onChange={(e) => onQuietStartChange(e.target.value)} />
        </label>
        <label className="space-y-1 text-caption1 text-text-secondary">
          <span>静默结束小时 (0–23)</span>
          <Input type="number" min={0} max={23} value={quietEnd} onChange={(e) => onQuietEndChange(e.target.value)} />
        </label>
        <label className="space-y-1 text-caption1 text-text-secondary">
          <span>两次提醒最小间隔（分钟）</span>
          <Input type="number" min={1} max={1440} value={minGapMinutes} onChange={(e) => onMinGapMinutesChange(e.target.value)} />
        </label>
      </div>
    </div>
  );
}
