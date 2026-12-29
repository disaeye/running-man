export type DistanceCategory = "5k" | "10k" | "half" | "marathon";

export interface MarathonEdition {
  edition_id: string;
  event_key: string;
  year: number;
  race_date: string | null;
  date_status: string;
  distances: string[];
  registration_url: string | null;
  source: string;
  synced_at: string;
}

export interface MarathonEvent {
  event_key: string;
  name_zh: string;
  name_en: string | null;
  country_code: string;
  country_zh: string;
  province_zh: string | null;
  city_zh: string;
  lat: number | null;
  lng: number | null;
  certifications: string[];
  series: string[];
  distances: string[];
  typical_month: number | null;
  official_url: string | null;
  elevation_m?: number | null;
  elevation_gain_m?: number | null;
  course_profile?: string | null;
  course_summary?: string | null;
  cutoff_hours?: number | null;
  source: string;
  synced_at: string;
  next_edition: MarathonEdition | null;
  editions: MarathonEdition[];
}

export interface MarathonSyncRun {
  run_id: string;
  source: string;
  status: string;
  events_upserted: number;
  editions_upserted: number;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface MarathonSyncStatus {
  total_events: number;
  total_editions: number;
  last_run: MarathonSyncRun | null;
}

export interface PassportDistanceCount {
  distance_category: DistanceCategory;
  count: number;
}

export interface PassportLitCity {
  city_zh: string;
  province_zh: string | null;
  country_zh: string | null;
  country_code: string | null;
  lat: number | null;
  lng: number | null;
  count: number;
}

export interface PassportPersonalBest {
  distance_category: DistanceCategory;
  time_s: number | null;
  event_name: string | null;
  race_date: string | null;
  result_id: string | null;
}

export interface PassportSeriesProgress {
  series_key: string;
  title: string;
  completed_count: number;
  total_count: number;
  completed_event_keys: string[];
  target_event_keys: string[];
}

export interface PassportStamp {
  id: string;
  event_name: string;
  distance_category: DistanceCategory;
  time_s: number;
  race_date: string;
  a1_certified: boolean;
  activity_id: string | null;
  marathon_event_key: string | null;
  marathon_edition_id: string | null;
  bib_number: string | null;
  gun_time_s: number | null;
  notes: string | null;
  country_code: string | null;
  country_zh: string | null;
  province_zh: string | null;
  city_zh: string | null;
  lat: number | null;
  lng: number | null;
  certifications: string[];
  series: string[];
  created_at: string;
}

export interface MarathonPassport {
  total_finishes: number;
  counts_by_distance: PassportDistanceCount[];
  a1_certified_count: number;
  countries_count: number;
  provinces_count: number;
  cities_count: number;
  lit_cities: PassportLitCity[];
  personal_bests: PassportPersonalBest[];
  series_progress: PassportSeriesProgress[];
  stamps: PassportStamp[];
}

export const DISTANCE_CATEGORY_LABELS: Record<DistanceCategory, string> = {
  marathon: "全马",
  half: "半马",
  "10k": "10K",
  "5k": "5K",
};

export const DISTANCE_CATEGORY_METERS: Record<DistanceCategory, number> = {
  marathon: 42195,
  half: 21097.5,
  "10k": 10000,
  "5k": 5000,
};

export function formatRaceClock(seconds: number | null | undefined): string {
  if (seconds == null || seconds <= 0) return "未记录";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export interface MarathonRefreshResult {
  event_key: string;
  refreshed: boolean;
  source_url: string | null;
  detected_dates: string[];
  editions_upserted: number;
  message: string;
  event: MarathonEvent;
}
