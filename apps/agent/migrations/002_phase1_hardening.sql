-- Phase 1 hardening migration: multi-dimensional budget/spend/checkpoint, guardrail tracking,
-- spec run statuses, daily cost cap, and cross-session client_message_id idempotency.

ALTER TABLE agent_runs
  ADD COLUMN IF NOT EXISTS lock_epoch BIGINT,
  ADD COLUMN IF NOT EXISTS budget_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS spent_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS checkpoint_json JSONB,
  ADD COLUMN IF NOT EXISTS skill_name TEXT,
  ADD COLUMN IF NOT EXISTS skill_version INT,
  ADD COLUMN IF NOT EXISTS guardrail_action TEXT,
  ADD COLUMN IF NOT EXISTS guardrail_category TEXT,
  ADD COLUMN IF NOT EXISTS cache_read_tokens INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0;

DO $$
DECLARE c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'agent_runs'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE agent_runs DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE agent_runs
  ADD CONSTRAINT agent_runs_status_check
  CHECK (
    status IN (
      'queued',
      'accepted',
      'running',
      'awaiting_input',
      'produced',
      'blocked',
      'completed',
      'failed',
      'aborted',
      'cancelled',
      'short_circuited'
    )
  );

DO $$
DECLARE c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'agent_messages'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE agent_messages DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE agent_messages
  ADD CONSTRAINT agent_messages_status_check
  CHECK (status IN ('accepted', 'streaming', 'committed', 'failed', 'aborted', 'cancelled'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_messages_athlete_client_msg
  ON agent_messages (athlete_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

ALTER TABLE agent_runtime_config
  ADD COLUMN IF NOT EXISTS daily_cost_cap_usd DOUBLE PRECISION NOT NULL DEFAULT 3.0
    CHECK (daily_cost_cap_usd > 0),
  ADD COLUMN IF NOT EXISTS budgets_json JSONB NOT NULL DEFAULT '{}'::jsonb;
