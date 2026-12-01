import bcrypt from "bcrypt";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { emailSendLog, employees, users } from "@shared/schema";
import { getEmailConfig } from "../lib/email-settings";
import { generateTemporaryPassword } from "../lib/temp-password";
import type { SendMailResult } from "../lib/graph-mail";
import { sendWelcomeEmailWithResult, type WelcomeEmailInput } from "./welcome";

/**
 * One-off: send the welcome email to employees who already had a login before
 * the welcome email existed (PR #87). Their passwords are hashed, so each one
 * gets a new temporary password, set just before the email goes out and put
 * back if the email does not.
 *
 * Run from the command line via scripts/welcome-existing-employees.ts.
 */

/** The account this script must never touch, whatever its role. */
export const PROTECTED_USERNAME = "admin";

/** A users row joined to the employee record linked to it. */
export interface CandidateRow {
  userId: number;
  username: string;
  userEmail: string | null;
  role: string;
  userActive: boolean;
  employeeId: number;
  firstName: string;
  lastName: string;
  employeeEmail: string | null;
}

/** An email_send_log row with template 'welcome' and status 'sent'. */
export interface WelcomedRow {
  toEmail: string;
  relatedType: string | null;
  relatedId: number | null;
}

export interface Recipient {
  userId: number;
  username: string;
  employeeId: number;
  employeeName: string;
  email: string;
  firstName: string;
  lastName: string;
}

export interface Outcome {
  userId: number;
  username: string;
  reason: string;
}

export interface Selection {
  recipients: Recipient[];
  skipped: Outcome[];
}

/**
 * Who gets the email: active users with role employee, an email address and a
 * linked employee record, except the admin username and anyone already sent a
 * welcome email. With `only`, just those user ids.
 *
 * The address is the employee record's email, as on the create-employee path,
 * falling back to the login's email when the employee record has none.
 *
 * Users with another role are left out silently; employee-role users who are
 * left out are reported as skipped with the reason.
 */
export function selectRecipients(
  rows: CandidateRow[],
  welcomed: WelcomedRow[],
  only?: number[] | null,
): Selection {
  const welcomedEmployeeIds = new Set(
    welcomed
      .filter((w) => w.relatedType === "employee" && w.relatedId != null)
      .map((w) => w.relatedId as number),
  );
  const welcomedEmails = new Set(
    welcomed.map((w) => w.toEmail.trim().toLowerCase()).filter(Boolean),
  );
  const onlySet = only && only.length ? new Set(only) : null;

  // One recipient per login, even if two employee records point at it.
  const byUser = new Map<number, CandidateRow>();
  for (const row of [...rows].sort((a, b) => a.employeeId - b.employeeId)) {
    if (!byUser.has(row.userId)) byUser.set(row.userId, row);
  }

  const recipients: Recipient[] = [];
  const skipped: Outcome[] = [];
  const skip = (row: CandidateRow, reason: string) =>
    skipped.push({ userId: row.userId, username: row.username, reason });

  for (const row of Array.from(byUser.values())) {
    if (onlySet && !onlySet.has(row.userId)) continue;

    if (row.username.trim().toLowerCase() === PROTECTED_USERNAME) {
      skip(row, `the "${PROTECTED_USERNAME}" account is never touched`);
      continue;
    }
    if (row.role !== "employee") {
      if (onlySet) skip(row, `role is ${row.role}, not employee`);
      continue;
    }
    if (!row.userActive) {
      skip(row, "login is inactive");
      continue;
    }
    const email = row.employeeEmail?.trim() || row.userEmail?.trim() || "";
    if (!email) {
      skip(row, "no email address");
      continue;
    }
    if (
      welcomedEmployeeIds.has(row.employeeId) ||
      welcomedEmails.has(email.toLowerCase())
    ) {
      skip(row, "already sent a welcome email");
      continue;
    }

    recipients.push({
      userId: row.userId,
      username: row.username,
      employeeId: row.employeeId,
      employeeName: `${row.firstName} ${row.lastName}`.trim(),
      email,
      firstName: row.firstName,
      lastName: row.lastName,
    });
  }

  if (onlySet) {
    const seen = new Set(byUser.keys());
    for (const id of Array.from(onlySet)) {
      if (!seen.has(id)) {
        skipped.push({
          userId: id,
          username: "?",
          reason: "no such user, or no employee record linked to it",
        });
      }
    }
  }

  recipients.sort((a, b) => a.userId - b.userId);
  skipped.sort((a, b) => a.userId - b.userId);
  return { recipients, skipped };
}

