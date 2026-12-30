import type { ExpoConfig } from "expo/config";

const appVersion = process.env.APP_VERSION || "1.0.0";
const buildNumber = Number.parseInt(process.env.APP_BUILD_NUMBER || "1", 10) || 1;
const defaultApiUrl =
  process.env.EXPO_PUBLIC_API_BASE_URL || "https://api-production-2b24b78e.up.railway.app";
const githubRepo = process.env.EXPO_PUBLIC_GITHUB_REPO || "disaeye/running-man";

const config: ExpoConfig = {
  name: "Running Man",
  slug: "running-man",
  version: appVersion,
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  scheme: "runningman",
  newArchEnabled: true,
  splash: {
    backgroundColor: "#0B0F17",
  },
  android: {
    package: "com.disaeye.runningman",
    versionCode: buildNumber,
    adaptiveIcon: {
      backgroundColor: "#0B0F17",
    },
    permissions: [
      "android.permission.INTERNET",
      "android.permission.ACCESS_NETWORK_STATE",
      "android.permission.REQUEST_INSTALL_PACKAGES",
    ],
  },
  ios: {
    bundleIdentifier: "com.disaeye.runningman",
    supportsTablet: true,
  },
  plugins: [
    "expo-asset",
    "expo-sqlite",
    "expo-secure-store",
    "@maplibre/maplibre-react-native",
  ],
  extra: {
    appVersion,
    buildNumber,
    defaultApiUrl,
    githubRepo,
  },
};

export default config;
