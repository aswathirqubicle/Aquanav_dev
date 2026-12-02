import {
  resolvePhotoGroupLink,
  effectivePhotoGroupLocation,
  ACTIVITY_REQUIRED_MESSAGE,
  ACTIVITY_NOT_IN_PROJECT_MESSAGE,
  LOCATION_REQUIRED_MESSAGE,
} from "@shared/photo-group-location";

const activities = [
  { id: 1, location: "Deck" },
  { id: 2, location: "" },
];

describe("resolvePhotoGroupLink", () => {
  it("requires an activity", () => {
    expect(resolvePhotoGroupLink({}, activities)).toEqual({ error: ACTIVITY_REQUIRED_MESSAGE });
    expect(resolvePhotoGroupLink({ dailyActivityId: "" }, activities)).toEqual({ error: ACTIVITY_REQUIRED_MESSAGE });
  });
  it("rejects an activity from another project", () => {
    expect(resolvePhotoGroupLink({ dailyActivityId: "9" }, activities)).toEqual({ error: ACTIVITY_NOT_IN_PROJECT_MESSAGE });
    expect(resolvePhotoGroupLink({ dailyActivityId: "abc" }, activities)).toEqual({ error: ACTIVITY_NOT_IN_PROJECT_MESSAGE });
  });
  it("defaults the location to the activity's", () => {
    expect(resolvePhotoGroupLink({ dailyActivityId: "1" }, activities)).toEqual({ dailyActivityId: 1, location: "Deck" });
  });
  it("keeps a location the uploader picked", () => {
    expect(resolvePhotoGroupLink({ dailyActivityId: 1, location: " WBT 3 " }, activities)).toEqual({ dailyActivityId: 1, location: "WBT 3" });
  });
  it("requires a location when the activity has none", () => {
    expect(resolvePhotoGroupLink({ dailyActivityId: "2" }, activities)).toEqual({ error: LOCATION_REQUIRED_MESSAGE });
  });
});

describe("effectivePhotoGroupLocation", () => {
  it("prefers the group's own location, then the activity's", () => {
    expect(effectivePhotoGroupLocation({ location: "Hull", dailyActivity: { location: "Deck" } })).toBe("Hull");
    expect(effectivePhotoGroupLocation({ location: " ", dailyActivity: { location: "Deck" } })).toBe("Deck");
    expect(effectivePhotoGroupLocation({ location: null, dailyActivity: null })).toBeNull();
  });
});
