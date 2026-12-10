import type { ComponentType, SVGProps } from "react";
import { CalendarDays, Compass, LineChart, User } from "lucide-react";

export type NavId = "today" | "training" | "analysis" | "me";

export interface NavEntry {
  readonly id: NavId;
  readonly label: string;
  readonly href: string;
  readonly Icon: ComponentType<SVGProps<SVGSVGElement>>;
  readonly mobile: "tab" | "more";
}

/**
 * 主导航 — 4 栏中国移动端原生心智（MECE）：
 * 今日 (/) · 训练 (/training) · 分析 (/analysis) · 我的 (/me · 收编资料/PB/装备/同步/设置)。
 * 赛季目标融入今日备赛卡与训练页头，独立详情保留在 /goals。
 */
export const NAV_ENTRIES: readonly NavEntry[] = [
  { id: "today", label: "今日", href: "/", Icon: Compass, mobile: "tab" },
  { id: "training", label: "训练", href: "/training", Icon: CalendarDays, mobile: "tab" },
  { id: "analysis", label: "分析", href: "/analysis", Icon: LineChart, mobile: "tab" },
  { id: "me", label: "我的", href: "/me", Icon: User, mobile: "tab" },
] as const;

export const MOBILE_TAB_ENTRIES: readonly NavEntry[] = NAV_ENTRIES.filter((e) => e.mobile === "tab");
export const MOBILE_MORE_ENTRIES: readonly NavEntry[] = NAV_ENTRIES.filter((e) => e.mobile === "more");

export function isImmersiveRoute(pathname: string): boolean {
  return (
    pathname.startsWith("/activities/") ||
    pathname === "/strength" ||
    pathname.startsWith("/strength/") ||
    pathname === "/agent" ||
    pathname.startsWith("/agent/") ||
    pathname === "/console/agent" ||
    pathname.startsWith("/console/agent/")
  );
}

export function activeNavFromPath(pathname: string): NavId | null {
  if (pathname === "/" || pathname === "/agent" || pathname.startsWith("/agent/")) return "today";
  if (
    pathname === "/me" ||
    pathname.startsWith("/me/") ||
    pathname === "/settings" ||
    pathname.startsWith("/settings/") ||
    pathname === "/profile" ||
    pathname.startsWith("/profile/") ||
    pathname === "/console/agent" ||
    pathname.startsWith("/console/agent/")
  ) {
    return "me";
  }
  if (
    pathname === "/training" ||
    pathname.startsWith("/training/") ||
    pathname === "/calendar" ||
    pathname.startsWith("/calendar/") ||
    pathname === "/activities" ||
    pathname.startsWith("/activities/") ||
    pathname === "/strength" ||
    pathname.startsWith("/strength/") ||
    pathname === "/goals" ||
    pathname.startsWith("/goals/")
  ) {
    return "training";
  }
  const entry = NAV_ENTRIES.find(
    (e) => e.href !== "/" && (pathname === e.href || pathname.startsWith(`${e.href}/`)),
  );
  return entry ? entry.id : null;
}
