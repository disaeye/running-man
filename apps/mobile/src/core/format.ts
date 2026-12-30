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
  const base = fromDate ? new Date(`${fromDate}T00:00:00`) : new Date();
  const target = new Date(`${targetDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(base.getTime()) || Number.isNaN(target.getTime())) return null;
  const diffMs = target.getTime() - new Date(base.toDateString()).getTime();
  return Math.ceil(diffMs / 86_400_000);
}

export function formatChineseDate(isoDate?: string | null): string {
  const d = isoDate ? new Date(`${isoDate.slice(0, 10)}T00:00:00`) : new Date();
  if (Number.isNaN(d.getTime())) return isoDate ?? "";
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  return `${d.getMonth() + 1}月${d.getDate()}日 · ${weekdays[d.getDay()]}`;
}

export function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatLocalIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function localTodayIso(): string {
  return formatLocalIso(new Date());
}

export function addDaysIso(baseIso: string, delta: number): string {
  const [y, m, d] = baseIso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return baseIso;
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function startOfWeekIso(baseIso: string): string {
  const [y, m, d] = baseIso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return baseIso;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDaysIso(baseIso, offset);
}

export function monthBoundsIso(iso: string): { readonly from: string; readonly to: string } {
  const [y, m] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m) return { from: iso, to: iso };
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${y}-${String(m).padStart(2, "0")}-01`,
    to: `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
  };
}
