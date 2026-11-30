export const THEMES = ["light", "dark"] as const;
export const VIEWPORTS = ["mobile-375", "tablet-768", "desktop-1280"] as const;

export type ThemeName = (typeof THEMES)[number];
export type ViewportName = (typeof VIEWPORTS)[number];
export type RouteKind = "public" | "share" | "dashboard" | "activity-detail" | "settings" | "redirect-alias";

export const REQUIRED_PUBLIC_IDENTITIES = ["public-login", "public-register", "public-not-found"] as const;
export const REQUIRED_SHARE_IDENTITIES = ["share-ready", "share-expired", "share-not-found", "share-network-error"] as const;
export const REQUIRED_ACTIVITY_IDENTITIES = ["activity-valid", "activity-not-found", "activity-partial-streams"] as const;
export const REQUIRED_STRENGTH_ACTIVITY_IDENTITIES = ["activity-strength-valid", "activity-strength-empty"] as const;
export const REQUIRED_CALENDAR_IDENTITIES = ["calendar-month"] as const;
export const REQUIRED_TRAINING_IDENTITIES = ["training-home", "training-activities", "training-strength"] as const;
export const REQUIRED_ANALYSIS_IDENTITIES = [
  "analysis-performance",
  "analysis-load",
  "analysis-strength",
  "analysis-body",
] as const;
export const REQUIRED_SETTINGS_IDENTITIES = [
  "settings-training",
  "settings-data",
  "settings-gear",
  "settings-account",
] as const;

export type RequiredIdentity =
  | (typeof REQUIRED_PUBLIC_IDENTITIES)[number]
  | (typeof REQUIRED_SHARE_IDENTITIES)[number]
  | (typeof REQUIRED_ACTIVITY_IDENTITIES)[number]
  | (typeof REQUIRED_STRENGTH_ACTIVITY_IDENTITIES)[number]
  | (typeof REQUIRED_CALENDAR_IDENTITIES)[number]
  | (typeof REQUIRED_TRAINING_IDENTITIES)[number]
  | (typeof REQUIRED_ANALYSIS_IDENTITIES)[number]
  | (typeof REQUIRED_SETTINGS_IDENTITIES)[number]
  | "today-home"
  | "goals";

export type ProductRouteEntry = {
  readonly evidenceName: string;
  readonly routeKind: RouteKind;
  readonly canonicalIdentity: RequiredIdentity;
  readonly path: string;
  readonly requiredStates: readonly string[];
  readonly themes: readonly ThemeName[];
  readonly viewports: readonly ViewportName[];
  readonly todo15ServedBrowserOnly: boolean;
  readonly fixtureId?: string;
  readonly aliasOf?: RequiredIdentity;
  readonly redirectDestination?: string;
};

export type MatrixValidationResult = {
  readonly valid: boolean;
  readonly diagnostics: readonly string[];
};

const ALL_SURFACES = { themes: THEMES, viewports: VIEWPORTS, todo15ServedBrowserOnly: true } as const;

const REQUIRED_IDENTITIES = [
  ...REQUIRED_PUBLIC_IDENTITIES,
  ...REQUIRED_SHARE_IDENTITIES,
  ...REQUIRED_ACTIVITY_IDENTITIES,
  ...REQUIRED_STRENGTH_ACTIVITY_IDENTITIES,
  ...REQUIRED_CALENDAR_IDENTITIES,
  ...REQUIRED_TRAINING_IDENTITIES,
  ...REQUIRED_ANALYSIS_IDENTITIES,
  ...REQUIRED_SETTINGS_IDENTITIES,
  "today-home",
  "goals",
] as const satisfies readonly RequiredIdentity[];

const PUBLIC_ROUTES = [
  route("public-login", "public", "public-login", "/login", ["form-ready", "validation-error", "auth-error"]),
  route("public-register", "public", "public-register", "/register", ["form-ready", "validation-error", "submit-error"]),
  route("public-not-found", "public", "public-not-found", "/_not-found", ["not-found-recovery"]),
] as const;

const SHARE_ROUTES = [
  fixtureRoute("share-ready", "share", "/share/share-ready", ["ready"]),
  fixtureRoute("share-expired", "share", "/share/share-expired", ["expired"]),
  fixtureRoute("share-not-found", "share", "/share/share-not-found", ["not-found"]),
  fixtureRoute("share-network-error", "share", "/share/share-network-error", ["network-error"]),
] as const;

const DASHBOARD_ROUTES = [
  route("dashboard-today", "dashboard", "today-home", "/", ["ready", "empty", "error"]),
  route("dashboard-training", "dashboard", "training-home", "/training", ["ready", "empty", "error"]),
  route("calendar-month", "dashboard", "calendar-month", "/training?view=month", ["month", "empty", "error"]),
  route("training-activities", "dashboard", "training-activities", "/training?view=log", ["ready", "empty", "error"]),
  route("training-strength", "dashboard", "training-strength", "/strength", ["ready", "empty", "error"]),
  route("analysis-performance", "dashboard", "analysis-performance", "/analysis", ["performance", "sparse", "error"]),
  route("analysis-load", "dashboard", "analysis-load", "/analysis?tab=load", ["load", "sparse", "error"]),
  route("analysis-strength", "dashboard", "analysis-strength", "/analysis?tab=strength", ["strength", "sparse", "error"]),
  route("analysis-body", "dashboard", "analysis-body", "/analysis?tab=body", ["body", "sparse", "error"]),
  route("dashboard-goals", "dashboard", "goals", "/goals", ["ready", "empty", "error", "edit"]),
] as const;

