// Rules for a photo group's daily activity link and location, shared by the
// create and edit routes so both enforce the same thing.
//
// A group must be linked to one of the project's daily activities, and must
// have a location. The location defaults to the activity's own; the uploader
// may pick another (one day can cover several places).

export const ACTIVITY_REQUIRED_MESSAGE =
  "Link the photos to a daily activity";
export const ACTIVITY_NOT_IN_PROJECT_MESSAGE =
  "Daily activity does not belong to this project";
export const LOCATION_REQUIRED_MESSAGE = "Location is required";

export type PhotoGroupLinkResult =
  | { error: string }
  | { dailyActivityId: number; location: string };

export function resolvePhotoGroupLink(
  input: { dailyActivityId?: unknown; location?: unknown },
  projectActivities: Array<{ id: number; location?: string | null }>,
): PhotoGroupLinkResult {
  const rawId = input.dailyActivityId;
  if (rawId === undefined || rawId === null || String(rawId).trim() === "") {
    return { error: ACTIVITY_REQUIRED_MESSAGE };
  }
  const dailyActivityId = Number(rawId);
  const activity = Number.isInteger(dailyActivityId)
    ? projectActivities.find((a) => a.id === dailyActivityId)
    : undefined;
  if (!activity) return { error: ACTIVITY_NOT_IN_PROJECT_MESSAGE };

  const given = typeof input.location === "string" ? input.location.trim() : "";
  const location = given || (activity.location || "").trim();
  if (!location) return { error: LOCATION_REQUIRED_MESSAGE };

  return { dailyActivityId, location };
}

// The location a group is shown under: its own, else its activity's.
export function effectivePhotoGroupLocation(group: {
  location?: string | null;
  dailyActivity?: { location?: string | null } | null;
}): string | null {
  const own = (group.location || "").trim();
  if (own) return own;
  const fromActivity = (group.dailyActivity?.location || "").trim();
  return fromActivity || null;
}
