/**
 * The one-off script that sends the welcome email, with a new temporary
 * password, to employees who already had a login.
 */
import { describe, it, expect, jest } from "@jest/globals";

// Never a real connection: the run is driven through injected deps below.
jest.mock("./db", () => ({ db: {}, sql: { end: jest.fn() } }));
jest.mock("./lib/email-settings", () => ({ getEmailConfig: jest.fn() }));

import bcrypt from "bcrypt";
import {
  selectRecipients,
  runWelcomeExisting,
  defaultDeps,
  type CandidateRow,
  type WelcomedRow,
  type WelcomeExistingDeps,
} from "./notifications/welcome-existing";

const row = (over: Partial<CandidateRow>): CandidateRow => ({
  userId: 10,
  username: "rahul.menon",
  userEmail: "rahul@example.test",
  role: "employee",
  userActive: true,
  employeeId: 100,
  firstName: "Rahul",
  lastName: "Menon",
  employeeEmail: "rahul@example.test",
  ...over,
});

const ROWS: CandidateRow[] = [
  row({}),
  row({ userId: 1, username: "admin", role: "employee", employeeId: 101, userEmail: "admin@example.test", employeeEmail: "admin@example.test" }),
  row({ userId: 2, username: "fin.user", role: "finance", employeeId: 102, userEmail: "fin@example.test", employeeEmail: "fin@example.test" }),
  row({ userId: 3, username: "pm.user", role: "project_manager", employeeId: 103, userEmail: "pm@example.test", employeeEmail: "pm@example.test" }),
  row({ userId: 4, username: "boss", role: "admin", employeeId: 104, userEmail: "boss@example.test", employeeEmail: "boss@example.test" }),
  row({ userId: 5, username: "gone.user", userActive: false, employeeId: 105, userEmail: "gone@example.test", employeeEmail: "gone@example.test" }),
  row({ userId: 6, username: "no.mail", employeeId: 106, userEmail: " ", employeeEmail: null }),
  row({ userId: 7, username: "done.by.id", employeeId: 107, userEmail: "a@example.test", employeeEmail: "a@example.test" }),
  row({ userId: 8, username: "done.by.mail", employeeId: 108, userEmail: "B@example.test", employeeEmail: "B@Example.test" }),
  row({ userId: 9, username: "anna.k", employeeId: 109, userEmail: "anna.login@example.test", employeeEmail: "" }),
];

const WELCOMED: WelcomedRow[] = [
  { toEmail: "old-address@example.test", relatedType: "employee", relatedId: 107 },
  { toEmail: "b@example.test", relatedType: "employee", relatedId: 999 },
];

describe("selectRecipients", () => {
  it("takes active employee-role logins with an email, minus admin and the already welcomed", () => {
    const { recipients, skipped } = selectRecipients(ROWS, WELCOMED);
    expect(recipients.map((r) => r.userId)).toEqual([9, 10]);
    expect(recipients.find((r) => r.userId === 10)).toMatchObject({
      username: "rahul.menon",
      employeeName: "Rahul Menon",
      email: "rahul@example.test",
      employeeId: 100,
    });
    // Falls back to the login's email when the employee record has none.
    expect(recipients.find((r) => r.userId === 9)!.email).toBe("anna.login@example.test");

    const reasons = Object.fromEntries(skipped.map((s) => [s.userId, s.reason]));
    expect(reasons[1]).toMatch(/never touched/);
    expect(reasons[5]).toMatch(/inactive/);
    expect(reasons[6]).toMatch(/no email/);
    expect(reasons[7]).toMatch(/already sent/);
    expect(reasons[8]).toMatch(/already sent/);
    // Other roles are not recipients and are not listed.
    for (const id of [2, 3, 4]) expect(reasons[id]).toBeUndefined();
  });

  it("never selects the admin username, whatever its role or case", () => {
    const rows = [row({ userId: 1, username: "Admin", role: "employee" })];
    expect(selectRecipients(rows, [], null).recipients).toEqual([]);
    expect(selectRecipients(rows, [], [1]).recipients).toEqual([]);
  });

  it("limits to --only ids and explains the ones it cannot use", () => {
    const { recipients, skipped } = selectRecipients(ROWS, WELCOMED, [10, 2, 7, 404]);
    expect(recipients.map((r) => r.userId)).toEqual([10]);
    const reasons = Object.fromEntries(skipped.map((s) => [s.userId, s.reason]));
    expect(reasons[2]).toMatch(/role is finance/);
    expect(reasons[7]).toMatch(/already sent/);
    expect(reasons[404]).toMatch(/no such user/);
    expect(reasons[9]).toBeUndefined();
  });

  it("sends once per login even if two employee records link to it", () => {
    const rows = [row({ employeeId: 200 }), row({ employeeId: 150 })];
    const { recipients } = selectRecipients(rows, []);
    expect(recipients).toHaveLength(1);
    expect(recipients[0].employeeId).toBe(150);
  });
});

