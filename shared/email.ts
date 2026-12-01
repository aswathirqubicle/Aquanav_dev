import { z } from "zod";

/**
 * One rule for every stored email address (employees, users, customers,
 * suppliers). The browser's type="email" check is not enough: requests that
 * skip the form, or edits that bypass it, saved addresses such as
 * "name @gmail.com", which Microsoft Graph then refused to deliver to.
 *
 * Surrounding spaces are trimmed; anything with a space inside, no "@", or no
 * dot in the domain is rejected.
 */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const INVALID_EMAIL_MESSAGE = "Enter a valid email address";

/** Trim; an empty string means no address. Other types pass through. */
export function normaliseEmail(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value);
}

/** For columns where the address is optional. */
export const optionalEmailSchema = z.preprocess(
  normaliseEmail,
  z.string().regex(EMAIL_PATTERN, INVALID_EMAIL_MESSAGE).nullable().optional(),
);

/** For columns where the address is required (a user's login email). */
export const requiredEmailSchema = z.preprocess(
  (value) => (typeof value === "string" ? value.trim() : value),
  z.string().regex(EMAIL_PATTERN, INVALID_EMAIL_MESSAGE),
);

/**
 * For update routes that save the request body without a schema. Normalises
 * `body.email` in place when present and returns an error message when it is
 * not a valid address, or null when it is fine (or absent).
 */
export function checkEmailInBody(
  body: Record<string, unknown>,
  { required = false }: { required?: boolean } = {},
): string | null {
  if (!("email" in body) || body.email === undefined) return null;
  const email = normaliseEmail(body.email);
  if (email === null) {
    if (required) return "Email is required";
    body.email = null;
    return null;
  }
  if (typeof email !== "string" || !isValidEmail(email)) return INVALID_EMAIL_MESSAGE;
  body.email = email;
  return null;
}
