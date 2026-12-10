-- Support optional `decision` model purpose (falls back to `chat_fast` when unbound or disabled)

ALTER TABLE agent_model_bindings
  DROP CONSTRAINT IF EXISTS agent_model_bindings_purpose_check;

ALTER TABLE agent_model_bindings
  ADD CONSTRAINT agent_model_bindings_purpose_check
  CHECK (purpose IN ('chat_primary', 'chat_fast', 'decision', 'embedding'));
