import {
  generateCommonFooter,
  generateCommonHeader,
  getCommonStyles,
} from "../document-utils";
import { sanitizeHtml } from "./sanitize";
import type { ProjectEmployeeDatesRow } from "../storage/types";

/**
 * Printable Project & Employee Dates report: the Aquanav header and footer
 * around a landscape table, one row per employee assignment. Served as HTML
 * and printed (or saved as PDF) by the browser, like the other printed
 * documents — see client/src/lib/print-utils.ts.
 */

export interface ProjectEmployeeDatesPrintInput {
  rows: ProjectEmployeeDatesRow[];
  company?: any;
  filters: {
    dateFrom?: string | null;
    dateTo?: string | null;
    projectLabel?: string | null;
    employeeLabel?: string | null;
  };
  /** When the report was produced; defaults to now. */
  generatedAt?: Date;
}

/** Plain text, HTML-escaped, with any markup stripped. */
const text = (value: unknown): string => {
  if (value === null || value === undefined || value === "null") return "";
  return sanitizeHtml(String(value), { allowedTags: [], allowedAttributes: {} });
};

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** "2026-08-04" -> "04-Aug-2026", matching formatDisplayDate in the client. */
const formatDate = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  const month = MONTHS[parseInt(m, 10) - 1];
  if (!y || !month || !d) return text(iso);
  return `${d}-${month}-${y}`;
};

const formatDateTime = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}-${MONTHS[date.getMonth()]}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export function describeProjectEmployeeDatesFilters(
  filters: ProjectEmployeeDatesPrintInput["filters"],
): string {
  const parts: string[] = [];
  if (filters.dateFrom && filters.dateTo) {
    parts.push(`${formatDate(filters.dateFrom)} to ${formatDate(filters.dateTo)}`);
  } else if (filters.dateFrom) {
    parts.push(`From ${formatDate(filters.dateFrom)}`);
  } else if (filters.dateTo) {
    parts.push(`Up to ${formatDate(filters.dateTo)}`);
  } else {
    parts.push("All dates");
  }
  parts.push(`Project: ${filters.projectLabel || "All"}`);
  parts.push(`Employee: ${filters.employeeLabel || "All"}`);
  return parts.join(" | ");
}

/** A date cell, noting when it was taken from the project. */
const dateCell = (iso: string | null, fromProject: boolean): string => {
  if (!iso) return "—";
  return fromProject
    ? `${formatDate(iso)}<div class="note">from project</div>`
    : formatDate(iso);
};

export function generateProjectEmployeeDatesHTML(
  input: ProjectEmployeeDatesPrintInput,
): string {
  const { rows, company } = input;
  const generatedAt = input.generatedAt ?? new Date();
  const subtitle = describeProjectEmployeeDatesFilters(input.filters);

  const body = rows.length
    ? rows
        .map(
          (r) => `
          <tr>
            <td>#${r.projectId}<br/><strong>${text(r.projectTitle)}</strong></td>
            <td>${text(r.vesselName) || "—"}</td>
            <td>${formatDate(r.projectStartDate) || "—"}</td>
            <td>${formatDate(r.projectPlannedEndDate) || "—"}</td>
            <td>${formatDate(r.projectActualEndDate) || "—"}</td>
            <td><strong>${text(r.employeeName)}</strong><br/>${text(r.employeeCode)}</td>
            <td>${dateCell(r.effectiveStartDate, r.startFromProject)}</td>
            <td>${
              r.ongoing
                ? '<span class="ongoing">Ongoing</span>'
                : dateCell(r.effectiveEndDate, r.endFromProject)
            }</td>
            <td class="text-right">${r.days === null ? "—" : r.days}</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="9" class="empty">No assignments match these filters.</td></tr>`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Project and Employee Dates</title>
  ${getCommonStyles()}
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    @media print { @page { size: A4 landscape; margin: 10mm; } }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .report-title { font-size: 18px; font-weight: 700; color: #1328B8; margin: 0 0 4px; }
    .report-subtitle { font-size: 12px; color: #555; margin: 0 0 2px; }
    .report-generated { font-size: 11px; color: #777; margin: 0 0 12px; }
    table.dates th, table.dates td { font-size: 11px; padding: 5px 6px; vertical-align: top; }
    table.dates thead { display: table-header-group; }
    table.dates tr { page-break-inside: avoid; break-inside: avoid; }
    .note { font-size: 9px; color: #888; font-style: italic; }
    .ongoing { color: #0a7a3d; font-weight: 700; }
    .empty { text-align: center; color: #777; padding: 16px; }
    .summary { font-size: 11px; color: #555; margin-top: 6px; }
  </style>
</head>
<body>
  ${generateCommonHeader({ company })}
  <table class="report-wrapper">
    <thead>
      <tr><td><div class="report-header-space"></div></td></tr>
    </thead>
    <tbody>
      <tr>
        <td class="report-content-cell">
          <h1 class="report-title">Project and Employee Dates</h1>
          <p class="report-subtitle">${text(subtitle)}</p>
          <p class="report-generated">Generated ${formatDateTime(generatedAt)}</p>
          <table class="dates">
            <thead>
              <tr>
                <th>Project</th>
                <th>Vessel</th>
                <th>Project Start</th>
                <th>Planned End</th>
                <th>Actual End</th>
                <th>Employee</th>
                <th>Assignment Start</th>
                <th>Assignment End</th>
                <th class="text-right">Days</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
          <p class="summary">${rows.length} ${rows.length === 1 ? "assignment" : "assignments"}. Days are calendar days, counting the first and last day; an ongoing assignment is counted to today or the end of the date range, whichever is earlier.</p>
        </td>
      </tr>
    </tbody>
    <tfoot>
      <tr><td><div class="report-footer-space"></div></td></tr>
    </tfoot>
  </table>
  ${generateCommonFooter({ company })}
</body>
</html>`;
}
