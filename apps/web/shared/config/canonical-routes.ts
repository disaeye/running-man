/**
 * Canonical route model — single source of truth for URL normalization.
 */

export type AnalysisTabId = "load" | "performance" | "strength" | "body";
export type AnalysisPageTab = AnalysisTabId;
export type CalendarViewId = "week" | "month" | "log";
export type SettingsSectionId = "physiology" | "data" | "memory" | "account";
export type ProfileDrawerId = "training" | "physiology" | "data" | "account" | "dataset" | "gear" | "memory";
export type ProfileSectionId = SettingsSectionId;

const ANALYSIS_TAB_ALIASES: Readonly<Record<string, AnalysisTabId>> = {
  ability: "performance",
  recovery: "load",
  intensity: "load",
  overview: "performance",
  session: "load",
};

const DEFAULT_ANALYSIS_TAB: AnalysisPageTab = "performance";
const DEFAULT_SETTINGS_SECTION: SettingsSectionId = "physiology";
const CANONICAL_ANALYSIS_TABS: ReadonlySet<AnalysisTabId> = new Set(["load", "performance", "strength", "body"]);
const CANONICAL_CALENDAR_VIEWS: ReadonlySet<CalendarViewId> = new Set(["week", "month", "log"]);
const CANONICAL_SETTINGS_SECTIONS: ReadonlySet<SettingsSectionId> = new Set([
  "physiology",
  "data",
  "memory",
  "account",
]);
const SETTINGS_SECTION_ALIASES: Readonly<Record<string, SettingsSectionId>> = {
  training: "physiology",
  thresholds: "physiology",
  zones: "physiology",
  dataset: "data",
  profile: "account",
  gear: "account",
};
const CANONICAL_DRAWERS: ReadonlySet<ProfileDrawerId> = new Set([
  "training",
  "physiology",
  "data",
  "account",
  "dataset",
  "gear",
  "memory",
]);

export function resolveAnalysisPageTab(raw: string | null): AnalysisPageTab {
  if (raw == null || raw === "") return DEFAULT_ANALYSIS_TAB;
  if (CANONICAL_ANALYSIS_TABS.has(raw as AnalysisTabId)) return raw as AnalysisTabId;
  return ANALYSIS_TAB_ALIASES[raw] ?? DEFAULT_ANALYSIS_TAB;
}

export function resolveCalendarView(raw: string | null): CalendarViewId {
  if (raw === "list") return "log";
  return raw != null && CANONICAL_CALENDAR_VIEWS.has(raw as CalendarViewId) ? (raw as CalendarViewId) : "week";
}

export function resolveSettingsSection(
  sectionParam: string | null,
  tabOrDrawerParam: string | null = null,
): SettingsSectionId {
  for (const val of [sectionParam, tabOrDrawerParam]) {
    if (val != null) {
      if (CANONICAL_SETTINGS_SECTIONS.has(val as SettingsSectionId)) return val as SettingsSectionId;
      const alias = SETTINGS_SECTION_ALIASES[val];
      if (alias) return alias;
    }
  }
  return DEFAULT_SETTINGS_SECTION;
}

export function resolveProfileSection(sectionParam: string | null, drawerParam: string | null): ProfileSectionId {
  return resolveSettingsSection(sectionParam, drawerParam);
}

export function profileSectionUrl(section: ProfileSectionId | "gear" | "training"): string {
  if (section === "gear") return "/me#shoes";
  return settingsSectionUrl(resolveSettingsSection(section), "/settings");
}

export function analysisTabUrl(tab: AnalysisPageTab): string {
  return tab === DEFAULT_ANALYSIS_TAB ? "/analysis" : `/analysis?tab=${tab}`;
}

export function calendarViewUrl(view: CalendarViewId, pathname = "/training"): string {
  return view === "week" ? pathname : `${pathname}?view=${view}`;
}

export function settingsSectionUrl(section: SettingsSectionId, pathname = "/settings"): string {
  return section === DEFAULT_SETTINGS_SECTION ? pathname : `${pathname}?section=${section}`;
}

export function settingsSectionNavUrl(
  currentParams: URLSearchParams,
  nextSection: SettingsSectionId,
  pathname = "/settings",
): string {
  const preserved = new URLSearchParams();
  for (const [key, value] of currentParams.entries()) {
    if (key === "section" || key === "tab" || key === "drawer") continue;
    preserved.set(key, value);
  }
  if (nextSection !== DEFAULT_SETTINGS_SECTION) preserved.set("section", nextSection);
  const query = preserved.toString();
  return query.length > 0 ? `${pathname}?${query}` : pathname;
}

