/**
 * 训练工作区与详情回跳工具：
 * `/training` 为统一的「训练」主工作台（含本周今日决策舱 + 周/月日程 + 记录），
 * `/activities` 为单条活动详情路由，`/strength` 为极简力量记录台。
 */
export type TrainingTabId = "calendar" | "activities" | "strength";

export interface TrainingTab {
  readonly id: TrainingTabId;
  readonly label: string;
  readonly href: string;
}

export const TRAINING_TABS: readonly TrainingTab[] = [
  { id: "calendar", label: "训练", href: "/training" },
  { id: "activities", label: "记录", href: "/training?view=log" },
  { id: "strength", label: "力量", href: "/strength" },
] as const;

export function activeTrainingTabFromPath(pathname: string): TrainingTabId | null {
  if (
    pathname === "/training" ||
    pathname.startsWith("/training/") ||
    pathname === "/calendar" ||
    pathname.startsWith("/calendar/")
  ) {
    return "calendar";
  }
  if (pathname === "/activities" || pathname.startsWith("/activities/")) return "activities";
  if (pathname === "/strength" || pathname.startsWith("/strength/")) return "strength";
  return null;
}

export function activityDetailUrl(activityId: string, returnTo: string): string {
  return `/activities/${encodeURIComponent(activityId)}?${new URLSearchParams({ returnTo })}`;
}

export function trainingReturnUrl(value: string | null): string | null {
  if (!value) return null;
  if (value === "/" || value.startsWith("/?")) return value;
  for (const prefix of [
    "/training",
    "/calendar",
    "/activities",
    "/strength",
    "/analysis",
    "/goals",
    "/passport",
    "/me",
    "/settings",
  ]) {
    if (value === prefix || value.startsWith(`${prefix}?`)) return value;
  }
  return null;
}

export type StrengthTabId = "log" | "analytics";

export function resolveStrengthTab(raw: string | null): StrengthTabId {
  return raw === "analytics" ? "analytics" : "log";
}

export function strengthTabUrl(tab: StrengthTabId, date?: string | null): string {
  if (tab === "analytics") {
    return "/analysis?tab=strength";
  }
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  const q = params.toString();
  return q ? `/strength?${q}` : "/strength";
}

export function strengthLogUrl(
  date?: string | null,
  activityId?: string | null,
  returnTo?: string | null,
): string {
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  if (activityId) params.set("activityId", activityId);
  if (returnTo && returnTo !== "/training") params.set("returnTo", returnTo);
  const q = params.toString();
  return q ? `/strength?${q}` : "/strength";
}
