"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Award, Dumbbell, Flag, Settings, User } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { activeNavFromPath, NAV_ENTRIES } from "@shared/config/nav-config";
import { useIsDesktop } from "@shared/lib/use-breakpoint";
import { ThemeToggle } from "@shared/ui/ThemeToggle";

const PRIMARY_DESKTOP_ENTRIES = NAV_ENTRIES.filter((entry) => entry.id !== "me");

/**
 * 桌面端固定左侧工作台导航栏（>= 1024px 展示，固定 216px 宽）。
 * 上区为日常训练主链路（今日 · 训练 · 趋势 · 教练），下区为跑者资产与系统设置。
 */
export function SidebarNav() {
  const isDesktop = useIsDesktop();
  const pathname = usePathname();
  const activeId = activeNavFromPath(pathname);
  const inMe = pathname === "/me" || pathname.startsWith("/me/");
  const inSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  const inGoals = pathname === "/goals" || pathname.startsWith("/goals/");
  const inPassport = pathname === "/passport" || pathname.startsWith("/passport/");
  const inStrength = pathname === "/strength" || pathname.startsWith("/strength/");

  if (!isDesktop) return null;

  return (
    <aside
      data-testid="sidebar"
      aria-label="侧边导航栏"
      className="hidden w-[216px] shrink-0 border-r border-border-subtle bg-rail text-text-primary select-none lg:block"
    >
      <div className="sticky top-0 flex h-dvh flex-col justify-between px-3 py-4">
        <div className="space-y-6">
          <div className="flex min-h-10 items-center gap-2.5 rounded-xl px-2 text-text-primary">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-on-primary shadow-[var(--shadow-card)]">
              <Activity className="size-4" aria-hidden="true" />
            </span>
            <span className="text-headline font-bold tracking-tight whitespace-nowrap">
              Running Man
            </span>
          </div>

          <nav className="space-y-1.5" aria-label="主导航">
            {PRIMARY_DESKTOP_ENTRIES.map((entry) => {
              const active =
                activeId === entry.id && !inMe && !inSettings && !inGoals && !inPassport && !inStrength;
              const Icon = entry.Icon;
              return (
                <div key={entry.id} className="space-y-1.5">
                  <Link
                    href={entry.href}
                    prefetch
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "focus-ring tactile flex min-h-10 items-center gap-2.5 rounded-xl px-2.5 text-subheadline transition-colors",
                      active
                        ? "bg-tint-strain font-semibold text-accent-strong"
                        : "text-text-secondary hover:bg-surface-subtle hover:text-text-primary",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-lg transition-colors",
                        active
                          ? "bg-primary text-on-primary shadow-[var(--shadow-card)]"
                          : "bg-surface-subtle text-text-muted",
                      )}
                    >
                      <Icon className="size-3.5" aria-hidden="true" />
                    </span>
                    <span className="flex-1 truncate">{entry.label}</span>
                  </Link>
                  {entry.id === "training" ? (
                    <Link
                      href="/strength"
                      prefetch
                      aria-current={inStrength ? "page" : undefined}
                      className={cn(
                        "focus-ring tactile flex min-h-10 items-center gap-2.5 rounded-xl px-2.5 text-subheadline transition-colors",
                        inStrength
                          ? "bg-tint-strain font-semibold text-accent-strong"
                          : "text-text-secondary hover:bg-surface-subtle hover:text-text-primary",
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-7 shrink-0 place-items-center rounded-lg transition-colors",
                          inStrength
                            ? "bg-primary text-on-primary shadow-[var(--shadow-card)]"
                            : "bg-surface-subtle text-text-muted",
                        )}
                      >
                        <Dumbbell className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="flex-1 truncate">力量</span>
                    </Link>
                  ) : null}
                </div>
              );
            })}
          </nav>
        </div>

        <div className="space-y-1.5 border-t border-border-subtle pt-3">
          <p className="px-2 pb-0.5 text-caption1 font-medium text-text-muted">资产与设置</p>
          <Link
            href="/me"
            prefetch
            data-testid="sidebar-me-link"
            aria-current={inMe ? "page" : undefined}
            className={cn(
              "focus-ring tactile flex min-h-10 items-center justify-between rounded-lg px-3 text-caption1 font-medium transition-colors",
              inMe
                ? "bg-tint-strain font-semibold text-accent-strong"
                : "bg-surface-subtle text-text-secondary hover:bg-surface-overlay hover:text-text-primary",
            )}
          >
            <span>我的档案与跑鞋</span>
            <User className="size-3.5 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            href="/goals"
            prefetch
            data-testid="sidebar-goals-link"
            aria-current={inGoals ? "page" : undefined}
            className={cn(
              "focus-ring tactile flex min-h-10 items-center justify-between rounded-lg px-3 text-caption1 font-medium transition-colors",
              inGoals
                ? "bg-tint-strain font-semibold text-accent-strong"
                : "bg-surface-subtle text-text-secondary hover:bg-surface-overlay hover:text-text-primary",
            )}
          >
            <span>赛季目标与周期</span>
            <Flag className="size-3.5 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            href="/passport"
            prefetch
            data-testid="sidebar-passport-link"
            aria-current={inPassport ? "page" : undefined}
            className={cn(
              "focus-ring tactile flex min-h-10 items-center justify-between rounded-lg px-3 text-caption1 font-medium transition-colors",
              inPassport
                ? "bg-tint-strain font-semibold text-accent-strong"
                : "bg-surface-subtle text-text-secondary hover:bg-surface-overlay hover:text-text-primary",
            )}
          >
            <span>马拉松护照</span>
            <Award className="size-3.5 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            href="/settings"
            prefetch
            data-testid="sidebar-settings-link"
            aria-current={inSettings ? "page" : undefined}
            className={cn(
              "focus-ring tactile flex min-h-10 items-center justify-between rounded-lg px-3 text-caption1 font-medium transition-colors",
              inSettings
                ? "bg-tint-strain font-semibold text-accent-strong"
                : "bg-surface-subtle text-text-secondary hover:bg-surface-overlay hover:text-text-primary",
            )}
          >
            <span>系统设置</span>
            <Settings className="size-3.5 shrink-0" aria-hidden="true" />
          </Link>

          <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1">
            <span className="text-caption1 text-text-muted">外观主题</span>
            <ThemeToggle tone="light" />
          </div>
        </div>
      </div>
    </aside>
  );
}