export function canonicalTabUrl(pathname: string, params: Readonly<Record<string, string | null>>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") search.set(key, value);
  }
  const query = search.toString();
  return query.length > 0 ? `${pathname}?${query}` : pathname;
}

function joinUrl(pathname: string, params: URLSearchParams): string {
  const query = params.toString();
  return query.length > 0 ? `${pathname}?${query}` : pathname;
}

function replaceOwnedKey(
  pathname: string,
  params: URLSearchParams,
  ownedKey: string,
  ownedValue: string | null,
): string {
  const next = new URLSearchParams();
  let inserted = false;
  for (const [key, value] of params.entries()) {
    if (key === ownedKey) {
      if (!inserted && ownedValue !== null) {
        next.set(ownedKey, ownedValue);
        inserted = true;
      }
      continue;
    }
    next.set(key, value);
  }
  if (!inserted && ownedValue !== null) next.set(ownedKey, ownedValue);
  return joinUrl(pathname, next);
}

function isAlreadyCanonical(
  pathname: string,
  params: URLSearchParams,
  ownedKey: string,
  ownedValue: string | null,
): boolean {
  return replaceOwnedKey(pathname, params, ownedKey, ownedValue) === joinUrl(pathname, params);
}

export function canonicalAnalysisSearch(currentParams: URLSearchParams, pathname = "/analysis"): string | null {
  const resolved = resolveAnalysisPageTab(currentParams.get("tab"));
  const canonicalTab = resolved === DEFAULT_ANALYSIS_TAB ? null : resolved;
  if (isAlreadyCanonical(pathname, currentParams, "tab", canonicalTab)) return null;
  return replaceOwnedKey(pathname, currentParams, "tab", canonicalTab);
}

export function canonicalCalendarSearch(currentParams: URLSearchParams, pathname = "/training"): string | null {
  const resolved = resolveCalendarView(currentParams.get("view"));
  const canonicalView = resolved === "week" ? null : resolved;
  if (isAlreadyCanonical(pathname, currentParams, "view", canonicalView)) return null;
  return replaceOwnedKey(pathname, currentParams, "view", canonicalView);
}

export function resolveProfileDrawer(raw: string | null): ProfileDrawerId | null {
  if (!raw) return null;
  if (CANONICAL_DRAWERS.has(raw as ProfileDrawerId)) return raw as ProfileDrawerId;
  if (raw === "profile") return "account";
  return null;
}

export function profileDrawerUrl(drawer: ProfileDrawerId | null): string {
  if (!drawer) return "/me";
  if (drawer === "gear") return "/me#shoes";
  return settingsSectionUrl(resolveSettingsSection(drawer), "/settings");
}

export function canonicalSettingsSearch(currentParams: URLSearchParams, pathname = "/settings"): string | null {
  const resolved = resolveSettingsSection(
    currentParams.get("section"),
    currentParams.get("tab") ?? currentParams.get("drawer"),
  );
  const desired = new URLSearchParams();
  for (const [key, value] of currentParams.entries()) {
    if (key === "section" || key === "tab" || key === "drawer") continue;
    desired.set(key, value);
  }
  if (resolved !== DEFAULT_SETTINGS_SECTION) desired.set("section", resolved);
  const desiredUrl = joinUrl(pathname, desired);
  const currentSection = currentParams.get("section");
  const currentTab = currentParams.get("tab");
  const currentDrawer = currentParams.get("drawer");
  const sectionMatches =
    currentSection === null ? resolved === DEFAULT_SETTINGS_SECTION : currentSection === resolved;
  if (!sectionMatches || currentTab !== null || currentDrawer !== null) return desiredUrl;

  const currentOwned = new URLSearchParams();
  for (const [key, value] of currentParams.entries()) {
    if (key === "section" || key === "tab" || key === "drawer") continue;
    currentOwned.set(key, value);
  }
  if (currentSection !== null) currentOwned.set("section", currentSection);
  return currentOwned.toString() === desired.toString() ? null : desiredUrl;
}

export const ANALYSIS_TAB_ALL_INPUTS: readonly string[] = [
  "load",
  "performance",
  "strength",
  "body",
  "ability",
  "recovery",
  "intensity",
  "overview",
  "session",
] as const;
