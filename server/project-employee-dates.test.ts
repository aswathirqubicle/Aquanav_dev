/**
 * Date logic of the Project & Employee Dates report
 * (server/lib/project-employee-dates.ts): which period an assignment covers,
 * the overlap filter, and the inclusive day count.
 */
import { describe, it, expect } from "@jest/globals";
import {
  daysOnProject,
  effectivePeriod,
  overlapsRange,
  toDateOnly,
} from "./lib/project-employee-dates";
import {
  describeProjectEmployeeDatesFilters,
  generateProjectEmployeeDatesHTML,
} from "./documents/project-employee-dates-html";

const period = (start: string | null, end: string | null) => ({ start, end });

describe("toDateOnly", () => {
  it("reads a timestamp as its UTC calendar day", () => {
    expect(toDateOnly(new Date("2026-03-10T00:00:00.000Z"))).toBe("2026-03-10");
    expect(toDateOnly("2026-03-10T00:00:00.000Z")).toBe("2026-03-10");
    expect(toDateOnly("2026-03-10")).toBe("2026-03-10");
  });

  it("treats blanks and junk as no date", () => {
    expect(toDateOnly(null)).toBeNull();
    expect(toDateOnly(undefined)).toBeNull();
    expect(toDateOnly("")).toBeNull();
    expect(toDateOnly("not a date")).toBeNull();
  });
});

describe("effectivePeriod", () => {
  it("uses the assignment's own dates when set", () => {
    const p = effectivePeriod({
      assignmentStartDate: "2026-02-01",
      assignmentEndDate: "2026-02-20",
      projectStartDate: "2026-01-01",
      projectActualEndDate: "2026-03-31",
    });
    expect(p).toEqual({
      start: "2026-02-01",
      end: "2026-02-20",
      startFromProject: false,
      endFromProject: false,
      ongoing: false,
    });
  });

  it("falls back to the project's start and actual end when the assignment has none", () => {
    const p = effectivePeriod({
      assignmentStartDate: null,
      assignmentEndDate: null,
      projectStartDate: new Date("2026-01-05T00:00:00.000Z"),
      projectActualEndDate: new Date("2026-01-25T00:00:00.000Z"),
    });
    expect(p).toEqual({
      start: "2026-01-05",
      end: "2026-01-25",
      startFromProject: true,
      endFromProject: true,
      ongoing: false,
    });
  });

  it("is ongoing when neither the assignment nor the project has an end", () => {
    const p = effectivePeriod({
      assignmentStartDate: "2026-02-01",
      assignmentEndDate: null,
      projectStartDate: "2026-01-01",
      projectActualEndDate: null,
    });
    expect(p.end).toBeNull();
    expect(p.ongoing).toBe(true);
    expect(p.endFromProject).toBe(false);
  });
});

describe("overlapsRange", () => {
  const p = period("2026-03-10", "2026-03-20");

  it("keeps a period inside, around or partly in the range", () => {
    expect(overlapsRange(p, "2026-03-01", "2026-03-31")).toBe(true);
    expect(overlapsRange(p, "2026-03-12", "2026-03-15")).toBe(true);
    expect(overlapsRange(p, "2026-03-15", "2026-04-15")).toBe(true);
    expect(overlapsRange(p, "2026-02-15", "2026-03-15")).toBe(true);
  });

  it("is inclusive at both edges", () => {
    expect(overlapsRange(p, "2026-03-20", "2026-03-31")).toBe(true);
    expect(overlapsRange(p, "2026-03-01", "2026-03-10")).toBe(true);
  });

  it("drops a period wholly before or after the range", () => {
    expect(overlapsRange(p, "2026-03-21", "2026-03-31")).toBe(false);
    expect(overlapsRange(p, "2026-03-01", "2026-03-09")).toBe(false);
  });

  it("treats a blank range bound as unlimited", () => {
    expect(overlapsRange(p, null, null)).toBe(true);
    expect(overlapsRange(p, "2026-03-15", null)).toBe(true);
    expect(overlapsRange(p, "2026-03-21", null)).toBe(false);
    expect(overlapsRange(p, null, "2026-03-09")).toBe(false);
  });

  it("keeps an ongoing period that started before the range ends", () => {
    expect(overlapsRange(period("2026-01-01", null), "2026-06-01", "2026-06-30")).toBe(true);
    expect(overlapsRange(period("2026-07-01", null), "2026-06-01", "2026-06-30")).toBe(false);
  });

  it("keeps a period with no start that ends in or after the range", () => {
    expect(overlapsRange(period(null, "2026-06-15"), "2026-06-01", "2026-06-30")).toBe(true);
    expect(overlapsRange(period(null, "2026-05-31"), "2026-06-01", "2026-06-30")).toBe(false);
  });
});

describe("daysOnProject", () => {
  const today = "2026-12-02";

  it("counts calendar days including the first and last day", () => {
    expect(daysOnProject(period("2026-03-10", "2026-03-20"), today)).toBe(11);
    expect(daysOnProject(period("2026-03-10", "2026-03-10"), today)).toBe(1);
  });

  it("counts across a month end and a leap day", () => {
    expect(daysOnProject(period("2028-02-28", "2028-03-01"), today)).toBe(3);
  });

  it("is not cut short by the range for a closed period", () => {
    expect(daysOnProject(period("2026-03-10", "2026-03-20"), today, "2026-03-15")).toBe(11);
  });

  it("counts an ongoing period to today", () => {
    expect(daysOnProject(period("2026-11-23", null), today)).toBe(10);
  });

  it("counts an ongoing period to the range end when that is earlier than today", () => {
    expect(daysOnProject(period("2026-11-01", null), today, "2026-11-10")).toBe(10);
  });

  it("counts an ongoing period to today when the range end is later", () => {
    expect(daysOnProject(period("2026-11-23", null), today, "2027-01-31")).toBe(10);
  });

  it("is zero for a period that has not started by the cut-off", () => {
    expect(daysOnProject(period("2026-12-10", null), today)).toBe(0);
  });

  it("is null with no start date to count from", () => {
    expect(daysOnProject(period(null, "2026-03-20"), today)).toBeNull();
  });
});

describe("printed report", () => {
  it("describes the filters in the subtitle", () => {
    expect(
      describeProjectEmployeeDatesFilters({
        dateFrom: "2026-03-01",
        dateTo: "2026-03-31",
        projectLabel: "#7 Test Project",
        employeeLabel: null,
      }),
    ).toBe("01-Mar-2026 to 31-Mar-2026 | Project: #7 Test Project | Employee: All");
  });

  it("escapes values and marks ongoing and fallback dates", () => {
    const html = generateProjectEmployeeDatesHTML({
      filters: {},
      rows: [
        {
          assignmentId: 1,
          projectId: 7,
          projectTitle: "<script>alert(1)</script>Test Project",
          vesselName: "MV Example",
          projectStartDate: "2026-01-01",
          projectPlannedEndDate: "2026-06-30",
          projectActualEndDate: null,
          employeeId: 3,
          employeeCode: "EMP-T1",
          employeeName: "Test Employee",
          assignmentStartDate: null,
          assignmentEndDate: null,
          effectiveStartDate: "2026-01-01",
          effectiveEndDate: null,
          startFromProject: true,
          endFromProject: false,
          ongoing: true,
          days: 12,
        },
      ],
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("Test Project");
    expect(html).toContain("Ongoing");
    expect(html).toContain("from project");
    expect(html).toContain("A4 landscape");
  });
});
