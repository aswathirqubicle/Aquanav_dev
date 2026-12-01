/**
 * One-off: send the welcome email, with a new temporary password, to
 * employees who already had a login before the welcome email existed.
 *
 * Built to dist/scripts/welcome-existing-employees.js by `npm run build`, so it
 * runs on the server with plain node. Reads DATABASE_URL and
 * EMAIL_ENCRYPTION_KEY from the environment, as the server does:
 *
 *   cd /srv/aquanav/uae && set -a && . ./.env && set +a && \
 *     node dist/scripts/welcome-existing-employees.js --login-url https://<app host>
 *
 * Dry run by default: lists recipients and changes nothing. Add --send to reset
 * each recipient's password and send the email; a failed send puts the old
 * password back. Anyone already sent a welcome email is skipped, so a rerun is
 * safe. --only 12,15 limits the run to those user ids.
 */
import { runWelcomeExisting } from "../server/notifications/welcome-existing";
import { sql } from "../server/db";

const USAGE = `Usage: node dist/scripts/welcome-existing-employees.js [--send] [--only <userId,...>] [--login-url <https://host>]

  (no flags)     dry run: list who would get the email; change nothing
  --send         reset each recipient's password and send the welcome email
  --only 12,15   only these user ids
  --login-url    the address of the app, shown as the login link in the email`;

function parseArgs(argv: string[]) {
  let send = false;
  let only: number[] | null = null;
  let loginUrl: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const [flag, inline] = arg.includes("=") ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg, undefined];
    const value = () => {
      const v = inline ?? argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${flag} needs a value`);
      return v;
    };

    if (flag === "--send") send = true;
    else if (flag === "--only") {
      only = value()
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => {
          const n = Number(s);
          if (!Number.isInteger(n) || n <= 0) throw new Error(`--only: "${s}" is not a user id`);
          return n;
        });
      if (only.length === 0) throw new Error("--only needs at least one user id");
    } else if (flag === "--login-url") {
      const url = new URL(value());
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("--login-url must be an http(s) address");
      }
      loginUrl = url.origin;
    } else if (flag === "--help" || flag === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else throw new Error(`Unknown option ${arg}`);
  }
  return { send, only, loginUrl };
}

async function main() {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error: any) {
    console.error(error.message);
    console.error(USAGE);
    process.exit(2);
  }
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Load the office's .env first.");
    process.exit(2);
  }

  let exitCode = 0;
  try {
    const result = await runWelcomeExisting(args);
    if (result.failed.length > 0) exitCode = 1;
  } catch (error: any) {
    console.error(error?.message || error);
    exitCode = 1;
  } finally {
    await sql.end({ timeout: 5 });
  }
  process.exit(exitCode);
}

void main();
