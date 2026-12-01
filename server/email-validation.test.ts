/**
 * Email addresses on employees, users, customers and suppliers.
 *
 * Production stored "name @example.com" (a space before the @), and the
 * welcome email to it was refused by Microsoft Graph. The browser's
 * type="email" check had been bypassed and the server checked nothing.
 */
import { describe, it, expect } from "@jest/globals";
import { checkEmailInBody, isValidEmail } from "@shared/email";
import {
  insertCustomerSchema,
  insertEmployeeSchema,
  insertSupplierSchema,
  insertUserSchema,
  updateEmployeeSchema,
} from "@shared/schema";

describe("isValidEmail", () => {
  it.each(["name@example.com", "first.last+tag@sub.example.co.in"])("accepts %s", (e) => {
    expect(isValidEmail(e)).toBe(true);
  });
  it.each([
    "name @example.com",
    "name@exa mple.com",
    "name.example.com",
    "name@example",
    "a@b@c.com",
    "",
  ])("rejects %p", (e) => {
    expect(isValidEmail(e)).toBe(false);
  });
});

describe("checkEmailInBody (update routes)", () => {
  it("rejects an address with a space inside", () => {
    expect(checkEmailInBody({ email: "name @example.com" })).toBe(
      "Enter a valid email address",
    );
  });
  it("trims surrounding spaces in place", () => {
    const body: Record<string, unknown> = { email: "  name@example.com " };
    expect(checkEmailInBody(body)).toBeNull();
    expect(body.email).toBe("name@example.com");
  });
  it("treats an empty optional address as no address", () => {
    const body: Record<string, unknown> = { email: "  " };
    expect(checkEmailInBody(body)).toBeNull();
    expect(body.email).toBeNull();
  });
  it("refuses to blank a required address", () => {
    expect(checkEmailInBody({ email: "" }, { required: true })).toBe("Email is required");
  });
  it("leaves a body without an email alone", () => {
    const body: Record<string, unknown> = { name: "x" };
    expect(checkEmailInBody(body, { required: true })).toBeNull();
    expect("email" in body).toBe(false);
  });
});

describe("create schemas", () => {
  const employee = { employeeCode: "E1", firstName: "A", lastName: "B" };

  it("employee: rejects a bad address, trims a good one, empty means none", () => {
    expect(() => insertEmployeeSchema.parse({ ...employee, email: "x @y.com" })).toThrow();
    expect(insertEmployeeSchema.parse({ ...employee, email: " a@b.com " }).email).toBe("a@b.com");
    expect(insertEmployeeSchema.parse({ ...employee, email: "" }).email).toBeNull();
    expect(updateEmployeeSchema.parse({}).email).toBeUndefined();
  });

  it("user: requires a valid address", () => {
    const user = { username: "u", password: "p", role: "employee" };
    expect(() => insertUserSchema.parse({ ...user, email: "u @x.com" })).toThrow();
    expect(() => insertUserSchema.parse({ ...user, email: "" })).toThrow();
    expect(insertUserSchema.parse({ ...user, email: " u@x.com" }).email).toBe("u@x.com");
  });

  // Customers and suppliers have other required fields; look only at whether
  // the email itself is reported.
  const emailIssue = (schema: { safeParse: (v: unknown) => any }, email: unknown) => {
    const result = schema.safeParse({ name: "X", email });
    return !result.success && result.error.issues.some((i: any) => i.path[0] === "email");
  };

  it("customer and supplier: reject a bad address, allow none", () => {
    expect(emailIssue(insertCustomerSchema, "c@x")).toBe(true);
    expect(emailIssue(insertCustomerSchema, "")).toBe(false);
    expect(emailIssue(insertCustomerSchema, "c@x.com")).toBe(false);
    expect(emailIssue(insertSupplierSchema, "s @x.com")).toBe(true);
    expect(emailIssue(insertSupplierSchema, undefined)).toBe(false);
  });
});
