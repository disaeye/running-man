import type { ComponentType, SVGProps } from "react";
import { BarChart3, Clock, MessageCircle, TrendingUp } from "lucide-react";

export type NavId = "today" | "training" | "analysis" | "coach";

export interface NavEntry {
  readonly id: NavId;
  readonly label: string;
  readonly href: string;
  readonly Icon: ComponentType<SVGProps<SVGSVGElement>>;
  readonly mobile: "tab" | "more";
}

/**
 * 主导航 — 4 栏原生移动端心智（MECE）：
 * 今日 (/) · 记录 (/training) · 趋势 (/analysis) · 教练 (/agent)。
 * 个人中心 (/me)、赛事目标 (/goals) 与力量 (/strength) 统一从顶栏右上角入口与桌面侧栏进入。
 */
export const NAV_ENTRIES: readonly NavEntry[] = [
  { id: "today", label: "今日", href: "/", Icon: Clock, mobile: "tab" },
  { id: "training", label: "记录", href: "/training?view=log", Icon: TrendingUp, mobile: "tab" },
  { id: "analysis", label: "趋势", href: "/analysis", Icon: BarChart3, mobile: "tab" },
  { id: "coach", label: "教练", href: "/agent", Icon: MessageCircle, mobile: "tab" },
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
  if (pathname === "/agent" || pathname.startsWith("/agent/")) return "coach";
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
  if (pathname === "/analysis" || pathname.startsWith("/analysis/")) return "analysis";
  return null;
}
