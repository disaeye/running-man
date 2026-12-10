-- Configurable provider token pricing (USD per 1M tokens) for control-plane cost cap accuracy (N3).

ALTER TABLE agent_model_providers
  ADD COLUMN IF NOT EXISTS input_cost_per_mtok DOUBLE PRECISION
    CHECK (input_cost_per_mtok IS NULL OR input_cost_per_mtok >= 0),
  ADD COLUMN IF NOT EXISTS output_cost_per_mtok DOUBLE PRECISION
    CHECK (output_cost_per_mtok IS NULL OR output_cost_per_mtok >= 0),
  ADD COLUMN IF NOT EXISTS cache_read_cost_per_mtok DOUBLE PRECISION
    CHECK (cache_read_cost_per_mtok IS NULL OR cache_read_cost_per_mtok >= 0);