export interface WelcomeExistingDeps {
  loadCandidates(): Promise<CandidateRow[]>;
  loadWelcomed(): Promise<WelcomedRow[]>;
  /** Throws or returns false when email_settings has no usable configuration. */
  emailConfigured(): Promise<boolean>;
  getPasswordHash(userId: number): Promise<string | null>;
  /**
   * Compare-and-set: change the hash only if it is still `expected`, and never
   * on the protected username. True when a row changed.
   */
  swapPasswordHash(userId: number, expected: string, next: string): Promise<boolean>;
  generatePassword(): string;
  hashPassword(password: string): Promise<string>;
  sendWelcome(input: WelcomeEmailInput): Promise<SendMailResult>;
}

export const defaultDeps: WelcomeExistingDeps = {
  async loadCandidates() {
    return db
      .select({
        userId: users.id,
        username: users.username,
        userEmail: users.email,
        role: users.role,
        userActive: users.isActive,
        employeeId: employees.id,
        firstName: employees.firstName,
        lastName: employees.lastName,
        employeeEmail: employees.email,
      })
      .from(users)
      .innerJoin(employees, eq(employees.userId, users.id));
  },
  async loadWelcomed() {
    return db
      .select({
        toEmail: emailSendLog.toEmail,
        relatedType: emailSendLog.relatedType,
        relatedId: emailSendLog.relatedId,
      })
      .from(emailSendLog)
      .where(and(eq(emailSendLog.template, "welcome"), eq(emailSendLog.status, "sent")));
  },
  async emailConfigured() {
    return (await getEmailConfig()) !== null;
  },
  async getPasswordHash(userId) {
    const [row] = await db
      .select({ password: users.password, username: users.username })
      .from(users)
      .where(eq(users.id, userId));
    if (!row || row.username.trim().toLowerCase() === PROTECTED_USERNAME) return null;
    return row.password;
  },
  async swapPasswordHash(userId, expected, next) {
    const rows = await db
      .update(users)
      .set({ password: next })
      .where(
        and(
          eq(users.id, userId),
          eq(users.password, expected),
          // Belt and braces: selection already leaves this account out.
          sql`lower(trim(${users.username})) <> ${PROTECTED_USERNAME}`,
        ),
      )
      .returning({ id: users.id });
    return rows.length > 0;
  },
  generatePassword: generateTemporaryPassword,
  // The same scheme as storage.createUser and changePassword: bcrypt, cost 10.
  hashPassword: (password) => bcrypt.hash(password, 10),
  sendWelcome: sendWelcomeEmailWithResult,
};

export interface RunOptions {
  send: boolean;
  only?: number[] | null;
  loginUrl?: string | null;
  log?: (line: string) => void;
}

export interface RunResult {
  mode: "dry-run" | "send";
  recipients: Recipient[];
  sent: Outcome[];
  skipped: Outcome[];
  failed: Outcome[];
}

/**
 * Dry run unless `send`. Prints nothing secret: the temporary password exists
 * only in this function's locals and the email itself.
 */
