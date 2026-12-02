-- One row per real outbound call to VesselFinder's /vessels endpoint, made by
-- the project Live Location tab. Cache hits, sample data (no key stored) and
-- the free /status credit check are not recorded.
--
-- History starts from when this migration is applied; earlier lookups were
-- never recorded and cannot be reconstructed.
--
-- user_id and project_id are nullable with ON DELETE SET NULL so that deleting
-- a user (users are hard-deleted) never fails because of usage history, and
-- the usage row itself survives.
--
-- error_message never contains the API key: the application redacts it before
-- writing.

CREATE TABLE IF NOT EXISTS vessel_finder_usage_log (
  id serial PRIMARY KEY,
  called_at timestamp NOT NULL DEFAULT now(),
  user_id integer REFERENCES users(id) ON DELETE SET NULL,
  project_id integer REFERENCES projects(id) ON DELETE SET NULL,
  imo text NOT NULL,
  source text NOT NULL CHECK (source IN ('terrestrial', 'satellite')),
  success boolean NOT NULL,
  records_returned integer,
  error_message text
);

CREATE INDEX IF NOT EXISTS vessel_finder_usage_log_called_at_idx
  ON vessel_finder_usage_log (called_at);
CREATE INDEX IF NOT EXISTS vessel_finder_usage_log_project_id_idx
  ON vessel_finder_usage_log (project_id);
CREATE INDEX IF NOT EXISTS vessel_finder_usage_log_user_id_idx
  ON vessel_finder_usage_log (user_id);
