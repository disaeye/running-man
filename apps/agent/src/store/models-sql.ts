export const PROVIDER_COLUMNS = `
  id::text AS id, name, protocol, base_url, api_key_last4, capabilities,
  input_cost_per_mtok, output_cost_per_mtok, cache_read_cost_per_mtok, models_json AS models,
  enabled, created_at::text AS created_at, updated_at::text AS updated_at
`;

export const UPDATE_PROVIDER_SQL = `
  UPDATE agent_model_providers
     SET name = $2, protocol = $3, base_url = $4,
         encrypted_api_key = COALESCE($5, encrypted_api_key),
         api_key_last4 = COALESCE($6, api_key_last4),
         capabilities = $7, enabled = COALESCE($8, enabled),
         input_cost_per_mtok = COALESCE($9, input_cost_per_mtok),
         output_cost_per_mtok = COALESCE($10, output_cost_per_mtok),
         cache_read_cost_per_mtok = COALESCE($11, cache_read_cost_per_mtok),
         models_json = $12::jsonb,
         updated_at = now()
   WHERE id = $1
   RETURNING ${PROVIDER_COLUMNS}`;

export const INSERT_PROVIDER_SQL = `
  INSERT INTO agent_model_providers
    (name, protocol, base_url, encrypted_api_key, api_key_last4, capabilities, enabled,
     input_cost_per_mtok, output_cost_per_mtok, cache_read_cost_per_mtok, models_json)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
  RETURNING ${PROVIDER_COLUMNS}`;

export const UPSERT_BINDING_SQL = `
  INSERT INTO agent_model_bindings (purpose, provider_id, model_id, dimensions, enabled)
  VALUES ($1, $2, $3, $4, $5)
  ON CONFLICT (purpose) DO UPDATE SET
    provider_id = EXCLUDED.provider_id, model_id = EXCLUDED.model_id,
    dimensions = EXCLUDED.dimensions, enabled = EXCLUDED.enabled, updated_at = now()
  RETURNING purpose, provider_id::text AS provider_id, model_id, dimensions, enabled,
            updated_at::text AS updated_at`;

export const RESOLVE_BINDING_SQL = `
  SELECT b.purpose, b.provider_id::text AS provider_id, p.name AS provider_name,
         p.protocol, p.base_url, p.encrypted_api_key, b.model_id, b.dimensions, b.enabled,
         p.input_cost_per_mtok, p.output_cost_per_mtok, p.cache_read_cost_per_mtok
    FROM agent_model_bindings b
    JOIN agent_model_providers p ON p.id = b.provider_id
   WHERE b.purpose = $1 AND b.enabled = true AND p.enabled = true`;

export const PROVIDER_SECRET_SQL = `
  SELECT id::text AS id, name, protocol, base_url, encrypted_api_key, capabilities, models_json AS models,
         input_cost_per_mtok, output_cost_per_mtok, cache_read_cost_per_mtok
    FROM agent_model_providers WHERE id = $1`;