export async function runWelcomeExisting(
  options: RunOptions,
  deps: WelcomeExistingDeps = defaultDeps,
): Promise<RunResult> {
  const log = options.log ?? ((line: string) => console.log(line));
  const mode = options.send ? "send" : "dry-run";

  const [rows, welcomed] = await Promise.all([deps.loadCandidates(), deps.loadWelcomed()]);
  const { recipients, skipped } = selectRecipients(rows, welcomed, options.only);
  const sent: Outcome[] = [];
  const failed: Outcome[] = [];

  log(`Mode: ${mode === "send" ? "SEND (passwords will be reset)" : "dry run (nothing changes)"}`);
  log(`Login link in the email: ${options.loginUrl ?? "(none: the email asks them to get the address from HR)"}`);
  log("");
  log(`Recipients (${recipients.length}):`);
  for (const r of recipients) {
    log(`  user ${r.userId}  ${r.username}  ${r.employeeName}  <${r.email}>`);
  }

  if (mode === "dry-run") {
    log("");
    printSkipped(log, skipped);
    log("");
    log(`Dry run: ${recipients.length} would be sent. Nothing was changed. Add --send to send.`);
    return { mode, recipients, sent, skipped, failed };
  }

  // Before any password changes: an unconfigured mailer would fail every send.
  let configured = false;
  let configError = "";
  try {
    configured = await deps.emailConfigured();
  } catch (error: any) {
    configError = `: ${error?.message || error}`;
  }
  if (!configured) {
    throw new Error(
      `Email is not configured (no enabled email_settings row, or the secret cannot be decrypted${configError}). No passwords were changed.`,
    );
  }

  log("");
  for (const r of recipients) {
    const outcome = await welcomeOne(r, options.loginUrl ?? null, deps);
    if (outcome.ok) {
      sent.push({ userId: r.userId, username: r.username, reason: `sent to ${r.email}` });
      log(`  sent    user ${r.userId}  ${r.username}`);
    } else {
      failed.push({ userId: r.userId, username: r.username, reason: outcome.reason });
      log(`  FAILED  user ${r.userId}  ${r.username}: ${outcome.reason}`);
    }
  }

  log("");
  log(`Sent (${sent.length}):`);
  for (const s of sent) log(`  user ${s.userId}  ${s.username}  ${s.reason}`);
  printSkipped(log, skipped);
  log(`Failed (${failed.length}):`);
  for (const f of failed) log(`  user ${f.userId}  ${f.username}  ${f.reason}`);
  return { mode, recipients, sent, skipped, failed };
}

function printSkipped(log: (line: string) => void, skipped: Outcome[]) {
  log(`Skipped (${skipped.length}):`);
  for (const s of skipped) log(`  user ${s.userId}  ${s.username}  ${s.reason}`);
}

async function welcomeOne(
  r: Recipient,
  loginUrl: string | null,
  deps: WelcomeExistingDeps,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const oldHash = await deps.getPasswordHash(r.userId);
  if (!oldHash) return { ok: false, reason: "user not found or protected; nothing changed" };

  const temporaryPassword = deps.generatePassword();
  const newHash = await deps.hashPassword(temporaryPassword);

  if (!(await deps.swapPasswordHash(r.userId, oldHash, newHash))) {
    return { ok: false, reason: "password changed while the script ran; nothing changed" };
  }

  let result: SendMailResult;
  try {
    result = await deps.sendWelcome({
      employee: { id: r.employeeId, firstName: r.firstName, lastName: r.lastName, email: r.email },
      username: r.username,
      temporaryPassword,
      appOrigin: loginUrl,
    });
  } catch (error: any) {
    result = { sent: false, error: error?.message || "Unknown error" };
  }
  if (result.sent) return { ok: true };

  const why = result.error ?? (result.skipped === "not_configured" ? "email not configured" : "not sent");
  let restored = false;
  try {
    restored = await deps.swapPasswordHash(r.userId, newHash, oldHash);
  } catch {
    restored = false;
  }
  return {
    ok: false,
    reason: restored
      ? `email not sent (${why}); old password restored`
      : `email not sent (${why}); OLD PASSWORD COULD NOT BE RESTORED, reset this login by hand`,
  };
}
