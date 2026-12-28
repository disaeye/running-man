import type { ComponentType, SVGProps } from "react";
import { BarChart3, CalendarDays, Clock, MessageCircle, User } from "lucide-react";

export type NavId = "today" | "training" | "analysis" | "coach" | "me";

export interface NavEntry {
  readonly id: NavId;
  readonly label: string;
  readonly href: string;
  readonly Icon: ComponentType<SVGProps<SVGSVGElement>>;
  readonly mobile: "tab" | "more";
}

/**
 * 主导航 — 5 栏 MECE 清晰心智模型：
 * 今日 (/) · 训练 (/training) · 趋势 (/analysis) · 教练 (/agent) · 我的 (/me)。
 * 设置 (/settings) 为从「我的」或桌面侧栏进入的二级配置页。
 */
export const NAV_ENTRIES: readonly NavEntry[] = [
  { id: "today", label: "今日", href: "/", Icon: Clock, mobile: "tab" },
  { id: "training", label: "训练", href: "/training", Icon: CalendarDays, mobile: "tab" },
  { id: "analysis", label: "趋势", href: "/analysis", Icon: BarChart3, mobile: "tab" },
  { id: "coach", label: "教练", href: "/agent", Icon: MessageCircle, mobile: "tab" },
  { id: "me", label: "我的", href: "/me", Icon: User, mobile: "tab" },
] as const;

export const MOBILE_TAB_ENTRIES: readonly NavEntry[] = NAV_ENTRIES.filter((e) => e.mobile === "tab");
export const MOBILE_MORE_ENTRIES: readonly NavEntry[] = NAV_ENTRIES.filter((e) => e.mobile === "more");

export function isImmersiveRoute(pathname: string): boolean {
  return (
    pathname.startsWith("/activities/") ||
    pathname === "/strength" ||
    pathname.startsWith("/strength/") ||
    pathname === "/console/agent" ||
    pathname.startsWith("/console/agent/")
  );
}

export function activeNavFromPath(pathname: string): NavId | null {
  if (pathname === "/") return "today";
  if (pathname === "/agent" || pathname.startsWith("/agent/") || pathname.startsWith("/console/agent")) {
    return "coach";
  }
  if (
    pathname === "/training" ||
    pathname.startsWith("/training/") ||
    pathname === "/calendar" ||
    pathname.startsWith("/calendar/") ||
    pathname === "/activities" ||
    pathname.startsWith("/activities/") ||
    pathname === "/strength" ||
    pathname.startsWith("/strength/")
  ) {
    return "training";
  }
  if (pathname === "/analysis" || pathname.startsWith("/analysis/")) return "analysis";
  if (
    pathname === "/me" ||
    pathname.startsWith("/me/") ||
    pathname === "/settings" ||
    pathname.startsWith("/settings/") ||
    pathname === "/goals" ||
    pathname.startsWith("/goals/") ||
    pathname === "/passport" ||
    pathname.startsWith("/passport/")
  ) {
    return "me";
  }
  return null;
}
