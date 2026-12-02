import { db } from "../db";
import { vesselFinderUsageLog } from "@shared/schema";
import { getVesselFinderApiKey } from "./vessel-finder-settings";
import {
  VesselFinderCredits,
  VesselFinderStatusError,
  parseVesselFinderStatus,
  redactVesselFinderKey,
} from "./vessel-finder-status";

/**
 * VesselFinder account credits (the free /status call) and the per-call usage
 * log for /vessels.
 *
 * The key goes in the query string, so the request URL is never logged and no
 * error raised here carries it.
 */

const STATUS_URL = "https://api.vesselfinder.com/status";
const STATUS_TIMEOUT_MS = 10_000;
/** Short: the figure should be close to live, this only absorbs repeat clicks. */
const CREDITS_CACHE_MS = 60_000;

export interface VesselFinderCreditsResult extends VesselFinderCredits {
  checkedAt: string;
}

export class VesselFinderNoKeyError extends Error {
  constructor() {
    super("No VesselFinder API key is stored");
    this.name = "VesselFinderNoKeyError";
  }
}

let creditsCache: { value: VesselFinderCreditsResult; at: number } | null = null;

/** Called when the key changes, so the next read is for the new account. */
export function clearVesselFinderCreditsCache(): void {
  creditsCache = null;
}

export async function getVesselFinderCredits(
  options: { force?: boolean } = {},
): Promise<VesselFinderCreditsResult> {
  if (
    !options.force &&
    creditsCache &&
    Date.now() - creditsCache.at < CREDITS_CACHE_MS
  ) {
    return creditsCache.value;
  }

  const apiKey = await getVesselFinderApiKey();
  if (!apiKey) throw new VesselFinderNoKeyError();

  const url = `${STATUS_URL}?userkey=${encodeURIComponent(apiKey)}&format=json`;

  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
  } catch (error: any) {
    // Deliberately not the raw error: some fetch errors quote the URL.
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    throw new VesselFinderStatusError(
      timedOut
        ? "VesselFinder did not respond in time"
        : "Could not reach VesselFinder",
    );
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok && body === null) {
    throw new VesselFinderStatusError(
      `VesselFinder status check failed (HTTP ${response.status})`,
    );
  }

  // Throws with the key redacted when the body is an error or malformed.
  const parsed = parseVesselFinderStatus(body, apiKey);
  const value: VesselFinderCreditsResult = {
    ...parsed,
    checkedAt: new Date().toISOString(),
  };
  creditsCache = { value, at: Date.now() };
  return value;
}

export interface VesselFinderUsageEntry {
  userId: number | null;
  projectId: number | null;
  imo: string;
  source: "terrestrial" | "satellite";
  success: boolean;
  recordsReturned?: number | null;
  errorMessage?: string | null;
  /** Used only to redact the message; never stored. */
  apiKey?: string | null;
}

/**
 * Record one outbound /vessels call. Never throws: a logging failure must not
 * turn a good location response into an error.
 */
export async function recordVesselFinderUsage(
  entry: VesselFinderUsageEntry,
): Promise<void> {
  try {
    await db.insert(vesselFinderUsageLog).values({
      userId: entry.userId,
      projectId: entry.projectId,
      imo: entry.imo,
      source: entry.source,
      success: entry.success,
      recordsReturned: entry.recordsReturned ?? null,
      errorMessage: entry.errorMessage
        ? redactVesselFinderKey(entry.errorMessage, entry.apiKey)
        : null,
    });
  } catch (error: any) {
    console.error(
      "VesselFinder usage log write failed:",
      redactVesselFinderKey(String(error?.message ?? error), entry.apiKey),
    );
  }
}