/** In-memory users table and a recording mailer. */
function fakeDeps(over: Partial<WelcomeExistingDeps> = {}) {
  const hashes = new Map<number, string>([
    [9, "OLD-HASH-9"],
    [10, "OLD-HASH-10"],
  ]);
  const passwords: string[] = [];
  let n = 0;
  const deps: WelcomeExistingDeps = {
    loadCandidates: async () => ROWS,
    loadWelcomed: async () => WELCOMED,
    emailConfigured: async () => true,
    getPasswordHash: async (id) => hashes.get(id) ?? null,
    swapPasswordHash: jest.fn(async (id: number, expected: string, next: string) => {
      if (hashes.get(id) !== expected) return false;
      hashes.set(id, next);
      return true;
    }),
    generatePassword: () => {
      const p = `Tmp${++n}-Secret-Pass`;
      passwords.push(p);
      return p;
    },
    hashPassword: async (p) => `HASH(${p})`,
    sendWelcome: jest.fn(async () => ({ sent: true })),
    ...over,
  };
  return { deps, hashes, passwords };
}

describe("runWelcomeExisting", () => {
  it("dry run lists recipients and changes and sends nothing", async () => {
    const { deps, hashes } = fakeDeps({ emailConfigured: jest.fn(async () => false) });
    const lines: string[] = [];
    const result = await runWelcomeExisting({ send: false, log: (l) => lines.push(l) }, deps);

    expect(result.mode).toBe("dry-run");
    expect(result.recipients.map((r) => r.userId)).toEqual([9, 10]);
    expect(result.sent).toEqual([]);
    expect(deps.swapPasswordHash).not.toHaveBeenCalled();
    expect(deps.sendWelcome).not.toHaveBeenCalled();
    expect(hashes.get(10)).toBe("OLD-HASH-10");
    const out = lines.join("\n");
    expect(out).toContain("Recipients (2)");
    expect(out).toContain("user 10  rahul.menon  Rahul Menon  <rahul@example.test>");
    expect(out).toContain("Nothing was changed");
  });

  it("stops before touching any password when email is not configured", async () => {
    const { deps, hashes } = fakeDeps({ emailConfigured: async () => false });
    await expect(runWelcomeExisting({ send: true, log: () => {} }, deps)).rejects.toThrow(
      /not configured.*No passwords were changed/,
    );
    expect(deps.swapPasswordHash).not.toHaveBeenCalled();
    expect(hashes.get(9)).toBe("OLD-HASH-9");
  });

  it("sets the new hash, sends, and never prints the temporary password", async () => {
    const { deps, hashes, passwords } = fakeDeps();
    const lines: string[] = [];
    const result = await runWelcomeExisting(
      { send: true, loginUrl: "https://app.example.test", log: (l) => lines.push(l) },
      deps,
    );

    expect(result.sent.map((s) => s.userId)).toEqual([9, 10]);
    expect(result.failed).toEqual([]);
    expect(hashes.get(10)).toBe(`HASH(${passwords[1]})`);
    expect(deps.sendWelcome).toHaveBeenCalledWith({
      employee: { id: 100, firstName: "Rahul", lastName: "Menon", email: "rahul@example.test" },
      username: "rahul.menon",
      temporaryPassword: passwords[1],
      appOrigin: "https://app.example.test",
    });
    const out = lines.join("\n");
    for (const p of passwords) expect(out).not.toContain(p);
  });

  it("puts the old hash back when the send fails", async () => {
    const { deps, hashes, passwords } = fakeDeps({
      sendWelcome: jest.fn(async (input: any) =>
        input.username === "rahul.menon"
          ? { sent: false, error: "Graph refused the message (403)." }
          : { sent: true },
      ),
    });
    const lines: string[] = [];
    const result = await runWelcomeExisting({ send: true, log: (l) => lines.push(l) }, deps);

    expect(result.sent.map((s) => s.userId)).toEqual([9]);
    expect(result.failed).toEqual([
      expect.objectContaining({ userId: 10, reason: expect.stringMatching(/403.*old password restored/) }),
    ]);
    expect(hashes.get(10)).toBe("OLD-HASH-10");
    expect(hashes.get(9)).toBe(`HASH(${passwords[0]})`);
    for (const p of passwords) expect(lines.join("\n")).not.toContain(p);
  });

  it("restores the old hash when the mailer throws or reports not configured", async () => {
    const { deps, hashes } = fakeDeps({
      sendWelcome: jest.fn(async (input: any) => {
        if (input.username === "rahul.menon") throw new Error("boom");
        return { sent: false, skipped: "not_configured" as const };
      }),
    });
    const result = await runWelcomeExisting({ send: true, log: () => {} }, deps);
    expect(result.failed.map((f) => f.userId)).toEqual([9, 10]);
    expect(hashes.get(9)).toBe("OLD-HASH-9");
    expect(hashes.get(10)).toBe("OLD-HASH-10");
  });

  it("leaves a login alone if its password changed during the run", async () => {
    const { deps, hashes } = fakeDeps({
      getPasswordHash: async () => "STALE",
    });
    const result = await runWelcomeExisting({ send: true, log: () => {} }, deps);
    expect(result.failed.every((f) => /nothing changed/.test(f.reason))).toBe(true);
    expect(deps.sendWelcome).not.toHaveBeenCalled();
    expect(hashes.get(10)).toBe("OLD-HASH-10");
  });
});

describe("defaultDeps.hashPassword", () => {
  it("hashes the way storage.createUser does: bcrypt, cost 10", async () => {
    const hash = await defaultDeps.hashPassword("Xq7m-K29p-Tv4d");
    expect(bcrypt.getRounds(hash)).toBe(10);
    expect(await bcrypt.compare("Xq7m-K29p-Tv4d", hash)).toBe(true);
  });
});
