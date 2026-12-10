-- Phase 2A knowledge base (ADR-0002, ADR-0006 补记, doc 06b §6.5, doc 09 §9.5).
-- The public sports-science corpus lives in the Agent database: it is the agent's own
-- cognitive state, never athlete training facts. Training facts stay in wind_runner and
-- are reachable only through the Python MCP tools.
--
-- Text and vectors are stored apart (ADR-0006 补记) so switching the embedding model or its
-- dimensions never touches chunk text: a reindex writes a new per-profile vector table and
-- flips the active profile pointer atomically.
--
-- pgvector cannot build HNSW on a dimension-less column (verified: "column does not have
-- dimensions"), so vectors live in one table per profile, created with a fixed dimension.
--
-- `src/store/knowledge-vectors.ts` creates each profile's table as
--   CREATE TABLE knowledge_vec_<profile hex> (
--     chunk_id UUID PRIMARY KEY REFERENCES knowledge_chunks(chunk_id) ON DELETE CASCADE,
--     embedding vector(<dimensions>) NOT NULL
--   );
--   CREATE INDEX ... USING hnsw (embedding vector_cosine_ops);
-- The table name is derived from profile_id only, never from operator input, so it cannot
-- carry SQL injection despite being interpolated.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS knowledge_sources (
  source_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  doi TEXT NOT NULL DEFAULT '',
  license_note TEXT NOT NULL DEFAULT '',
  -- 1 = DOI peer reviewed, 2 = association guideline / monograph, 3 = popular science.
  evidence_level SMALLINT NOT NULL CHECK (evidence_level BETWEEN 1 AND 3),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn')),
  imported_by TEXT NOT NULL DEFAULT 'system',
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  withdrawn_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_knowledge_sources_status
  ON knowledge_sources (status, evidence_level);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  chunk_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES knowledge_sources(source_id) ON DELETE CASCADE,
  -- Heading path of the H2/H3 tree; child chunks carry the full path. Never a byte offset.
  section_path TEXT NOT NULL,
  content TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  sport_type TEXT NOT NULL DEFAULT 'running',
  topic TEXT NOT NULL DEFAULT 'general',
  injury_tag TEXT NOT NULL DEFAULT 'none',
  evidence_level SMALLINT NOT NULL CHECK (evidence_level BETWEEN 1 AND 3),
  chunk_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_id, section_path)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_filters
  ON knowledge_chunks (sport_type, topic, injury_tag, evidence_level);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_content_trgm
  ON knowledge_chunks USING gin (content gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_section_trgm
  ON knowledge_chunks USING gin (section_path gin_trgm_ops);

-- One row per embedding profile. `vector_table` names the physical table that holds that
-- profile's vectors; it is derived from profile_id and never user supplied.
CREATE TABLE IF NOT EXISTS knowledge_embedding_profiles (
  profile_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID REFERENCES agent_model_providers(id) ON DELETE RESTRICT,
  model_id TEXT NOT NULL,
  dimensions INT NOT NULL CHECK (dimensions > 0),
  vector_table TEXT NOT NULL UNIQUE,
  vector_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS knowledge_active_profile (
  singleton_id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  profile_id UUID NOT NULL REFERENCES knowledge_embedding_profiles(profile_id) ON DELETE RESTRICT,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  activated_by TEXT NOT NULL DEFAULT 'system'
);
