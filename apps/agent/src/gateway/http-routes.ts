/**
 * Canonical route manifest handled by apps/agent HTTP server.
 * Reconciled against contracts/agent/v1/agent-http.yaml by scripts/check_agent_contract_drift.py
 * and runtime-verified by tests/agent-http-contract.test.ts.
 */

export const AGENT_PROXY_ROUTES: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["/chat", ["POST"]],
  ["/chat/steer", ["POST"]],
  ["/sessions", ["GET"]],
  ["/sessions/{session_id}", ["GET"]],
  ["/preferences", ["GET", "PATCH"]],
  ["/memories", ["GET", "POST"]],
  ["/memories/{memory_id}", ["PATCH", "DELETE"]],
  ["/drafts/{draft_id}", ["GET"]],
  ["/drafts/{draft_id}/confirm", ["POST"]],
  ["/drafts/{draft_id}/reject", ["POST"]],
  ["/admin/config", ["GET", "PATCH"]],
  ["/admin/models", ["GET", "POST"]],
  ["/admin/models/bindings", ["PUT"]],
  ["/admin/models/bindings/{purpose}", ["DELETE"]],
  ["/admin/models/{provider_id}", ["PUT", "DELETE"]],
  ["/admin/models/{provider_id}/test", ["POST"]],
  ["/admin/models/{provider_id}/catalog", ["GET"]],
  ["/admin/runs", ["GET"]],
  ["/admin/jobs", ["GET"]],
  ["/admin/knowledge/sources", ["GET", "POST"]],
  ["/admin/knowledge/parse", ["POST"]],
  ["/admin/knowledge/sources/{source_id}/chunks", ["GET"]],
  ["/admin/knowledge/sources/{source_id}/withdraw", ["POST"]],
  ["/admin/knowledge/reindex", ["POST"]],
  ["/admin/knowledge/debug", ["POST"]],
  ["/proactive", ["GET"]],
  ["/admin/jobs/{job_id}/retry", ["POST"]],
  ["/admin/jobs/trigger", ["POST"]],
  ["/admin/events/{event_id}/replay", ["POST"]],
  ["/admin/evals", ["GET"]],
  ["/admin/evals/{eval_id}", ["PATCH"]],
];

export const AGENT_SERVICE_ENDPOINTS: ReadonlyArray<readonly [string, ReadonlyArray<string>, string]> = [
  ["/health", ["GET"], "none"],
  ["/internal/events", ["POST"], "hmac_sha256"],
];
