const TIMEZONE_LABELS: Readonly<Record<string, string>> = {
  "Asia/Shanghai": "北京时间",
  "Asia/Hong_Kong": "香港时间",
  "Asia/Taipei": "台北时间",
  "Asia/Tokyo": "东京时间",
  "Asia/Seoul": "首尔时间",
  "Asia/Singapore": "新加坡时间",
  "Asia/Kolkata": "印度时间",
  "Australia/Sydney": "悉尼时间",
  "Europe/London": "伦敦时间",
  "Europe/Paris": "巴黎时间",
  "Europe/Berlin": "柏林时间",
  "America/New_York": "美东时间",
  "America/Chicago": "美中时间",
  "America/Los_Angeles": "美西时间",
  UTC: "协调世界时",
};

/** 返回适合中文界面展示的时区名，例如 `北京时间（Asia/Shanghai）`。 */
export function timezoneDisplayLabel(timezone: string | null | undefined, compact = false): string {
  const zone = timezone?.trim() || "Asia/Shanghai";
  const label = TIMEZONE_LABELS[zone];
  if (!label) return zone;
  return compact ? label : `${label} (${zone})`;
}

/**
 * 时区偏移标签，例如 "UTC+8"、"UTC-5"、"UTC+0"。
 *
 * 偏移按目标时区计算，不依赖运行环境的本地时区。
 */
export function timezoneOffsetLabel(timezone: string | null | undefined): string {
  const zone = timezone?.trim() || "UTC";
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "longOffset",
    });
    const part = formatter.formatToParts(new Date()).find((item) => item.type === "timeZoneName");
    const raw = part?.value ?? "GMT";
    const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(raw);
    if (!match) return "UTC+0";
    const sign = match[1];
    const hours = Number(match[2]);
    const minutes = Number(match[3] ?? 0);
    const total = hours * 60 + minutes;
    const magnitude =
      total === 0 ? "0" : `${Math.floor(total / 60)}${minutes ? `:${String(minutes).padStart(2, "0")}` : ""}`;
    return `UTC${sign}${magnitude}`;
  } catch {
    return "UTC+0";
  }
}
