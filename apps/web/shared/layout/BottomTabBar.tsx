"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@shared/lib/utils";
import {
  activeNavFromPath,
  isImmersiveRoute,
  MOBILE_TAB_ENTRIES,
} from "@shared/config/nav-config";

/**
 * 移动端 / 平板竖屏底部 5 栏原生固定导航（< 1024px）：
 * 今日 (/) · 训练 (/training) · 趋势 (/analysis) · 教练 (/agent) · 我的 (/me)。
 * 采用极简磨砂暗黑底栏，二级沉浸详情页自动隐藏。
 */
export function BottomTabBar() {
  const pathname = usePathname();
  if (isImmersiveRoute(pathname)) return null;
  const activeId = activeNavFromPath(pathname);

  return (
    <nav
      aria-label="移动端主导航"
      data-shell-region="bottom"
      data-layout-token="mobile-nav"
      data-safe-area="bottom"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-rail/96 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl select-none lg:hidden"
    >
      <div data-nav-row className="mx-auto grid h-16 max-w-lg grid-cols-5">
        {MOBILE_TAB_ENTRIES.map((entry) => {
          const active = activeId === entry.id;
          const Icon = entry.Icon;
          return (
            <Link
              key={entry.id}
              href={entry.href}
              prefetch
              data-indicator-key={entry.id}
              aria-current={active ? "page" : undefined}
              className={cn(
                "focus-ring tactile flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 px-1 text-caption1 transition-colors select-none active:scale-95",
                active
                  ? "font-semibold text-text-primary"
                  : "font-medium text-text-muted hover:text-text-secondary",
              )}
            >
              <Icon className="size-5 shrink-0" strokeWidth={active ? 2.15 : 1.75} aria-hidden="true" />
              <span className="truncate leading-[1.25]">{entry.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
