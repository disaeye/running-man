-- Phase 3 schema: proactive coach deliveries, automated evals, and runtime pacing overrides

CREATE TABLE IF NOT EXISTS proactive_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  athlete_id UUID NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('delivered', 'suppressed')),
  suppression_reason TEXT,
  channel TEXT NOT NULL DEFAULT 'in_app',
  session_id UUID REFERENCES agent_sessions(id) ON DELETE SET NULL,
  message_id UUID REFERENCES agent_messages(id) ON DELETE SET NULL,
  summary_text TEXT NOT NULL DEFAULT '',
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (athlete_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_proactive_deliveries_athlete_created
  ON proactive_deliveries (athlete_id, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_evals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL UNIQUE REFERENCES agent_runs(id) ON DELETE CASCADE,
  athlete_id UUID NOT NULL,
  skill_name TEXT,
  overall_score DOUBLE PRECISION NOT NULL,
  numeric_faithful BOOLEAN NOT NULL DEFAULT true,
  guardrail_compliant BOOLEAN NOT NULL DEFAULT true,
  citation_supported BOOLEAN NOT NULL DEFAULT true,
  dimensions_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'reviewed', 'archived', 'golden_candidate')),
  reviewer_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_evals_status_created
  ON agent_evals (review_status, created_at DESC);

ALTER TABLE agent_runtime_config
  ADD COLUMN IF NOT EXISTS pacing_json JSONB NOT NULL DEFAULT '{}'::jsonb;
