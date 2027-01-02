import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

export type ThemeMode = "system" | "dark" | "light";

const KEYS = {
  apiBaseUrl: "rm_api_base_url",
  themeMode: "rm_theme_mode",
  authCookie: "rm_auth_cookie",
  userEmail: "rm_user_email",
} as const;

// In-memory cache avoids expensive Android Keystore AES decryption on every HTTP request.
let cachedApiBaseUrl: string | undefined;
let cachedAuthCookie: string | null | undefined;
let cachedThemeMode: ThemeMode | undefined;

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
  if (cachedApiBaseUrl !== undefined) return cachedApiBaseUrl;
  const saved = await SecureStore.getItemAsync(KEYS.apiBaseUrl);
  cachedApiBaseUrl = (saved?.trim() || getAppMeta().defaultApiUrl).replace(/\/+$/, "");
  return cachedApiBaseUrl;
}

export async function setApiBaseUrl(url: string): Promise<void> {
  const normalized = url.trim().replace(/\/+$/, "");
  cachedApiBaseUrl = normalized;
  await SecureStore.setItemAsync(KEYS.apiBaseUrl, normalized);
}

export async function getThemeMode(): Promise<ThemeMode> {
  if (cachedThemeMode !== undefined) return cachedThemeMode;
  const saved = await SecureStore.getItemAsync(KEYS.themeMode);
  cachedThemeMode = saved === "dark" || saved === "light" || saved === "system" ? saved : "light";
  return cachedThemeMode;
}

export async function setThemeMode(mode: ThemeMode): Promise<void> {
  cachedThemeMode = mode;
  await SecureStore.setItemAsync(KEYS.themeMode, mode);
}

export async function getAuthCookie(): Promise<string | null> {
  if (cachedAuthCookie !== undefined) return cachedAuthCookie;
  cachedAuthCookie = await SecureStore.getItemAsync(KEYS.authCookie);
  return cachedAuthCookie;
}

export async function setAuthCookie(cookie: string | null): Promise<void> {
  cachedAuthCookie = cookie;
  if (!cookie) {
    await SecureStore.deleteItemAsync(KEYS.authCookie);
  } else {
    await SecureStore.setItemAsync(KEYS.authCookie, cookie);
  }
}

export async function getSavedEmail(): Promise<string | null> {
  return SecureStore.getItemAsync(KEYS.userEmail);
}

export async function setSavedEmail(email: string | null): Promise<void> {
  if (!email) {
    await SecureStore.deleteItemAsync(KEYS.userEmail);
  } else {
    await SecureStore.setItemAsync(KEYS.userEmail, email);
  }
}
