/**
 * Date of birth on the employee create/update schemas.
 *
 * `employees.date_of_birth` is a DATE column, which the database driver only
 * accepts as "YYYY-MM-DD" text. A JS Date passed through to the insert fails
 * with "Received an instance of Date", which is what broke Add Employee on
 * production when a date of birth was filled in. Whatever form the date
 * arrives in, the schemas must hand storage a plain date string.
 */
import { describe, it, expect } from "@jest/globals";
import { insertEmployeeSchema, updateEmployeeSchema } from "@shared/schema";

const base = {
  employeeCode: "EMP-T1",
  firstName: "Test",
  lastName: "Employee",
};

describe("employee date of birth", () => {
  it("turns the ISO timestamp the Add Employee form sends into a plain date", () => {
    const parsed = insertEmployeeSchema.parse({
      ...base,
      dateOfBirth: "1990-05-12T00:00:00.000Z",
    });
    expect(parsed.dateOfBirth).toBe("1990-05-12");
  });

  it("keeps a plain YYYY-MM-DD date as it is", () => {
    const parsed = insertEmployeeSchema.parse({ ...base, dateOfBirth: "1990-05-12" });
    expect(parsed.dateOfBirth).toBe("1990-05-12");
  });

  it("turns a Date object (the PUT route builds one) into a plain date", () => {
    const parsed = insertEmployeeSchema.parse({
      ...base,
      dateOfBirth: new Date("1990-05-12"),
    });
    expect(parsed.dateOfBirth).toBe("1990-05-12");
  });

  it("does not shift the day for a timestamp with a timezone offset", () => {
    const parsed = insertEmployeeSchema.parse({
      ...base,
      dateOfBirth: "1990-05-12T00:00:00+04:00",
    });
    expect(parsed.dateOfBirth).toBe("1990-05-12");
  });

  it("treats an empty or missing date of birth as no date", () => {
    expect(insertEmployeeSchema.parse({ ...base, dateOfBirth: null }).dateOfBirth).toBeNull();
    expect(insertEmployeeSchema.parse({ ...base, dateOfBirth: "" }).dateOfBirth).toBeNull();
    expect(insertEmployeeSchema.parse({ ...base }).dateOfBirth).toBeUndefined();
  });

  it("rejects text that is not a date", () => {
    expect(() =>
      insertEmployeeSchema.parse({ ...base, dateOfBirth: "not a date" }),
    ).toThrow();
  });

  it("applies the same rules on update", () => {
    expect(
      updateEmployeeSchema.parse({ dateOfBirth: "1985-11-30T00:00:00.000Z" }).dateOfBirth,
    ).toBe("1985-11-30");
    expect(updateEmployeeSchema.parse({}).dateOfBirth).toBeUndefined();
  });

  it("still gives the hire date (a timestamp column) as a Date", () => {
    const parsed = insertEmployeeSchema.parse({ ...base, hireDate: "2026-07-25" });
    expect(parsed.hireDate).toBeInstanceOf(Date);
  });
});
