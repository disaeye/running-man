-- The catalog is scoped to an API provider, not models.dev's display/vendor slug.
ALTER TABLE agent_model_providers
  ADD COLUMN IF NOT EXISTS models_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE agent_model_providers
  DROP CONSTRAINT IF EXISTS agent_model_providers_models_json_array_check;
ALTER TABLE agent_model_providers
  ADD CONSTRAINT agent_model_providers_models_json_array_check
  CHECK (jsonb_typeof(models_json) = 'array');

UPDATE agent_model_providers p
   SET models_json = COALESCE(existing.models, '[]'::jsonb)
  FROM (
    SELECT b.provider_id,
           jsonb_agg(jsonb_build_object(
             'model_id', b.model_id,
             'display_name', b.model_id,
             'canonical_model_id', b.model_id,
             'source', 'manual',
             'capabilities', CASE WHEN b.purpose = 'embedding' THEN jsonb_build_array('embedding')
                                  WHEN b.purpose = 'decision' THEN jsonb_build_array('decision')
                                  ELSE jsonb_build_array('chat') END,
             'dimensions', b.dimensions
           )) AS models
      FROM agent_model_bindings b
     GROUP BY b.provider_id
  ) existing
 WHERE p.id = existing.provider_id;
