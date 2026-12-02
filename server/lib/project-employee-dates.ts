/**
 * Date logic for the Project & Employee Dates report: which period an
 * assignment covers, whether it falls in the chosen range, and how many days
 * the employee spent on the project.
 *
 * Pure, so it is unit-tested without a database (project-employee-dates.test.ts).
 * All dates are handled as plain "YYYY-MM-DD" strings, which compare and sort
 * correctly as text.
 */

export type DateInput = Date | string | null | undefined;

/**
 * A timestamp column as a plain date. drizzle reads a timestamp-without-zone
 * column as UTC, so the UTC calendar day is the day that was stored.
 */
export function toDateOnly(value: DateInput): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export interface AssignmentDateSource {
  assignmentStartDate: DateInput;
  assignmentEndDate: DateInput;
  projectStartDate: DateInput;
  projectActualEndDate: DateInput;
}

export interface EffectivePeriod {
  start: string | null;
  end: string | null;
  /** True when the start came from the project because the assignment has none. */
  startFromProject: boolean;
  /** True when the end came from the project because the assignment has none. */
  endFromProject: boolean;
  /** No end date on the assignment or the project: still running. */
  ongoing: boolean;
}

/**
 * The period an assignment covers. The assignment's own dates win; when one is
 * blank the project's date stands in. For the end that is the project's actual
 * end only: a planned end is a forecast, and treating it as the end would show
 * people on an overrunning project as finished.
 */
export function effectivePeriod(row: AssignmentDateSource): EffectivePeriod {
  const ownStart = toDateOnly(row.assignmentStartDate);
  const ownEnd = toDateOnly(row.assignmentEndDate);
  const projectStart = toDateOnly(row.projectStartDate);
  const projectEnd = toDateOnly(row.projectActualEndDate);

  const start = ownStart ?? projectStart;
  const end = ownEnd ?? projectEnd;
  return {
    start,
    end,
    startFromProject: !ownStart && !!projectStart,
    endFromProject: !ownEnd && !!projectEnd,
    ongoing: end === null,
  };
}

/**
 * Whether a period overlaps the range [from, to]. Either bound of the range may
 * be blank (no limit on that side). A blank period start is treated as
 * "since always" and a blank end as ongoing. Both ends are inclusive, so an
 * assignment ending on the range's first day is kept.
 */
export function overlapsRange(
  period: { start: string | null; end: string | null },
  from: string | null | undefined,
  to: string | null | undefined,
): boolean {
  if (from && period.end && period.end < from) return false;
  if (to && period.start && period.start > to) return false;
  return true;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

/**
 * Calendar days on the project, counting both the first and the last day.
 * An ongoing period is counted to today or to the range's end, whichever is
 * earlier. Null when there is no start date to count from; zero when the
 * period has not started yet by that cut-off.
 */
export function daysOnProject(
  period: { start: string | null; end: string | null },
  today: string,
  rangeTo?: string | null,
): number | null {
  if (!period.start) return null;
  let end = period.end;
  if (!end) {
    end = rangeTo && rangeTo < today ? rangeTo : today;
  }
  const days = dayNumber(end) - dayNumber(period.start) + 1;
  return days > 0 ? days : 0;
}
