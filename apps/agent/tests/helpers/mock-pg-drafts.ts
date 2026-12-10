import type pg from "pg";
import type { DraftRuleIssue, PlanDraftRecord } from "../../src/store/types.js";
import { ok } from "./mock-pg.js";

function parseJsonVal<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  return JSON.parse(raw) as T;
}

function handleDraftUpdates(drafts: Map<string, PlanDraftRecord>, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.startsWith("UPDATE plan_drafts SET status = 'committing'")) {
    const [id, athleteId, sha, resId, deadline] = values as [string, string, string, string, string];
    const prev = drafts.get(id);
    if (!prev || prev.athlete_id !== athleteId || prev.status !== "pending" || prev.payload_sha256 !== sha || Date.parse(prev.expires_at) <= Date.now()) return ok([]);
    const next: PlanDraftRecord = { ...prev, status: "committing", resolution_id: resId, commit_deadline: deadline, updated_at: new Date().toISOString() };
    drafts.set(id, next);
    return ok([next]);
  }
  if (sql.startsWith("UPDATE plan_drafts SET status = $4")) {
    const [id, athleteId, resId, status, revId, reason, rawWarn, rawViol] = values as [
      string, string, string | null, "applied" | "expired", string | null, string | null, string | null, string | null,
    ];
    const prev = drafts.get(id);
    if (!prev || prev.athlete_id !== athleteId || prev.status !== "committing" || (resId !== null && prev.resolution_id !== resId)) return ok([]);
    const next: PlanDraftRecord = {
      ...prev, status, revision_id: revId ?? prev.revision_id, resolution_reason: reason ?? prev.resolution_reason,
      warnings_json: parseJsonVal<DraftRuleIssue[]>(rawWarn, [...prev.warnings_json]),
      violations_json: parseJsonVal<DraftRuleIssue[]>(rawViol, [...prev.violations_json]),
      resolved_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    drafts.set(id, next);
    return ok([next]);
  }
  if (sql.startsWith("UPDATE plan_drafts SET status = 'rejected'")) {
    const prev = drafts.get(String(values[0]));
    if (!prev || prev.athlete_id !== values[1] || prev.status !== "pending" || Date.parse(prev.expires_at) <= Date.now()) return ok([]);
    const next: PlanDraftRecord = { ...prev, status: "rejected", resolution_reason: "USER_REJECTED", resolved_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    drafts.set(prev.id, next);
    return ok([next]);
  }
  return null;
}

function handleDraftLifecycleUpdates(drafts: Map<string, PlanDraftRecord>, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.startsWith("UPDATE plan_drafts SET status = 'expired', resolution_reason = 'TTL_EXPIRED'")) {
    let n = 0;
    for (const [id, d] of drafts) {
      if (d.status === "pending" && Date.parse(d.expires_at) <= Date.now()) {
        drafts.set(id, { ...d, status: "expired", resolution_reason: "TTL_EXPIRED", resolved_at: new Date().toISOString(), updated_at: new Date().toISOString() });
        n += 1;
      }
    }
    return ok([], n);
  }
  if (sql.startsWith("UPDATE plan_drafts SET status = 'expired', resolution_reason = $3")) {
    const [athleteId, rawIds, reason] = values as [string, ReadonlyArray<string>, string];
    const hit = new Set(rawIds);
    let n = 0;
    for (const [id, d] of drafts) {
      if (d.athlete_id === athleteId && d.status === "pending" && d.affected_event_ids.some((eid) => hit.has(eid))) {
        drafts.set(id, { ...d, status: "expired", resolution_reason: reason, resolved_at: new Date().toISOString(), updated_at: new Date().toISOString() });
        n += 1;
      }
    }
    return ok([], n);
  }
  return null;
}

export function execDraftSql(drafts: Map<string, PlanDraftRecord>, sql: string, values: unknown[]): pg.QueryResult<pg.QueryResultRow> | null {
  if (sql.startsWith("DELETE FROM plan_drafts WHERE athlete_id")) {
    let n = 0;
    for (const [id, d] of drafts) if (d.athlete_id === values[0]) { drafts.delete(id); n += 1; }
    return ok([], n);
  }
  if (sql.startsWith("INSERT INTO plan_drafts")) {
    const now = new Date().toISOString();
    const row: PlanDraftRecord = {
      id: String(values[0]), athlete_id: String(values[1]), session_id: String(values[2]),
      goal_id: String(values[3]), scope: values[4] as PlanDraftRecord["scope"], status: "pending",
      payload_bytes: String(values[5]), payload_sha256: String(values[6]),
      diff_summary: parseJsonVal<string[]>(values[7], []), warnings_json: parseJsonVal<DraftRuleIssue[]>(values[8], []),
      notes_json: parseJsonVal<string[]>(values[9], []), affected_event_ids: [...(values[10] as string[])],
      rationale: String(values[11]), resolution_id: null, commit_deadline: null, revision_id: null,
      resolution_reason: null, violations_json: [], expires_at: String(values[12]), resolved_at: null,
      created_at: now, updated_at: now,
    };
    drafts.set(row.id, row);
    return ok([row]);
  }
  if (sql.includes("FROM plan_drafts WHERE id = $1 AND athlete_id = $2")) {
    const d = drafts.get(String(values[0]));
    return ok(d && d.athlete_id === values[1] ? [d] : []);
  }
  if (sql.includes("FROM plan_drafts WHERE athlete_id = $1 AND id = ANY($2::uuid[])")) {
    const ids = new Set(values[1] as string[]);
    return ok([...drafts.values()].filter((d) => d.athlete_id === values[0] && ids.has(d.id)));
  }
  if (sql.includes("FROM plan_drafts WHERE status = 'committing'")) {
    const cutoff = Date.now() - 5000;
    return ok([...drafts.values()].filter((d) => d.status === "committing" && Date.parse(d.updated_at) < cutoff).slice(0, Number(values[0] ?? 25)));
  }
  return handleDraftUpdates(drafts, sql, values) ?? handleDraftLifecycleUpdates(drafts, sql, values);
}
