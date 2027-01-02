import { Platform } from "react-native";
import { apiJson } from "./api-client";
import {
  aggregateHealthConnectRecords,
  type RawHealthConnectBatch,
} from "../core/health-connect-aggregate";

export {
  aggregateHealthConnectRecords,
  type HealthConnectWellnessDay,
  type RawHealthConnectBatch,
} from "../core/health-connect-aggregate";

export interface HealthConnectSyncResult {
  readonly synced_days: number;
  readonly sleep_days: number;
  readonly sleep_timeline_days: number;
  readonly hrv_days: number;
  readonly rhr_days: number;
  readonly latest_day?: string | null;
}

export type HealthConnectAvailability = "available" | "update_required" | "unavailable" | "unsupported";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function loadNativeHc(): any | null {
  if (Platform.OS !== "android") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-health-connect");
  } catch {
    return null;
  }
}

const READ_PERMISSIONS = [
  { accessType: "read", recordType: "SleepSession" },
  { accessType: "read", recordType: "HeartRateVariabilityRmssd" },
  { accessType: "read", recordType: "RestingHeartRate" },
  { accessType: "read", recordType: "HeartRate" },
  { accessType: "read", recordType: "Weight" },
  { accessType: "read", recordType: "Steps" },
  { accessType: "read", recordType: "OxygenSaturation" },
  { accessType: "read", recordType: "RespiratoryRate" },
  { accessType: "read", recordType: "ActiveCaloriesBurned" },
  { accessType: "read", recordType: "FloorsClimbed" },
] as const;

const EMPTY_RESULT: HealthConnectSyncResult = {
  synced_days: 0,
  sleep_days: 0,
  sleep_timeline_days: 0,
  hrv_days: 0,
  rhr_days: 0,
  latest_day: null,
};

export async function getHealthConnectStatus(): Promise<HealthConnectAvailability> {
  const hc = loadNativeHc();
  if (!hc) return Platform.OS === "android" ? "unavailable" : "unsupported";
  try {
    const status = await hc.getSdkStatus();
    if (status === hc.SdkAvailabilityStatus?.SDK_AVAILABLE || status === 3) return "available";
    if (status === hc.SdkAvailabilityStatus?.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED || status === 2) {
      return "update_required";
    }
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function openHealthConnectAppSettings(): Promise<void> {
  const hc = loadNativeHc();
  if (hc?.openHealthConnectSettings) {
    await hc.openHealthConnectSettings();
  }
}

async function safeReadRecords<T>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  hc: any,
  recordType: string,
  startTime: string,
  endTime: string,
  maxPages = 4,
): Promise<T[]> {
  try {
    const collected: T[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < maxPages; page += 1) {
      const res = await hc.readRecords(recordType, {
        timeRangeFilter: { operator: "between", startTime, endTime },
        pageSize: 1000,
        ...(pageToken ? { pageToken } : {}),
      });
      if (Array.isArray(res?.records)) {
        collected.push(...(res.records as T[]));
      }
      if (!res?.pageToken || res.pageToken === pageToken) break;
      pageToken = String(res.pageToken);
    }
    return collected;
  } catch {
    return [];
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readAndUploadBatch(hc: any, lookbackDays: number): Promise<HealthConnectSyncResult> {
  const endDate = new Date(Date.now() + 60 * 60 * 1000);
  const startDate = new Date(Date.now() - lookbackDays * 86_400_000);
  const startIso = startDate.toISOString();
  const endIso = endDate.toISOString();

  const maxPages = lookbackDays > 14 ? 8 : 3;
  const [
    sleepSessions,
    hrvRecords,
    rhrRecords,
    weightRecords,
    stepsRecords,
    spo2Records,
    respRecords,
    activeCalRecords,
    floorsRecords,
  ] = await Promise.all([
    safeReadRecords(hc, "SleepSession", startIso, endIso, maxPages),
    safeReadRecords(hc, "HeartRateVariabilityRmssd", startIso, endIso, maxPages),
    safeReadRecords(hc, "RestingHeartRate", startIso, endIso, maxPages),
    safeReadRecords(hc, "Weight", startIso, endIso, maxPages),
    safeReadRecords(hc, "Steps", startIso, endIso, maxPages),
    safeReadRecords(hc, "OxygenSaturation", startIso, endIso, maxPages),
    safeReadRecords(hc, "RespiratoryRate", startIso, endIso, maxPages),
    safeReadRecords(hc, "ActiveCaloriesBurned", startIso, endIso, maxPages),
    safeReadRecords(hc, "FloorsClimbed", startIso, endIso, maxPages),
  ]);

  const days = aggregateHealthConnectRecords({
    sleepSessions: sleepSessions as RawHealthConnectBatch["sleepSessions"],
    hrvRecords: hrvRecords as RawHealthConnectBatch["hrvRecords"],
    rhrRecords: rhrRecords as RawHealthConnectBatch["rhrRecords"],
    weightRecords: weightRecords as RawHealthConnectBatch["weightRecords"],
    stepsRecords: stepsRecords as RawHealthConnectBatch["stepsRecords"],
    spo2Records: spo2Records as RawHealthConnectBatch["spo2Records"],
    respRecords: respRecords as RawHealthConnectBatch["respRecords"],
    activeCalRecords: activeCalRecords as RawHealthConnectBatch["activeCalRecords"],
    floorsRecords: floorsRecords as RawHealthConnectBatch["floorsRecords"],
  });

  if (days.length === 0) {
    return EMPTY_RESULT;
  }

  return apiJson<HealthConnectSyncResult>("/data-sources/health-connect/sync", {
    method: "POST",
    body: JSON.stringify({ days }),
  });
}

/**
 * Silent Health Connect sync for app boot, foreground resume, Home refresh,
 * and background fetch. Never opens an interactive permission dialog; returns
 * null if Health Connect is unavailable or no read permissions are granted yet.
 */
export async function syncHealthConnectSilently(lookbackDays = 14): Promise<HealthConnectSyncResult | null> {
  const hc = loadNativeHc();
  if (!hc) return null;
  try {
    const status = await hc.getSdkStatus();
    if (status !== hc.SdkAvailabilityStatus?.SDK_AVAILABLE && status !== 3) return null;
    const ok = await hc.initialize();
    if (!ok) return null;
    if (typeof hc.getGrantedPermissions === "function") {
      const granted = await hc.getGrantedPermissions();
      const hasRead =
        Array.isArray(granted) &&
        granted.some((p: { accessType?: string }) => p?.accessType === "read");
      if (!hasRead) return null;
    }
    return await readAndUploadBatch(hc, lookbackDays);
  } catch {
    return null;
  }
}

export async function syncHealthConnectToBackend(lookbackDays = 14): Promise<HealthConnectSyncResult> {
  const hc = loadNativeHc();
  if (!hc) {
    throw new Error("当前设备不支持 Android Health Connect");
  }
  const ok = await hc.initialize();
  if (!ok) {
    throw new Error("Health Connect 初始化失败，请确认系统已启用健康连接");
  }
  await hc.requestPermission(READ_PERMISSIONS);
  return readAndUploadBatch(hc, lookbackDays);
}
