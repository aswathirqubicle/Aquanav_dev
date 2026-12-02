/**
 * Pure helpers for the VesselFinder account-status call and the usage report.
 *
 * No database or network imports, so these can be unit-tested directly. The
 * network call lives in vessel-finder-credits.ts.
 *
 * The one rule everything here keeps: the API key travels in the query string
 * (`userkey=`), so neither the key nor the request URL may ever appear in an
 * error message, a log line or a response.
 */

export interface VesselFinderCredits {
  /** Credits left on the account. */
  credits: number;
  /** As VesselFinder sends it ("YYYY-MM-DD HH:MM:SS"), or null when absent. */
  expirationDate: string | null;
}

export class VesselFinderStatusError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VesselFinderStatusError";
  }
}

const MAX_MESSAGE_LENGTH = 300;

/**
 * Remove the key, and any `userkey=` value, from text that might be shown or
 * stored. Applied to every message that could have been built from a
 * VesselFinder reply or a fetch error.
 */
export function redactVesselFinderKey(
  text: string,
  apiKey?: string | null,
): string {
  let out = text;
  if (apiKey) out = out.split(apiKey).join("[redacted]");
  out = out.replace(/userkey=[^&\s"']*/gi, "userkey=[redacted]");
  return out.length > MAX_MESSAGE_LENGTH
    ? `${out.slice(0, MAX_MESSAGE_LENGTH)}…`
    : out;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Case-insensitive own-property lookup. */
const pick = (obj: Record<string, unknown>, name: string): unknown => {
  const wanted = name.toLowerCase();
  for (const key of Object.keys(obj)) {
    if (key.toLowerCase() === wanted) return obj[key];
  }
  return undefined;
};

/**
 * The error text VesselFinder put in a JSON reply, if any. Errors have been
 * seen both as `{"error": "..."}` and wrapped one level down.
 */
export function extractVesselFinderError(body: unknown): string | null {
  const candidates: unknown[] = [body];
  if (Array.isArray(body)) candidates.push(body[0]);
  if (isPlainObject(body)) {
    for (const value of Object.values(body)) {
      if (isPlainObject(value)) candidates.push(value);
    }
  }
  for (const candidate of candidates) {
    if (!isPlainObject(candidate)) continue;
    const error = pick(candidate, "error") ?? pick(candidate, "errormessage");
    if (typeof error === "string" && error.trim()) return error.trim();
    if (isPlainObject(error)) {
      const message = pick(error, "message");
      if (typeof message === "string" && message.trim()) return message.trim();
    }
  }
  return null;
}

/** Find the object carrying CREDITS: the body itself, its first element, or one level down. */
const findStatusObject = (body: unknown): Record<string, unknown> | null => {
  const candidates: unknown[] = [body];
  if (Array.isArray(body)) candidates.push(body[0]);
  if (isPlainObject(body)) candidates.push(...Object.values(body));
  for (const candidate of candidates) {
    const obj = Array.isArray(candidate) ? candidate[0] : candidate;
    if (isPlainObject(obj) && pick(obj, "credits") !== undefined) return obj;
  }
  return null;
};

/**
 * Normalise a /status reply into `{ credits, expirationDate }`.
 * Throws VesselFinderStatusError, with the key redacted, when the reply is an
 * error or does not carry a usable credit count.
 */
export function parseVesselFinderStatus(
  body: unknown,
  apiKey?: string | null,
): VesselFinderCredits {
  const status = findStatusObject(body);

  if (!status) {
    const error = extractVesselFinderError(body);
    throw new VesselFinderStatusError(
      error
        ? `VesselFinder reported an error: ${redactVesselFinderKey(error, apiKey)}`
        : "VesselFinder returned an unexpected status response",
    );
  }

  const rawCredits = pick(status, "credits");
  const credits =
    typeof rawCredits === "number"
      ? rawCredits
      : typeof rawCredits === "string" && rawCredits.trim() !== ""
        ? Number(rawCredits.trim())
        : NaN;
  if (!Number.isFinite(credits)) {
    throw new VesselFinderStatusError(
      "VesselFinder returned a status response without a credit count",
    );
  }

  const rawExpiry = pick(status, "expiration_date") ?? pick(status, "expirationdate");
  const expirationDate =
    typeof rawExpiry === "string" && rawExpiry.trim() ? rawExpiry.trim() : null;

  return { credits: Math.trunc(credits), expirationDate };
}

// ---- Usage report filters ----

export interface VesselFinderUsageFilters {
  /** Inclusive start, as a Date at 00:00 local server time. */
  dateFrom: Date | null;
  /** Inclusive end, as a Date at 23:59:59.999 local server time. */
  dateTo: Date | null;
  projectId: number | null;
  userId: number | null;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const parseDay = (value: unknown, endOfDay: boolean): Date | null => {
  if (typeof value !== "string" || !DATE_ONLY.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const parseId = (value: unknown): number | null => {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return id > 0 && Number.isSafeInteger(id) ? id : null;
};

/**
 * Read the report's query string. Anything malformed is ignored rather than
 * rejected, which matches the other report filters (blank means "all").
 */
export function parseVesselFinderUsageFilters(
  query: Record<string, unknown>,
): VesselFinderUsageFilters {
  return {
    dateFrom: parseDay(query.dateFrom, false),
    dateTo: parseDay(query.dateTo, true),
    projectId: parseId(query.projectId),
    userId: parseId(query.userId),
  };
}
