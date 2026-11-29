-- Update for databases created before the Recommendation service (2026-11-25).
-- New databases get these columns from data/init/001_schema.sql; this script brings an
-- existing database up to date without losing data. Safe to run more than once.
--
-- Local (Docker Compose), from the repo root:
--   docker exec -i librairie-db psql -U <user> -d <database> < data/updates/001_recommendation_decisions.sql
-- Or start from scratch instead: docker compose down -v && docker compose up -d (deletes local data)

ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS decision_reason TEXT
  CHECK (decision_reason IN ('not_interested', 'not_now'));
ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ;

-- Rows decided before these columns existed: use the creation time, and treat old rejections
-- as "not interested", so the constraints below hold
UPDATE recommendations SET decided_at = created_at WHERE status <> 'proposed' AND decided_at IS NULL;
UPDATE recommendations SET decision_reason = 'not_interested' WHERE status = 'rejected' AND decision_reason IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recommendations_reason_only_when_rejected') THEN
    ALTER TABLE recommendations ADD CONSTRAINT recommendations_reason_only_when_rejected
      CHECK ((status = 'rejected') = (decision_reason IS NOT NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recommendations_decided_at_when_decided') THEN
    ALTER TABLE recommendations ADD CONSTRAINT recommendations_decided_at_when_decided
      CHECK ((status = 'proposed') = (decided_at IS NULL));
  END IF;
END $$;
