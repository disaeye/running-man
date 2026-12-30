import dayjs from "dayjs";

export function formatDistanceKm(meters?: number | null, digits = 1): string {
  if (typeof meters !== "number" || !Number.isFinite(meters) || meters <= 0) return "--";
  return `${(meters / 1000).toFixed(digits)} 公里`;
}

export function formatDuration(seconds?: number | null): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return "--";
  const totalMin = Math.round(seconds / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h <= 0) return `${m} 分钟`;
  return m > 0 ? `${h}小时${m}分` : `${h}小时`;
}

export function formatClockTime(seconds?: number | null): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return "--";
  const rounded = Math.round(seconds);
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function formatPaceFromSpeed(speedMs?: number | null): string {
  if (typeof speedMs !== "number" || !Number.isFinite(speedMs) || speedMs <= 0.1) return "--";
  return formatPaceSeconds(1000 / speedMs);
}

export function formatPaceSeconds(secPerKm?: number | null): string {
  if (typeof secPerKm !== "number" || !Number.isFinite(secPerKm) || secPerKm <= 0) return "--";
  const rounded = Math.round(secPerKm);
  const min = Math.floor(rounded / 60);
  const sec = rounded % 60;
  return `${min}'${sec.toString().padStart(2, "0")}"`;
}

export function formatSleepHours(hours?: number | null, secs?: number | null): string {
  const totalMin =
    typeof hours === "number" && Number.isFinite(hours)
      ? Math.round(hours * 60)
      : typeof secs === "number" && Number.isFinite(secs)
        ? Math.round(secs / 60)
        : null;
  if (totalMin === null || totalMin <= 0) return "--";
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}小时${m}分` : `${h}小时`;
}

export function daysUntil(targetDate?: string | null, fromDate?: string): number | null {
  if (!targetDate) return null;
  const base = fromDate ? dayjs(fromDate.slice(0, 10)).startOf("day") : dayjs().startOf("day");
  const target = dayjs(targetDate.slice(0, 10)).startOf("day");
  if (!base.isValid() || !target.isValid()) return null;
  return target.diff(base, "day");
}

export function formatChineseDate(isoDate?: string | null): string {
  const d = isoDate ? dayjs(isoDate.slice(0, 10)) : dayjs();
  if (!d.isValid()) return isoDate ?? "";
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  return `${d.month() + 1}月${d.date()}日 · ${weekdays[d.day()]}`;
}

export function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatLocalIso(d: Date): string {
  return dayjs(d).format("YYYY-MM-DD");
}

export function localTodayIso(): string {
  return dayjs().format("YYYY-MM-DD");
}

export function addDaysIso(baseIso: string, delta: number): string {
  const parsed = dayjs(baseIso.slice(0, 10));
  if (!parsed.isValid()) return baseIso;
  return parsed.add(delta, "day").format("YYYY-MM-DD");
}

export function startOfWeekIso(baseIso: string): string {
  const parsed = dayjs(baseIso.slice(0, 10));
  if (!parsed.isValid()) return baseIso;
  const dow = parsed.day();
  const offset = dow === 0 ? -6 : 1 - dow;
  return parsed.add(offset, "day").format("YYYY-MM-DD");
}

export function monthBoundsIso(iso: string): { readonly from: string; readonly to: string } {
  const parsed = dayjs(iso.slice(0, 10));
  if (!parsed.isValid()) return { from: iso, to: iso };
  return {
    from: parsed.startOf("month").format("YYYY-MM-DD"),
    to: parsed.endOf("month").format("YYYY-MM-DD"),
  };
}
