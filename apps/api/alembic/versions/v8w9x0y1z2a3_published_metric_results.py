"""Keep computation attempts separate from the result set visible to readers."""

from alembic import op

revision = "v8w9x0y1z2a3"
down_revision = "u7v8w9x0y1z2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE computation_runs ADD COLUMN input_timezone TEXT;
        DROP INDEX IF EXISTS uq_computation_runs_success_fingerprint;
        ALTER TABLE computation_runs ADD CONSTRAINT uq_computation_run_owner_kind
            UNIQUE (athlete_id, computation_kind, id);

        CREATE TABLE published_metric_results (
            athlete_id UUID NOT NULL,
            computation_kind TEXT NOT NULL,
            computation_run_id UUID NOT NULL,
            PRIMARY KEY (athlete_id, computation_kind),
            CONSTRAINT fk_published_metric_run FOREIGN KEY (
                athlete_id, computation_kind, computation_run_id
            ) REFERENCES computation_runs (athlete_id, computation_kind, id) ON DELETE CASCADE
        );

        ALTER TABLE derived_metric_facts DROP CONSTRAINT IF EXISTS uq_derived_metric_fact_version;
        ALTER TABLE derived_metric_facts ADD CONSTRAINT uq_derived_metric_fact_run
            UNIQUE (computation_run_id, subject_type, subject_key, metric_key, effective_at);

        CREATE OR REPLACE VIEW current_derived_metric_facts AS
        SELECT DISTINCT ON (f.athlete_id, f.subject_type, f.subject_key, f.metric_key) f.*
        FROM derived_metric_facts AS f
        JOIN computation_runs AS r ON r.id = f.computation_run_id AND r.athlete_id = f.athlete_id
        LEFT JOIN published_metric_results AS p
            ON p.athlete_id = r.athlete_id AND p.computation_kind = r.computation_kind
        WHERE r.status = 'success' AND (
            p.computation_run_id = r.id
            OR (p.computation_run_id IS NULL AND r.input_timezone IS NULL)
        )
        ORDER BY f.athlete_id, f.subject_type, f.subject_key, f.metric_key,
            f.effective_at DESC, f.computed_at DESC, f.id DESC;
    """)


def downgrade() -> None:
    # The old schema cannot represent retained result sets. Keep the published
    # result, and retain older attempt rows as skipped audit entries.
    op.execute("""
        DELETE FROM derived_metric_facts AS f USING computation_runs AS r
        WHERE r.id = f.computation_run_id AND r.input_timezone IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM published_metric_results p WHERE p.computation_run_id = r.id
          );
        DELETE FROM derived_metric_facts AS f USING computation_runs AS r, published_metric_results AS p
        WHERE r.id = f.computation_run_id AND r.input_timezone IS NULL
          AND p.athlete_id = r.athlete_id AND p.computation_kind = r.computation_kind;
        WITH attempts AS (
            SELECT r.id, row_number() OVER (
                PARTITION BY r.athlete_id, r.computation_kind, r.algorithm_version, r.input_fingerprint
                ORDER BY (p.computation_run_id IS NOT NULL) DESC, r.finished_at DESC NULLS LAST, r.id
            ) AS position
            FROM computation_runs r
            LEFT JOIN published_metric_results p ON p.computation_run_id = r.id
            WHERE r.status = 'success'
        )
        UPDATE computation_runs r SET status = 'skipped'
        FROM attempts a WHERE r.id = a.id AND a.position > 1;

        CREATE OR REPLACE VIEW current_derived_metric_facts AS
        SELECT DISTINCT ON (f.athlete_id, f.subject_type, f.subject_key, f.metric_key) f.*
        FROM derived_metric_facts AS f
        JOIN computation_runs AS r ON r.id = f.computation_run_id
        WHERE r.status = 'success'
        ORDER BY f.athlete_id, f.subject_type, f.subject_key, f.metric_key,
            f.effective_at DESC, f.computed_at DESC, f.id DESC;

        DROP TABLE published_metric_results;
        ALTER TABLE computation_runs DROP CONSTRAINT uq_computation_run_owner_kind;
        ALTER TABLE computation_runs DROP COLUMN input_timezone;
        CREATE UNIQUE INDEX uq_computation_runs_success_fingerprint
            ON computation_runs (athlete_id, computation_kind, algorithm_version, input_fingerprint)
            WHERE status = 'success';
        ALTER TABLE derived_metric_facts DROP CONSTRAINT uq_derived_metric_fact_run;
        ALTER TABLE derived_metric_facts ADD CONSTRAINT uq_derived_metric_fact_version
            UNIQUE (athlete_id, subject_type, subject_key, metric_key, effective_at, algorithm_version);
    """)
