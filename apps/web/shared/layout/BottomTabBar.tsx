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
 * 移动端 / 平板竖屏底部 4 栏原生固定导航（< 1024px）：
 * 左「今日」→「训练」→「分析」→ 右「我的」；
 * 二级沉浸页（活动详情 / 力量工作台）自动隐藏底栏，让位给底部主操作条。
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
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-rail/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm select-none lg:hidden"
    >
      <div data-nav-row className="mx-auto grid h-16 max-w-lg grid-cols-4">
        {MOBILE_TAB_ENTRIES.map((entry) => {
          const active = activeId === entry.id;
          const Icon = entry.Icon;
          return (
            <Link
              key={entry.id}
              href={entry.href}
              data-indicator-key={entry.id}
              aria-current={active ? "page" : undefined}
              className={cn(
                "focus-ring tactile relative flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 px-1 text-caption1 transition-colors select-none",
                active
                  ? "font-semibold text-accent-strong"
                  : "font-medium text-text-muted hover:text-text-primary",
              )}
            >
              <span
                className={cn(
                  "grid h-7 w-12 place-items-center rounded-full transition-colors",
                  active ? "bg-tint-strain text-accent-strong" : "",
                )}
              >
                <Icon className="size-5 shrink-0" strokeWidth={active ? 2.25 : 1.75} aria-hidden="true" />
              </span>
              <span className="truncate leading-[1.3]">{entry.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
