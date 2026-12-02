import {
  isTrueFlag,
  parseEmployeeFeedbackBody,
  parseOptionalDate,
  parseProjectFeedbackBody,
} from "./lib/feedback-input";

describe("project feedback body", () => {
  const base = { appraisalType: "interim", feedback: " Good work on deck " };

  it("accepts a minimal body and trims the text", () => {
    expect(parseProjectFeedbackBody(base)).toEqual({
      ok: true,
      value: { appraisalType: "interim", periodFrom: null, periodTo: null, feedback: "Good work on deck" },
    });
  });

  it("treats multipart blanks as no date", () => {
    const r = parseProjectFeedbackBody({ ...base, periodFrom: "", periodTo: "null" });
    expect(r.ok && r.value.periodFrom === null && r.value.periodTo === null).toBe(true);
  });

  it("rejects an unknown appraisal type", () => {
    expect(parseProjectFeedbackBody({ ...base, appraisalType: "final" }).ok).toBe(false);
    expect(parseProjectFeedbackBody({ ...base, appraisalType: "" }).ok).toBe(false);
  });

  it("rejects a period that ends before it starts, allows the same day", () => {
    expect(parseProjectFeedbackBody({ ...base, periodFrom: "2026-11-10", periodTo: "2026-11-01" }).ok).toBe(false);
    expect(parseProjectFeedbackBody({ ...base, periodFrom: "2026-11-10", periodTo: "2026-11-10" }).ok).toBe(true);
  });

  it("rejects impossible dates and blank feedback", () => {
    expect(parseOptionalDate("2026-02-30")).toBeUndefined();
    expect(parseProjectFeedbackBody({ ...base, periodTo: "10/11/2026" }).ok).toBe(false);
    expect(parseProjectFeedbackBody({ ...base, feedback: "   " }).ok).toBe(false);
  });
});

describe("employee feedback body", () => {
  it("coerces the project id from multipart strings", () => {
    expect(parseEmployeeFeedbackBody({ feedback: "ok", projectId: "12" })).toEqual({
      ok: true,
      value: { feedback: "ok", projectId: 12 },
    });
    expect(parseEmployeeFeedbackBody({ feedback: "ok", projectId: "" })).toEqual({
      ok: true,
      value: { feedback: "ok", projectId: null },
    });
    expect(parseEmployeeFeedbackBody({ feedback: "ok", projectId: "abc" }).ok).toBe(false);
  });

  it("reads the remove-attachment flag from JSON or multipart", () => {
    expect(isTrueFlag(true)).toBe(true);
    expect(isTrueFlag("true")).toBe(true);
    expect(isTrueFlag("false")).toBe(false);
    expect(isTrueFlag(undefined)).toBe(false);
  });
});
