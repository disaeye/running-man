-- Phase 2B long-term memory, rolling compaction pointer, and PG durable queue (ADR-0001, ADR-0006, 06b, 06c)

ALTER TABLE agent_sessions
  ADD COLUMN IF NOT EXISTS last_compacted_msg_id UUID;

CREATE TABLE IF NOT EXISTS user_preferences (
  athlete_id UUID PRIMARY KEY,
  agent_tone TEXT NOT NULL DEFAULT 'analytical' CHECK (agent_tone IN ('analytical', 'concise', 'encouraging')),
  extra_constraints JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INT NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL DEFAULT 'user',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  athlete_id UUID NOT NULL,
  memory_type TEXT NOT NULL DEFAULT 'experience_note' CHECK (memory_type IN ('standing_profile', 'experience_note')),
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (category IN ('general', 'injury_history', 'training_preference', 'recovery_pattern', 'race_goal')),
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'proposed', 'archived')),
  author TEXT NOT NULL DEFAULT 'user' CHECK (author IN ('user', 'agent')),
  source_session_id UUID REFERENCES agent_sessions(id) ON DELETE SET NULL,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_memories_athlete_status
  ON user_memories (athlete_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_memories_content_trgm
  ON user_memories USING gin (content gin_trgm_ops);

CREATE TABLE IF NOT EXISTS user_memory_vectors (
  memory_id UUID PRIMARY KEY REFERENCES user_memories(id) ON DELETE CASCADE,
  athlete_id UUID NOT NULL,
  provider_id UUID,
  model_id TEXT NOT NULL,
  dimensions INT NOT NULL CHECK (dimensions > 0),
  embedding vector NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_memory_vectors_athlete_model
  ON user_memory_vectors (athlete_id, model_id, dimensions);

CREATE TABLE IF NOT EXISTS agent_background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name TEXT NOT NULL,
  athlete_id UUID,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 3,
  run_after TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at TIMESTAMPTZ,
  locked_by TEXT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_background_jobs_pending
  ON agent_background_jobs (status, run_after);

CREATE INDEX IF NOT EXISTS idx_agent_background_jobs_athlete
  ON agent_background_jobs (athlete_id);
