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
 * 采用原生磨砂玻璃底栏与滑动高亮胶囊，二级沉浸页自动隐藏底栏。
 */
export function BottomTabBar() {
  const pathname = usePathname();
  if (isImmersiveRoute(pathname)) return null;
  const activeId = activeNavFromPath(pathname);
  const activeIndex = MOBILE_TAB_ENTRIES.findIndex((entry) => entry.id === activeId);

  return (
    <nav
      aria-label="移动端主导航"
      data-shell-region="bottom"
      data-layout-token="mobile-nav"
      data-safe-area="bottom"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle/75 bg-rail/88 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 select-none lg:hidden"
    >
      <div data-nav-row className="relative mx-auto grid h-16 max-w-lg grid-cols-4">
        {activeIndex >= 0 ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/4 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
            style={{ transform: `translate3d(${activeIndex * 100}%, 0, 0)` }}
          >
            <span className="mx-auto mt-1.5 block h-7 w-12 rounded-full bg-tint-strain transition-opacity duration-150" />
          </div>
        ) : null}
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
                "focus-ring tactile relative z-10 flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 px-1 text-caption1 transition-colors select-none active:scale-95",
                active
                  ? "font-semibold text-accent-strong"
                  : "font-medium text-text-muted hover:text-text-primary",
              )}
            >
              <span
                className={cn(
                  "grid h-7 w-12 place-items-center rounded-full transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
                  active ? "scale-105 text-accent-strong" : "scale-100",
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
