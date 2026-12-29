export type DistanceCategory = "5k" | "10k" | "half" | "marathon";

export interface MarathonEditionItem {
  readonly edition_id: string;
  readonly event_key: string;
  readonly year: number;
  readonly race_date?: string | null;
  readonly date_status: "confirmed" | "tentative" | "completed" | "cancelled" | string;
  readonly distances: readonly string[];
  readonly registration_url?: string | null;
}

export interface MarathonEventItem {
  readonly event_key: string;
  readonly name_zh: string;
  readonly name_en?: string | null;
  readonly country_code: string;
  readonly country_zh: string;
  readonly province_zh?: string | null;
  readonly city_zh: string;
  readonly lat?: number | null;
  readonly lng?: number | null;
  readonly certifications: readonly string[];
  readonly series: readonly string[];
  readonly distances: readonly string[];
  readonly typical_month?: number | null;
  readonly official_url?: string | null;
  readonly elevation_m?: number | null;
  readonly elevation_gain_m?: number | null;
  readonly course_profile?: string | null;
  readonly course_summary?: string | null;
  readonly cutoff_hours?: number | null;
  readonly next_edition?: MarathonEditionItem | null;
  readonly editions: readonly MarathonEditionItem[];
}

export interface PassportDistanceCount {
  readonly distance_category: DistanceCategory;
  readonly count: number;
}

export interface PassportLitCity {
  readonly city_zh: string;
  readonly province_zh?: string | null;
  readonly country_zh?: string | null;
  readonly country_code?: string | null;
  readonly count: number;
}

export interface PassportPersonalBest {
  readonly distance_category: DistanceCategory;
  readonly time_s?: number | null;
  readonly event_name?: string | null;
  readonly race_date?: string | null;
  readonly result_id?: string | null;
}

export interface PassportSeriesProgress {
  readonly series_key: string;
  readonly title: string;
  readonly completed_count: number;
  readonly total_count: number;
}

export interface PassportStampItem {
  readonly id: string;
  readonly event_name: string;
  readonly distance_category: DistanceCategory;
  readonly time_s: number;
  readonly race_date: string;
  readonly a1_certified: boolean;
  readonly activity_id?: string | null;
  readonly marathon_event_key?: string | null;
  readonly marathon_edition_id?: string | null;
  readonly bib_number?: string | null;
  readonly gun_time_s?: number | null;
  readonly notes?: string | null;
  readonly country_zh?: string | null;
  readonly city_zh?: string | null;
  readonly certifications: readonly string[];
  readonly series: readonly string[];
}

export interface MarathonPassportResponse {
  readonly total_finishes: number;
  readonly counts_by_distance: readonly PassportDistanceCount[];
  readonly a1_certified_count: number;
  readonly countries_count: number;
  readonly provinces_count: number;
  readonly cities_count: number;
  readonly lit_cities: readonly PassportLitCity[];
  readonly personal_bests: readonly PassportPersonalBest[];
  readonly series_progress: readonly PassportSeriesProgress[];
  readonly stamps: readonly PassportStampItem[];
}

export const DISTANCE_LABELS: Record<string, string> = {
  marathon: "全马",
  half: "半马",
  "10k": "10公里",
  "5k": "5公里",
};

export const DISTANCE_METERS: Record<DistanceCategory, number> = {
  "5k": 5000,
  "10k": 10000,
  half: 21098,
  marathon: 42195,
};

export const CERTIFICATION_LABELS: Record<string, string> = {
  WA_PLATINUM: "世界田联白金标",
  WA_GOLD: "世界田联金标",
  WA_ELITE: "世界田联精英标",
  WA_LABEL: "世界田联标牌",
  CAA_A1: "中田协 A1",
  CAA_A2: "中田协 A2",
  CAA_B: "中田协 B 类",
  CAA_C: "中田协 C 类",
  AIMS: "AIMS 认证",
};

export const SERIES_LABELS: Record<string, string> = {
  WMM: "世界大满贯",
  CMM: "中国大满贯",
};

export function formatDateStatus(status: string): string {
  switch (status) {
    case "confirmed":
      return "已官宣";
    case "tentative":
      return "预计";
    case "completed":
      return "已完赛";
    case "cancelled":
      return "已取消";
    default:
      return status;
  }
}

export function formatCertLabel(code: string): string {
  return CERTIFICATION_LABELS[code] ?? SERIES_LABELS[code] ?? code;
}

export function parseRaceTimeToSeconds(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(":").map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) {
    const [h, m, s] = parts;
    if (m >= 60 || s >= 60) return null;
    const total = h * 3600 + m * 60 + s;
    return total > 0 ? total : null;
  }
  if (parts.length === 2) {
    const [m, s] = parts;
    if (s >= 60) return null;
    const total = m * 60 + s;
    return total > 0 ? total : null;
  }
  return null;
}

export function formatCourseProfile(profile?: string | null): string | null {
  switch (profile) {
    case "fast_flat":
      return "极速平路 PB 赛道";
    case "flat":
      return "平坦赛道";
    case "rolling":
      return "起伏赛道";
    case "hilly":
      return "爬升较多";
    default:
      return profile ?? null;
  }
}

export type TierFilterKey =
  | "all"
  | "WMM"
  | "CMM"
  | "WA_PLATINUM"
  | "WA_GOLD"
  | "CAA_A1"
  | "CAA_A2"
  | "CAA_B"
  | "CAA_C";

export const TIER_FILTERS: ReadonlyArray<{ readonly key: TierFilterKey; readonly label: string }> = [
  { key: "all", label: "全部级别" },
  { key: "WMM", label: "世界大满贯" },
  { key: "CMM", label: "中国大满贯" },
  { key: "WA_PLATINUM", label: "WA白金" },
  { key: "WA_GOLD", label: "WA金标" },
  { key: "CAA_A1", label: "田协A1" },
  { key: "CAA_A2", label: "田协A2" },
  { key: "CAA_B", label: "田协B类" },
  { key: "CAA_C", label: "田协C类" },
];

export type DistanceFilterKey = "all" | "marathon" | "half" | "10k" | "5k";

export const DISTANCE_FILTERS: ReadonlyArray<{ readonly key: DistanceFilterKey; readonly label: string }> = [
  { key: "all", label: "全部项目" },
  { key: "marathon", label: "全马" },
  { key: "half", label: "半马" },
  { key: "10k", label: "10公里" },
  { key: "5k", label: "5公里" },
];
