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
 * 全站一级页统一顶栏右侧快捷入口：
 * 与「今日 (/)」同源的 36px 圆形 OLED 图标按钮，确保任意 Tab 一键直达「目标 (/goals)」与「我的 (/me)」。
 */
export function TopBarQuickLinks({
  showGoals = true,
  showProfile = true,
}: TopBarQuickLinksProps) {
  const pathname = usePathname();
  const onGoals = pathname === "/goals" || pathname.startsWith("/goals/");
  const onMe = pathname === "/me" || pathname.startsWith("/me/");

  return (
    <div className="flex shrink-0 items-center gap-2">
      {showGoals ? (
        <Link
          href="/goals"
          aria-label="赛事目标"
          title="赛事与训练目标"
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
          href="/me"
          aria-label="个人中心与设置"
          title="个人中心与设置"
          className={`focus-ring tactile inline-flex size-9 items-center justify-center rounded-full border transition-colors ${
            onMe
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
