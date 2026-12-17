ALTER TABLE agent_background_jobs
  ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;

UPDATE agent_background_jobs
SET finished_at = updated_at
WHERE status IN ('completed', 'failed', 'cancelled') AND finished_at IS NULL;
