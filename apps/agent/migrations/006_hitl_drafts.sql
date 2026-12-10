-- Phase 2C HITL plan drafts and cross-DB authoritative reconciliation state (06b, 06c, ADR-0011)

CREATE TABLE IF NOT EXISTS plan_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  athlete_id UUID NOT NULL,
  session_id UUID REFERENCES agent_sessions(id) ON DELETE SET NULL,
  goal_id UUID NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('daily_adjust', 'weekly_replan', 'macro_cycle')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'committing', 'applied', 'rejected', 'expired')),
  payload_bytes TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  diff_summary JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  affected_event_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  rationale TEXT NOT NULL DEFAULT '',
  resolution_id UUID,
  commit_deadline TIMESTAMPTZ,
  revision_id UUID,
  resolution_reason TEXT,
  violations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plan_drafts_athlete_status
  ON plan_drafts (athlete_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_plan_drafts_committing
  ON plan_drafts (status, updated_at) WHERE status IN ('pending', 'committing');
