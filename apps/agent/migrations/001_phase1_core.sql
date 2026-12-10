-- Phase 1 core schema for Running Man Agent Service (ADR-0001, ADR-0006, 06c)
-- Executed standalone on the dedicated agent PostgreSQL database (running_man_agent).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS deleted_accounts (
  athlete_id UUID PRIMARY KEY,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  event_id TEXT
);

CREATE TABLE IF NOT EXISTS agent_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  athlete_id UUID NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  active_run_id UUID,
  lock_owner TEXT,
  lock_epoch BIGINT NOT NULL DEFAULT 0,
  lock_expires_at TIMESTAMPTZ,
  context_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_sessions_athlete_updated
  ON agent_sessions (athlete_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS agent_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
  athlete_id UUID NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'tool')),
  client_message_id UUID,
  request_digest TEXT,
  run_id UUID,
  content_text TEXT NOT NULL DEFAULT '',
  ui_cards_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'committed'
    CHECK (status IN ('accepted', 'streaming', 'committed', 'failed', 'aborted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, client_message_id)
);

CREATE INDEX IF NOT EXISTS idx_agent_messages_session_created
  ON agent_messages (session_id, created_at ASC);

CREATE TABLE IF NOT EXISTS agent_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
  athlete_id UUID NOT NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('chat', 'event', 'job')),
  client_message_id UUID,
  status TEXT NOT NULL
    CHECK (status IN ('queued', 'running', 'completed', 'failed', 'aborted', 'short_circuited')),
  provider_name TEXT,
  model_id TEXT,
  route_kind TEXT NOT NULL DEFAULT 'chat',
  trace_id TEXT,
  tool_names TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  tool_calls_count INT NOT NULL DEFAULT 0,
  latency_ms INT,
  error_code TEXT,
  error_summary TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_agent_runs_athlete_started
  ON agent_runs (athlete_id, started_at DESC);

CREATE TABLE IF NOT EXISTS inbound_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  subject_id UUID NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'processed', 'ignored', 'failed')),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  error_summary TEXT
);

CREATE INDEX IF NOT EXISTS idx_inbound_events_received
  ON inbound_events (received_at DESC);

CREATE TABLE IF NOT EXISTS agent_model_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  protocol TEXT NOT NULL CHECK (protocol IN ('openai', 'anthropic', 'gemini')),
  base_url TEXT NOT NULL DEFAULT '',
  encrypted_api_key TEXT NOT NULL,
  api_key_last4 TEXT NOT NULL DEFAULT '',
  capabilities TEXT[] NOT NULL DEFAULT ARRAY['chat']::text[],
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS agent_model_bindings (
  purpose TEXT PRIMARY KEY CHECK (purpose IN ('chat_primary', 'chat_fast', 'embedding')),
  provider_id UUID NOT NULL REFERENCES agent_model_providers(id) ON DELETE RESTRICT,
  model_id TEXT NOT NULL,
  dimensions INT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (purpose = 'embedding' AND dimensions IS NOT NULL AND dimensions > 0)
    OR (purpose <> 'embedding')
  )
);

CREATE TABLE IF NOT EXISTS agent_runtime_config (
  singleton_id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  agent_enabled BOOLEAN NOT NULL DEFAULT true,
  default_daily_budget_tokens INT NOT NULL DEFAULT 120000 CHECK (default_daily_budget_tokens > 0),
  max_tool_calls_per_turn INT NOT NULL DEFAULT 6 CHECK (max_tool_calls_per_turn > 0),
  q12_daily_window_days INT NOT NULL DEFAULT 14 CHECK (q12_daily_window_days > 0),
  custom_redline_terms JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by_email TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO agent_runtime_config (singleton_id) VALUES (1) ON CONFLICT DO NOTHING;
