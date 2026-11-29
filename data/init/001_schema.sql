-- La LibrAIrie database schema
-- Runs automatically when the database is first created.

-- Users
CREATE TABLE users (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username    TEXT NOT NULL UNIQUE,
  email       TEXT NOT NULL UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Cached book details from Open Library, keyed by work ID (e.g. OL27448W)
CREATE TABLE books (
  work_id             TEXT PRIMARY KEY CHECK (work_id ~ '^OL[0-9]+W$'),
  title               TEXT NOT NULL,
  authors             TEXT[] NOT NULL DEFAULT '{}',     -- empty array when unknown
  cover_id            INTEGER,                          -- NULL when no cover
  subjects            JSONB NOT NULL DEFAULT '[]',
  first_publish_year  INTEGER,
  page_count          INTEGER CHECK (page_count IS NULL OR page_count > 0),
  cached_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Named shelves belonging to a user
CREATE TABLE shelves (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)                                -- no duplicate shelf names per user
);

-- Books on shelves, with reading status, rating, and notes
CREATE TABLE shelf_entries (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shelf_id    INTEGER NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
  work_id     TEXT NOT NULL REFERENCES books(work_id),
  status      TEXT NOT NULL DEFAULT 'want_to_read'
              CHECK (status IN ('want_to_read', 'reading', 'read')),
  rating      SMALLINT CHECK (rating BETWEEN 1 AND 5),  -- NULL when unrated
  notes       TEXT,
  added_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shelf_id, work_id)                            -- duplicate entry -> 409
);

-- AI concierge recommendations (owned by the Recommendation service)
CREATE TABLE recommendations (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_id          TEXT NOT NULL REFERENCES books(work_id),
  request_text     TEXT NOT NULL,
  explanation      TEXT,
  status           TEXT NOT NULL DEFAULT 'proposed'
                   CHECK (status IN ('proposed', 'accepted', 'rejected')),
  -- Why the user rejected it: never suggest again, or not for 14 days
  decision_reason  TEXT CHECK (decision_reason IN ('not_interested', 'not_now')),
  decided_at       TIMESTAMPTZ,                         -- when it was accepted or rejected
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT recommendations_reason_only_when_rejected
    CHECK ((status = 'rejected') = (decision_reason IS NOT NULL)),
  CONSTRAINT recommendations_decided_at_when_decided
    CHECK ((status = 'proposed') = (decided_at IS NULL))
);

-- Indexes for common lookups (history joins, per-user queries)
CREATE INDEX idx_shelf_entries_work_id ON shelf_entries (work_id);
CREATE INDEX idx_recommendations_user_id ON recommendations (user_id);

-- Keep shelf_entries.updated_at current on every update
CREATE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER shelf_entries_updated_at
  BEFORE UPDATE ON shelf_entries
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();