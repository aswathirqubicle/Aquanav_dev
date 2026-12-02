-- Photo groups get their own location, so the completion report and the photo
-- filter can group them by where the photos were taken.
--
-- Until now a group's location came only from the daily activity it was linked
-- to, and linking was optional. Almost no group was linked, so every project's
-- photos fell under "General / No Location".
--
-- Backfill, only for groups whose location is still empty:
--   1. Linked groups take their activity's location.
--   2. Unlinked groups take the location of the project's activities on the
--      same day, but only when that day has exactly one location. Days with
--      several locations stay empty, because the date alone cannot tell which
--      one is right. Those groups show as "General" until someone edits them.
-- No daily_activity_id is changed, so deleting activities works as before.

BEGIN;

ALTER TABLE project_photo_groups ADD COLUMN IF NOT EXISTS location text;

UPDATE project_photo_groups g
SET location = da.location
FROM daily_activities da
WHERE da.id = g.daily_activity_id
  AND coalesce(g.location, '') = ''
  AND coalesce(da.location, '') <> '';

UPDATE project_photo_groups g
SET location = one_day.location
FROM (
  SELECT g2.id, min(da.location) AS location
  FROM project_photo_groups g2
  JOIN daily_activities da
    ON da.project_id = g2.project_id
   AND da.date::date = g2.date::date
   AND coalesce(da.location, '') <> ''
  WHERE g2.daily_activity_id IS NULL
    AND coalesce(g2.location, '') = ''
  GROUP BY g2.id
  HAVING count(DISTINCT da.location) = 1
) one_day
WHERE g.id = one_day.id;

COMMIT;
