-- Client feedback with the signed form attached.
--
-- The client's paper "Project Feedback Form" is filled in on board and signed
-- by the vessel's appraiser. We keep free text plus the signed form (PDF or
-- image) as an attachment; the form's ratings are not stored as fields.
--
-- 1. employee_feedback gains an optional attachment (one file per entry).
-- 2. project_feedback is new: interim or completion appraisals of a project.
--
-- attachment_path is relative to the app's working directory, e.g.
-- uploads/employee-feedback/attachment-<timestamp>-<random>.pdf. Files are
-- served only through the authenticated download routes.
--
-- Idempotent: safe to run more than once.

ALTER TABLE employee_feedback ADD COLUMN IF NOT EXISTS attachment_path text;
ALTER TABLE employee_feedback ADD COLUMN IF NOT EXISTS attachment_original_name text;
ALTER TABLE employee_feedback ADD COLUMN IF NOT EXISTS attachment_mime_type text;

CREATE TABLE IF NOT EXISTS project_feedback (
  id serial PRIMARY KEY,
  project_id integer NOT NULL REFERENCES projects(id),
  appraisal_type text NOT NULL CHECK (appraisal_type IN ('interim', 'completion')),
  period_from date,
  period_to date,
  feedback text NOT NULL,
  attachment_path text,
  attachment_original_name text,
  attachment_mime_type text,
  created_by_id integer NOT NULL REFERENCES users(id),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  CHECK (period_from IS NULL OR period_to IS NULL OR period_from <= period_to)
);

CREATE INDEX IF NOT EXISTS project_feedback_project_id_idx
  ON project_feedback (project_id);