const ACTIVITY_ROUTES = [
  fixtureRoute("activity-valid", "activity-detail", "/activities/activity-valid", ["valid"]),
  fixtureRoute("activity-not-found", "activity-detail", "/activities/activity-not-found", ["not-found"]),
  fixtureRoute("activity-partial-streams", "activity-detail", "/activities/activity-partial-streams", ["partial-streams"]),
  fixtureRoute("activity-strength-valid", "activity-detail", "/activities/activity-strength", ["strength-session", "exercise-set-summary"]),
  fixtureRoute("activity-strength-empty", "activity-detail", "/activities/activity-strength-empty", ["strength-exercise-empty"]),
] as const;

const SETTINGS_ROUTES = [
  route("me-training", "settings", "settings-training", "/me", ["training", "ready", "error"]),
  route("me-data", "settings", "settings-data", "/me?section=data", ["data", "ready", "error"]),
  route("me-gear", "settings", "settings-gear", "/me?section=gear", ["gear", "ready", "error"]),
  route("me-account", "settings", "settings-account", "/me?section=account", ["account", "ready", "error"]),
] as const;

const REDIRECT_ALIASES = [
  alias("alias-calendar-root", "/calendar", "training-home", "/training"),
  alias("alias-calendar-list", "/calendar?view=list", "training-activities", "/training?view=log"),
  alias("alias-activities-root", "/activities", "training-activities", "/training?view=log"),
  alias("alias-strength-view", "/calendar?view=strength", "training-strength", "/strength"),
  alias("alias-settings-strength", "/settings?section=strength", "training-strength", "/strength"),
  alias("alias-settings-root", "/settings", "settings-training", "/me"),
  alias("alias-profile-root", "/profile", "settings-training", "/me"),
  alias("alias-profile-data", "/profile?drawer=data", "settings-data", "/me?section=data"),
  alias("alias-plan", "/plan", "training-home", "/training"),
  alias("alias-calendar-full", "/calendar/full", "training-home", "/training"),
  alias("alias-health", "/health", "analysis-load", "/analysis?tab=load"),
  alias("alias-trends", "/trends", "analysis-load", "/analysis?tab=load"),
  alias("alias-data", "/data", "settings-data", "/me?section=data"),
  alias("alias-export", "/export", "settings-data", "/me?section=data"),
  alias("alias-performance", "/performance", "analysis-performance", "/analysis"),
  alias("alias-gear", "/gear", "settings-gear", "/me?section=gear"),
  alias("alias-library", "/library", "settings-data", "/me?section=data"),
] as const;

export const PRODUCT_ROUTE_MATRIX = [
  ...PUBLIC_ROUTES,
  ...SHARE_ROUTES,
  ...DASHBOARD_ROUTES,
  ...ACTIVITY_ROUTES,
  ...SETTINGS_ROUTES,
  ...REDIRECT_ALIASES,
] as const satisfies readonly ProductRouteEntry[];

export const REDIRECT_ALIAS_SOURCES = REDIRECT_ALIASES.map((routeEntry) => routeEntry.path);

export function validateProductRouteMatrix(routes: readonly ProductRouteEntry[]): MatrixValidationResult {
  const diagnostics = [
    ...findDuplicateValues(routes.map((routeEntry) => routeEntry.evidenceName)).map((value) => `duplicate evidenceName: ${value}`),
    ...findDuplicateCanonicalIdentities(routes),
    ...findMissingRequiredIdentities(routes),
    ...findLiveDataDependentLabels(routes),
  ];
  return { valid: diagnostics.length === 0, diagnostics };
}

function route(
  evidenceName: string,
  routeKind: RouteKind,
  canonicalIdentity: RequiredIdentity,
  path: string,
  requiredStates: readonly string[],
): ProductRouteEntry {
  return { evidenceName, routeKind, canonicalIdentity, path, requiredStates, ...ALL_SURFACES };
}

function fixtureRoute(
  fixtureId: (typeof REQUIRED_SHARE_IDENTITIES)[number] | (typeof REQUIRED_ACTIVITY_IDENTITIES)[number] | (typeof REQUIRED_STRENGTH_ACTIVITY_IDENTITIES)[number],
  routeKind: "share" | "activity-detail",
  path: string,
  requiredStates: readonly string[],
): ProductRouteEntry {
  return { ...route(fixtureId, routeKind, fixtureId, path, requiredStates), fixtureId };
}

function alias(
  evidenceName: string,
  path: string,
  aliasOf: RequiredIdentity,
  redirectDestination: string,
): ProductRouteEntry {
  return { ...route(evidenceName, "redirect-alias", aliasOf, path, ["redirect-normalization"]), aliasOf, redirectDestination };
}

function findDuplicateValues(values: readonly string[]): readonly string[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].filter(([, count]) => count > 1).map(([value]) => value).sort();
}

function findDuplicateCanonicalIdentities(routes: readonly ProductRouteEntry[]): readonly string[] {
  return findDuplicateValues(routes.filter((routeEntry) => routeEntry.aliasOf === undefined).map((routeEntry) => routeEntry.canonicalIdentity)).map(
    (value) => `duplicate canonicalIdentity without aliasOf: ${value}`,
  );
}

function findMissingRequiredIdentities(routes: readonly ProductRouteEntry[]): readonly string[] {
  const actual = new Set(routes.map((routeEntry) => routeEntry.canonicalIdentity));
  return REQUIRED_IDENTITIES.filter((identity) => !actual.has(identity)).map((identity) => `missing required identity: ${identity}`);
}

function findLiveDataDependentLabels(routes: readonly ProductRouteEntry[]): readonly string[] {
  return routes
    .flatMap((routeEntry) => [routeEntry.evidenceName, routeEntry.canonicalIdentity, routeEntry.path])
    .filter((label) => /latest|live|discover-if-present/u.test(label))
    .map((label) => `live-data dependent label: ${label}`);
}
