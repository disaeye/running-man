export function formatDistanceKm(meters?: number | null, digits = 1): string {
  if (typeof meters !== "number" || !Number.isFinite(meters) || meters <= 0) return "--";
  return `${(meters / 1000).toFixed(digits)} km`;
}

export function formatDuration(seconds?: number | null): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return "--";
  const totalMin = Math.round(seconds / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h <= 0) return `${m} min`;
  return `${h}h ${m.toString().padStart(2, "0")}m`;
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
  return `${h}h${m.toString().padStart(2, "0")}m`;
}

export function daysUntil(targetDate?: string | null, fromDate?: string): number | null {
  if (!targetDate) return null;
  const base = fromDate ? new Date(`${fromDate}T00:00:00`) : new Date();
  const target = new Date(`${targetDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(base.getTime()) || Number.isNaN(target.getTime())) return null;
  const diffMs = target.getTime() - new Date(base.toDateString()).getTime();
  return Math.ceil(diffMs / 86_400_000);
}

export function formatChineseDate(isoDate?: string | null): string {
  const d = isoDate ? new Date(`${isoDate.slice(0, 10)}T00:00:00`) : new Date();
  if (Number.isNaN(d.getTime())) return isoDate ?? "";
  const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  return `${d.getMonth() + 1}月${d.getDate()}日 · ${weekdays[d.getDay()]}`;
}

export function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
