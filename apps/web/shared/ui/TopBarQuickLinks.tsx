"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings, Target } from "lucide-react";

interface TopBarQuickLinksProps {
  /** 是否显示目标入口图标（首页已有目标倒计时胶囊时可隐藏以防重复）。 */
  readonly showGoals?: boolean;
  readonly showProfile?: boolean;
}

/**
 * 顶栏辅助快捷入口（按需挂载，避免在已有底部 5 栏导航的一级页重复堆叠设置图标）。
 */
export function TopBarQuickLinks({
  showGoals = true,
  showProfile = false,
}: TopBarQuickLinksProps) {
  const pathname = usePathname();
  const onGoals = pathname === "/goals" || pathname.startsWith("/goals/");
  const onSettings = pathname === "/settings" || pathname.startsWith("/settings/");

  if (!showGoals && !showProfile) return null;

  return (
    <div className="flex shrink-0 items-center gap-2">
      {showGoals ? (
        <Link
          href="/goals"
          aria-label="赛季目标"
          title="赛季目标与周期"
          className={`focus-ring tactile inline-flex size-9 items-center justify-center rounded-full border transition-colors ${
            onGoals
              ? "border-primary/45 bg-surface-active text-primary"
              : "border-border-subtle bg-surface-card text-text-secondary hover:bg-surface-active hover:text-text-primary"
          }`}
        >
          <Target className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
      {showProfile ? (
        <Link
          href="/settings"
          aria-label="设置"
          title="系统设置"
          className={`focus-ring tactile inline-flex size-9 items-center justify-center rounded-full border transition-colors ${
            onSettings
              ? "border-primary/45 bg-surface-active text-primary"
              : "border-border-subtle bg-surface-card text-text-secondary hover:bg-surface-active hover:text-text-primary"
          }`}
        >
          <Settings className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}
