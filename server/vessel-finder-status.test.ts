/**
 * VesselFinder /status parsing and usage-report filters. Pure functions; no
 * database or network.
 */
import { describe, it, expect } from "@jest/globals";
import {
  VesselFinderStatusError,
  extractVesselFinderError,
  parseVesselFinderStatus,
  parseVesselFinderUsageFilters,
  redactVesselFinderKey,
} from "./lib/vessel-finder-status";

const FAKE_KEY = "FAKE-KEY-123abc";

const thrownMessage = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(VesselFinderStatusError);
    return (error as Error).message;
  }
  throw new Error("expected a throw");
};

describe("parseVesselFinderStatus", () => {
  it("reads the documented shape", () => {
    expect(
      parseVesselFinderStatus({ CREDITS: 1234, EXPIRATION_DATE: "2027-03-31 23:59:59" }),
    ).toEqual({ credits: 1234, expirationDate: "2027-03-31 23:59:59" });
  });

  it("accepts numeric strings, any key case, and a wrapped or array reply", () => {
    expect(parseVesselFinderStatus({ credits: " 42 " })).toEqual({
      credits: 42,
      expirationDate: null,
    });
    expect(
      parseVesselFinderStatus({ STATUS: { CREDITS: "7", EXPIRATION_DATE: "2027-01-01 00:00:00" } }),
    ).toEqual({ credits: 7, expirationDate: "2027-01-01 00:00:00" });
    expect(parseVesselFinderStatus([{ CREDITS: 0 }])).toEqual({
      credits: 0,
      expirationDate: null,
    });
  });

  it("rejects a missing or non-numeric credit count", () => {
    expect(thrownMessage(() => parseVesselFinderStatus({ CREDITS: "lots" }))).toMatch(
      /without a credit count/,
    );
    expect(thrownMessage(() => parseVesselFinderStatus(null))).toMatch(/unexpected/);
    expect(thrownMessage(() => parseVesselFinderStatus("<html>"))).toMatch(/unexpected/);
  });

  it("surfaces VesselFinder's error text with the key redacted", () => {
    const message = thrownMessage(() =>
      parseVesselFinderStatus(
        { error: `Invalid userkey ${FAKE_KEY} (userkey=${FAKE_KEY})` },
        FAKE_KEY,
      ),
    );
    expect(message).toMatch(/VesselFinder reported an error: Invalid userkey/);
    expect(message).not.toContain(FAKE_KEY);
  });

  it("never puts the key in a thrown message, even without being told it", () => {
    const message = thrownMessage(() =>
      parseVesselFinderStatus({ ERROR: `bad request https://x/status?userkey=${FAKE_KEY}&format=json` }),
    );
    expect(message).not.toContain(FAKE_KEY);
    expect(message).toContain("userkey=[redacted]");
  });
});

describe("extractVesselFinderError / redactVesselFinderKey", () => {
  it("finds errors at the top level or one level down", () => {
    expect(extractVesselFinderError({ error: "Expired" })).toBe("Expired");
    expect(extractVesselFinderError({ result: { Error: "No credits" } })).toBe("No credits");
    expect(extractVesselFinderError([{ AIS: {} }])).toBeNull();
  });

  it("redacts the key and truncates long text", () => {
    expect(redactVesselFinderKey(`a ${FAKE_KEY} b`, FAKE_KEY)).toBe("a [redacted] b");
    expect(redactVesselFinderKey("x".repeat(1000)).length).toBeLessThan(400);
  });
});

describe("parseVesselFinderUsageFilters", () => {
  it("makes both dates inclusive whole days", () => {
    const f = parseVesselFinderUsageFilters({ dateFrom: "2026-11-01", dateTo: "2026-11-30" });
    expect(f.dateFrom).toEqual(new Date("2026-11-01T00:00:00"));
    expect(f.dateTo).toEqual(new Date("2026-11-30T23:59:59.999"));
  });

  it("parses ids and ignores anything malformed", () => {
    expect(parseVesselFinderUsageFilters({ projectId: "12", userId: "3" })).toEqual({
      dateFrom: null,
      dateTo: null,
      projectId: 12,
      userId: 3,
    });
    expect(
      parseVesselFinderUsageFilters({
        dateFrom: "yesterday",
        dateTo: ["2026-01-01"],
        projectId: "all",
        userId: "-1",
      }),
    ).toEqual({ dateFrom: null, dateTo: null, projectId: null, userId: null });
  });
});
