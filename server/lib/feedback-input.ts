// Parsing for the employee and project feedback forms.
//
// Both routes accept either JSON or multipart (when a signed form is
// attached). Multipart values always arrive as strings, so "", "null" and
// "undefined" have to mean "nothing" and "12" has to become 12. Kept free of
// DB and filesystem imports so it can be unit tested on its own.

import { PROJECT_APPRAISAL_TYPES, type ProjectAppraisalType } from "@shared/schema";

export type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

/** null for undefined, null, "", whitespace, "null" and "undefined"; else the trimmed string. */
export function blankToNull(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (text === "" || text === "null" || text === "undefined") return null;
  return text;
}

/** A positive integer id, or null when blank. NaN when present but not an id. */
export function parseOptionalId(value: unknown): number | null {
  const text = blankToNull(value);
  if (text === null) return null;
  return /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : NaN;
}

/** true for true, "true", "1" and "on". */
export function isTrueFlag(value: unknown): boolean {
  if (value === true) return true;
  const text = blankToNull(value);
  return text !== null && ["true", "1", "on"].includes(text.toLowerCase());
}

/** A YYYY-MM-DD string that names a real calendar day, or null when blank. undefined when invalid. */
export function parseOptionalDate(value: unknown): string | null | undefined {
  const text = blankToNull(value);
  if (text === null) return null;
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return undefined;
  }
  return text;
}

function parseFeedbackText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function parseEmployeeFeedbackBody(
  body: any,
): ParseResult<{ feedback: string; projectId: number | null }> {
  const feedback = parseFeedbackText(body?.feedback);
  if (!feedback) return { ok: false, message: "Feedback text is required" };
  const projectId = parseOptionalId(body?.projectId);
  if (Number.isNaN(projectId)) return { ok: false, message: "Invalid project" };
  return { ok: true, value: { feedback, projectId } };
}

export function isAppraisalType(value: unknown): value is ProjectAppraisalType {
  return (PROJECT_APPRAISAL_TYPES as readonly string[]).includes(value as string);
}

export function parseProjectFeedbackBody(body: any): ParseResult<{
  appraisalType: ProjectAppraisalType;
  periodFrom: string | null;
  periodTo: string | null;
  feedback: string;
}> {
  const appraisalType = blankToNull(body?.appraisalType);
  if (!isAppraisalType(appraisalType)) {
    return { ok: false, message: "Appraisal type must be interim or completion" };
  }
  const periodFrom = parseOptionalDate(body?.periodFrom);
  if (periodFrom === undefined) return { ok: false, message: "Invalid period from date" };
  const periodTo = parseOptionalDate(body?.periodTo);
  if (periodTo === undefined) return { ok: false, message: "Invalid period to date" };
  // ISO dates compare correctly as strings.
  if (periodFrom && periodTo && periodFrom > periodTo) {
    return { ok: false, message: "Period from must be on or before period to" };
  }
  const feedback = parseFeedbackText(body?.feedback);
  if (!feedback) return { ok: false, message: "Feedback text is required" };
  return { ok: true, value: { appraisalType, periodFrom, periodTo, feedback } };
}
