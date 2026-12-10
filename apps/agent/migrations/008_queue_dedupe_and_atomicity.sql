-- Phase 3 hardening: event-level job deduplication and atomic singleton scheduling (06c §4 / ADR-0001)

ALTER TABLE agent_background_jobs
  ADD COLUMN IF NOT EXISTS dedupe_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_background_jobs_dedupe
  ON agent_background_jobs (job_name, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_background_jobs_singleton_pending
  ON agent_background_jobs (job_name)
  WHERE athlete_id IS NULL AND dedupe_key IS NULL AND status IN ('queued', 'running');
