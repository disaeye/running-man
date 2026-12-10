import type { UiCardGauge, UiCardSpec } from "../store/types.js";

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asNum(val: unknown): number | null {
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function asStr(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key];
  return typeof val === "string" && val.trim() ? val.trim() : undefined;
}

function parseLevel(raw: unknown): "high" | "moderate" | "recovery" | "rest" | null {
  if (raw === "high" || raw === "moderate" || raw === "recovery" || raw === "rest") return raw;
  return null;
}

function pushMetricNum(
  metrics: Array<{ label: string; value: string }>,
  label: string,
  val: unknown,
  format: (n: number) => string = (n) => String(n),
): void {
  const num = asNum(val);
  if (num !== null) metrics.push({ label, value: format(num) });
}

function buildReadinessGauge(score: number | null, levelRaw: unknown, acwr: number | null): UiCardGauge {
  const bandLabels = acwr !== null
    ? { leftLabel: "0.0", centerLabel: "ACWR 安全带 0.8–1.3", rightLabel: "2.0" }
    : { centerLabel: "ACWR 积累中" };
  return {
    score,
    level: parseLevel(levelRaw),
    valuePct: acwr !== null ? Math.max(0, Math.min(100, (acwr / 2.0) * 100)) : null,
    ...bandLabels,
  };
}

function collectReadinessMetrics(
  score: number | null,
  load: Record<string, unknown> | null,
  acwr: number | null,
): Array<{ label: string; value: string }> {
  const metrics: Array<{ label: string; value: string }> = [];
  pushMetricNum(metrics, "就绪度", score, (n) => `${Math.round(n)} 分`);
  if (load) {
    pushMetricNum(metrics, "体能 CTL", load["current_ctl"] ?? load["ctl"], (n) => n.toFixed(1));
    pushMetricNum(metrics, "疲劳 ATL", load["current_atl"] ?? load["atl"], (n) => n.toFixed(1));
  }
  pushMetricNum(metrics, "ACWR", acwr, (n) => n.toFixed(2));
  return metrics;
}

function buildReadinessCard(callId: string, label: string, structured: Record<string, unknown>): UiCardSpec {
  const r = asRecord(structured["readiness"]);
  const load = asRecord(structured["recent_load"] ?? structured["training_load"] ?? structured["load"]);
  const score = asNum(r?.["score"]);
  const acwr = asNum(load?.["acwr"]);
  const metrics = collectReadinessMetrics(score, load, acwr);
  return {
    card_id: `get_athlete_snapshot-${callId}`,
    kind: "readiness",
    title: label,
    summary: asStr(structured, "summary") ?? "已读取今日恢复与负荷基线。",
    ...(metrics.length > 0 ? { metrics } : {}),
    gauge: buildReadinessGauge(score, r?.["level"], acwr),
    link: { label: "返回今日视图", href: "/" },
  };
}

function extractChartSeries(items: ReadonlyArray<Record<string, unknown>>): { labels: string[]; values: number[] } {
  const labels: string[] = [];
  const values: number[] = [];
  for (const item of items.slice(0, 7)) {
    const day = asStr(item, "start_time")?.slice(5, 10) ?? asStr(item, "name") ?? "课次";
    const km = asNum(item["distance_km"]) ?? (asNum(item["distance_m"]) ?? 0) / 1000;
    labels.push(day);
    values.push(Math.round(km * 10) / 10);
  }
  return { labels: labels.reverse(), values: values.reverse() };
}

function buildWorkoutsCard(callId: string, label: string, structured: Record<string, unknown>): UiCardSpec {
  const rawList = structured["activities"] ?? structured["items"];
  const rawItems = Array.isArray(rawList) ? rawList : [];
  const items = rawItems.map(asRecord).filter((x): x is Record<string, unknown> => x !== null);
  const first = items[0];
  const metrics: Array<{ label: string; value: string }> = [{ label: "匹配课次", value: `${items.length} 条` }];
  pushMetricNum(metrics, "最近平均心率", first?.["avg_hr"], (n) => `${n} bpm`);
  pushMetricNum(metrics, "TSS", first?.["tss"]);
  const series = extractChartSeries(items);
  return {
    card_id: `query_workouts-${callId}`,
    kind: "workout_review",
    title: label,
    summary: items.length > 0 ? `已检索最近 ${items.length} 条训练记录。` : "选定区间暂无已完成训练。",
    metrics,
    ...(series.labels.length >= 2 ? { chart: { ...series, unit: "km" } } : {}),
    link: { label: "查看分析页", href: "/analysis" },
  };
}

function buildSleepCard(callId: string, label: string, structured: Record<string, unknown>): UiCardSpec {
  const baseline = asRecord(structured["baseline_7d"]);
  const rawDays = structured["days"] ?? structured["items"];
  const items = Array.isArray(rawDays) ? rawDays : [];
  const metrics: Array<{ label: string; value: string }> = [{ label: "记录天数", value: `${items.length} 天` }];
  pushMetricNum(metrics, "7日HRV均值", baseline?.["hrv"]);
  pushMetricNum(metrics, "7日静息心率", baseline?.["resting_hr"] ?? baseline?.["rhr"], (n) => `${n} bpm`);
  return {
    card_id: `query_sleep_recovery-${callId}`,
    kind: "load_summary",
    title: label,
    summary: asStr(structured, "summary") ?? "已读取睡眠与恢复基线。",
    metrics,
  };
}

function buildPlanCard(callId: string, label: string, structured: Record<string, unknown>): UiCardSpec {
  const revId = asStr(structured, "revision_id");
  const pending = Array.isArray(structured["pending_adjustments"]) ? structured["pending_adjustments"].length : 0;
  const metrics: Array<{ label: string; value: string }> = [];
  if (revId) metrics.push({ label: "版本基线", value: revId.slice(0, 8) });
  metrics.push({ label: "待确认调整", value: `${pending} 条` });
  return {
    card_id: `get_active_plan-${callId}`,
    kind: "load_summary",
    title: label,
    summary: asStr(structured, "summary") ?? "已读取当前课表状态与待确认调整。",
    metrics,
  };
}

function buildGenericCard(toolName: string, callId: string, label: string, structured: Record<string, unknown>): UiCardSpec {
  const metrics: Array<{ label: string; value: string }> = [];
  for (const key of Object.keys(structured).slice(0, 4)) {
    const val = structured[key];
    if (typeof val === "string" || typeof val === "number") metrics.push({ label: key, value: String(val) });
  }
  return { card_id: `${toolName}-${callId}`, kind: toolName, title: label, summary: asStr(structured, "summary") ?? `${label}完成`, ...(metrics.length > 0 ? { metrics } : {}) };
}

export function buildUiCardFromToolResult(
  toolName: string,
  callId: string,
  label: string,
  structured: Record<string, unknown> | undefined,
): UiCardSpec | undefined {
  if (!structured) return undefined;
  switch (toolName) {
    case "get_athlete_snapshot": return buildReadinessCard(callId, label, structured);
    case "query_workouts": return buildWorkoutsCard(callId, label, structured);
    case "query_sleep_recovery": return buildSleepCard(callId, label, structured);
    case "get_active_plan": return buildPlanCard(callId, label, structured);
    default: return buildGenericCard(toolName, callId, label, structured);
  }
}
