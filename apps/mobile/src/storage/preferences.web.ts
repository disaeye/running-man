import Constants from "expo-constants";

export type ThemeMode = "system" | "dark" | "light";

const mem = new Map<string, string>();

export function getAppMeta(): {
  readonly version: string;
  readonly buildNumber: number;
  readonly defaultApiUrl: string;
  readonly githubRepo: string;
} {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  const envVersion = process.env.EXPO_PUBLIC_APP_VERSION;
  const envBuild = Number.parseInt(process.env.EXPO_PUBLIC_APP_BUILD_NUMBER || "", 10);
  return {
    version: envVersion || (typeof extra.appVersion === "string" ? extra.appVersion : "1.0.0"),
    buildNumber:
      Number.isFinite(envBuild) && envBuild > 0
        ? envBuild
        : typeof extra.buildNumber === "number"
          ? extra.buildNumber
          : 1,
    defaultApiUrl:
      typeof extra.defaultApiUrl === "string"
        ? extra.defaultApiUrl
        : "https://api-production-2b24b78e.up.railway.app",
    githubRepo:
      typeof extra.githubRepo === "string" ? extra.githubRepo : "disaeye/running-man",
  };
}

export async function getApiBaseUrl(): Promise<string> {
  return (mem.get("api") || getAppMeta().defaultApiUrl).replace(/\/+$/, "");
}

export async function setApiBaseUrl(url: string): Promise<void> {
  mem.set("api", url.trim().replace(/\/+$/, ""));
}

export async function getThemeMode(): Promise<ThemeMode> {
  const saved = mem.get("theme");
  if (saved === "dark" || saved === "light" || saved === "system") return saved;
  return "light";
}

export async function setThemeMode(mode: ThemeMode): Promise<void> {
  mem.set("theme", mode);
}

export async function getAuthCookie(): Promise<string | null> {
  return mem.get("cookie") ?? null;
}

export async function setAuthCookie(cookie: string | null): Promise<void> {
  if (!cookie) mem.delete("cookie");
  else mem.set("cookie", cookie);
}

export async function getSavedEmail(): Promise<string | null> {
  return mem.get("email") ?? "runner@example.com";
}

export async function setSavedEmail(email: string | null): Promise<void> {
  if (!email) mem.delete("email");
  else mem.set("email", email);
}
