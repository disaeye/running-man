# Domain event outbox

> **Status: implemented in the data service.** Agent consumption and deduplication are planned, not yet implemented.

`domain_events` carries the events the agent service must hear about. It is the
data service's half of the contract in `contracts/agent/v1/events.yaml`; the
vocabulary is rendered into `domain/generated/agent_events.py` by
`scripts/generate_agent_contract.py`, and a gate refuses drift.

## Where events come from

| Event | Written by | When |
|---|---|---|
| `workout_synced` | `application/computation/orchestration.py` | the recompute chain finished for an athlete |
| `wellness_updated` | `application/integrations/sync_job_phases.py` | a wellness sync wrote rows |
| `plan_adjustment_proposed` | `application/plan/adjustment_pipeline.py` | a pending adjustment was recorded |
| `plan_adjustment_applied` | `application/plan/adjustment_decision.py` | the athlete accepted an adjustment |
| `plan_adjustment_rejected` | `application/plan/adjustment_decision.py` | the athlete kept the original plan |
| `notification_raised` | `application/notifications/rules.py` | a notification rule fired |
| `plan_committed` | `application/plan/draft_commit.py` | an athlete-approved draft was applied |
| `plan_manually_changed` | `application/calendar/manual_changes.py` | a tracked calendar edit was made |
| `account_deleted` | `infrastructure/repositories/account.py` | after the account cascade, same transaction |

Adjustment, manual calendar, notification and draft events are written on the
same connection as their associated change. `account_deleted` is recorded after
the cascade in that same transaction, with an empty payload and the identifier
in `subject_id`. `workout_synced` is different: the recompute chain writes it on
a separate connection after its preceding steps; it is not atomic with them.
The outbox validates normal event payloads against the contract at write time
(`application/events/outbox.py`); account deletion records its empty payload
through the repository.

## Delivery

A dispatcher started in the API lifespan (`application/events/dispatcher.py`)
delivers pending rows to the **complete endpoint URL** in `AGENT_INTERNAL_URL`
(for example `http://127.0.0.1:31005/internal/events` in a same-host setup)
every 5 s in batches of 50, signing the body with `AGENT_EVENTS_SECRET` (`X-Signature`, HMAC-SHA256) and
repeating the id in `X-Event-Id`. Rows are claimed with `FOR UPDATE SKIP
LOCKED`, so two API processes never hand out the same event.

With the URL or the secret unset the dispatcher stays idle and rows accumulate
as `pending`; nothing else about the API changes. A failed delivery doubles the
backoff from 60 s and the row becomes `failed` after 20 attempts (`last_error`
says why). Rows of type `account_deleted` are deleted once delivered, never
kept: the id in `subject_id` must not outlive the purge it asks for.

## Operating on it

```bash
# Pending and failed rows for one athlete (read-only)
psql "$DATABASE_URL" -c "SELECT event_type, status, attempts, last_error, next_attempt_at
  FROM domain_events WHERE athlete_id = '<uuid>' OR subject_id = '<uuid>'
  ORDER BY created_at DESC LIMIT 20"

# Replay a failed row after the agent is fixed
psql "$DATABASE_URL" -c "UPDATE domain_events SET status = 'pending', attempts = 0,
  next_attempt_at = now() WHERE event_id = '<uuid>'"
```

The table is part of the account-deletion cascade (`athlete_id` is a foreign
key with `ON DELETE CASCADE`; `tests/integration/test_account_deletion.py`
covers it) and of `pg_dump` backups. Delivery is at least once; the future
agent consumer must deduplicate on `event_id`. The URL and secret are both
required for delivery, and an agent endpoint has not yet been implemented.
