import { Router } from "express";
import { dailyActivities } from "../../migrations/schema";
import { db } from "../db";
import {
  and,
  desc,
  eq,
  gte,
  lte,
  sql,
} from "drizzle-orm";
import {
  projects,
  users,
  vesselFinderUsageLog,
} from "@shared/schema";
import { parseVesselFinderUsageFilters } from "../lib/vessel-finder-status";
import {
  requireAuth,
  requireRole,
} from "../middleware/auth";
// `Storage` is imported alongside the singleton only so the two statement
// routes below can name its concrete type: the singleton is declared as
// `IStorage`, which does not list the ledger reporting methods.
import { Storage, storage } from "../storage";

export const reportsRoutes = Router();

reportsRoutes.get(
  "/api/reports/customer-statement",
  requireAuth,
  requireRole(["admin", "finance"]),
  async (req, res) => {
    try {
      const filters = {
        customerId: req.query.customerId
          ? parseInt(req.query.customerId as string)
          : undefined,
        dateFrom: req.query.dateFrom as string,
        dateTo: req.query.dateTo as string,
        page: req.query.page ? parseInt(req.query.page as string) : 1,
        limit: req.query.limit ? parseInt(req.query.limit as string) : 10,
      };

      const result = await storage.getCustomerStatement(filters);
      res.json(result);
    } catch (error) {
      console.error("Customer statement report error:", error);
      res
        .status(500)
        .json({ message: "Failed to generate customer statement report" });
    }
  },
);

reportsRoutes.get(
  "/api/reports/supplier-statement",
  requireAuth,
  requireRole(["admin", "finance"]),
  async (req, res) => {
    try {
      const filters = {
        supplierId: req.query.supplierId
          ? parseInt(req.query.supplierId as string)
          : undefined,
        dateFrom: req.query.dateFrom as string,
        dateTo: req.query.dateTo as string,
        page: req.query.page ? parseInt(req.query.page as string) : 1,
        limit: req.query.limit ? parseInt(req.query.limit as string) : 10,
      };

      const result = await storage.getSupplierStatement(filters);
      res.json(result);
    } catch (error) {
      console.error("Supplier statement report error:", error);
      res
        .status(500)
        .json({ message: "Failed to generate supplier statement report" });
    }
  },
);

reportsRoutes.get(
  "/api/reports/project-location/:projectId",
  requireAuth,
  requireRole(["admin", "project_manager", "finance"]),
  async (req, res) => {
    try {
      const projectId = parseInt(req.params.projectId);
      if (isNaN(projectId)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }

      const project = await storage.getProject(projectId);
      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }

      const activities = await db
        .select()
        .from(dailyActivities)
        .where(eq(dailyActivities.projectId, projectId))
        .orderBy(desc(dailyActivities.date));

      const locationMap: Record<
        string,
        {
          totalDays: number;
          dates: string[];
          activities: {
            date: string;
            completedTasks: string | null;
            remarks: string | null;
            hbmDailyRunningHours: string | null;
          }[];
        }
      > = {};

      function extractLocationsFromTasks(text: string): string[] {
        const matches = text.match(/\[([^\]]+)\]/g);
        if (!matches) return [];
        return matches.map((m) => m.slice(1, -1).trim()).filter(Boolean);
      }

      function addToLocationMap(
        loc: string,
        activity: any,
        dateStr: string | null,
      ) {
        if (!locationMap[loc]) {
          locationMap[loc] = { totalDays: 0, dates: [], activities: [] };
        }
        if (dateStr && !locationMap[loc].dates.includes(dateStr)) {
          locationMap[loc].dates.push(dateStr);
          locationMap[loc].totalDays++;
        }
        locationMap[loc].activities.push({
          date: dateStr || "",
          completedTasks: activity.completedTasks,
          remarks: activity.remarks,
          hbmDailyRunningHours: activity.hbmDailyRunningHours,
        });
      }

      for (const activity of activities) {
        const dateStr = activity.date
          ? new Date(activity.date).toISOString().split("T")[0]
          : null;

        const loc = activity.location?.trim();
        if (loc) {
          addToLocationMap(loc, activity, dateStr);
        } else if (activity.completedTasks) {
          const extracted = extractLocationsFromTasks(
            activity.completedTasks,
          );
          if (extracted.length > 0) {
            for (const extractedLoc of extracted) {
              addToLocationMap(extractedLoc, activity, dateStr);
            }
          } else {
            addToLocationMap("Unspecified Location", activity, dateStr);
          }
        } else {
          addToLocationMap("Unspecified Location", activity, dateStr);
        }
      }

      const locations = Object.entries(locationMap)
        .map(([location, data]) => ({
          location,
          totalDays: data.totalDays,
          activities: data.activities,
        }))
        .sort((a, b) => b.totalDays - a.totalDays);

      res.json({
        project: {
          id: project.id,
          title: project.title,
          locations: project.locations || [],
        },
        locationReport: locations,
        totalActivities: activities.length,
      });
    } catch (error) {
      console.error("Project location report error:", error);
      res
        .status(500)
        .json({ message: "Failed to generate project location report" });
    }
  },
);

reportsRoutes.get(
  "/api/reports/profit-loss-entries",
  requireAuth,
  requireRole(["admin", "finance"]),
  async (req, res) => {
    try {
      const filters = {
        startDate: req.query.startDate as string | undefined,
        endDate: req.query.endDate as string | undefined,
        projectId: req.query.projectId
          ? parseInt(req.query.projectId as string)
          : undefined,
      };
      const result = await storage.getProfitLossEntries(filters);
      res.json(result);
    } catch (error) {
      console.error("Get profit loss entries error:", error);
      res.status(500).json({ message: "Failed to get profit loss entries" });
    }
  },
);

reportsRoutes.get(
  "/api/reports/trial-balance",
  requireAuth,
  requireRole(["admin", "finance"]),
  async (req, res) => {
    try {
      const filters = {
        asOfDate: req.query.asOfDate as string | undefined,
        // Presence of startDate — not its value — switches the report from an
        // as-at balance to a period movement.
        startDate: req.query.startDate as string | undefined,
        includeZero: req.query.includeZero === "true",
      };
      const result = await (storage as unknown as Storage).getTrialBalance(filters);
      res.json(result);
    } catch (error) {
      console.error("Get trial balance error:", error);
      res.status(500).json({ message: "Failed to get trial balance" });
    }
  },
);

reportsRoutes.get(
  "/api/reports/balance-sheet",
  requireAuth,
  requireRole(["admin", "finance"]),
  async (req, res) => {
    try {
      const filters = {
        asOfDate: req.query.asOfDate as string | undefined,
      };
      const result = await (storage as unknown as Storage).getBalanceSheet(filters);
      res.json(result);
    } catch (error) {
      console.error("Get balance sheet error:", error);
      res.status(500).json({ message: "Failed to get balance sheet" });
    }
  },
);

reportsRoutes.get(
  "/api/receivables",
  requireAuth,
  requireRole(["admin", "finance"]),
  async (req, res) => {
    try {
      const { customerId, projectId, startDate, endDate } = req.query;
      const filters = {
        customerId: customerId ? parseInt(customerId as string) : undefined,
        projectId: projectId ? parseInt(projectId as string) : undefined,
        startDate: startDate as string,
        endDate: endDate as string,
      };
      const receivables = await storage.getReceivables(filters);
      res.json(receivables);
    } catch (error) {
      console.error("Get receivables error:", error);
      res.status(500).json({ message: "Failed to get receivables" });
    }
  },
);

// Payment file routes
reportsRoutes.get(
  "/api/payments/:id/files",
  requireAuth,
  requireRole(["admin", "finance"]),
  async (req, res) => {
    try {
      const paymentId = parseInt(req.params.id);
      const files = await storage.getPaymentFiles(paymentId);
      res.json(files);
    } catch (error) {
      console.error("Get payment files error:", error);
      res.status(500).json({ message: "Failed to get payment files" });
    }
  },
);

/**
 * Employee documents & visas — every document and visa/permit on file, with
 * its expiry. Filtering by employee, category and expiry happens in the page;
 * the server only decides whether inactive employees are included (excluded
 * unless includeInactive=true). Same audience as the readiness report.
 */
reportsRoutes.get(
  "/api/reports/employee-documents",
  requireAuth,
  requireRole(["admin", "project_manager", "finance"]),
  async (req, res) => {
    try {
      const includeInactive = req.query.includeInactive === "true";
      const rows = await storage.getEmployeeDocumentsReport({ includeInactive });
      res.json({ includeInactive, documents: rows });
    } catch (error) {
      console.error("Employee documents report error:", error);
      res
        .status(500)
        .json({ message: "Failed to load employee documents report" });
    }
  },
);

/**
 * Employee readiness — who is becoming available to deploy, and when.
 *
 * Defaults to today onward with no end date, which is the question the report
 * exists to answer; a caller can narrow it from either side. Active employees
 * only, and only those with a date set — see storage.getEmployeeReadiness.
 *
 * Project managers need it for resourcing, finance for cost planning, so the
 * gate is wider than most reports.
 */
reportsRoutes.get(
  "/api/reports/employee-readiness",
  requireAuth,
  requireRole(["admin", "project_manager", "finance"]),
  async (req, res) => {
    try {
      const today = new Date().toISOString().split("T")[0];
      const startDate =
        typeof req.query.startDate === "string" && req.query.startDate
          ? req.query.startDate
          : today;
      const endDate =
        typeof req.query.endDate === "string" && req.query.endDate
          ? req.query.endDate
          : null;

      const rows = await storage.getEmployeeReadiness(startDate, endDate);
      res.json({ startDate, endDate, employees: rows });
    } catch (error) {
      console.error("Employee readiness report error:", error);
      res
        .status(500)
        .json({ message: "Failed to load employee readiness report" });
    }
  },
);

/**
 * VesselFinder usage — one row per real call to VesselFinder /vessels from the
 * project Live Location tab (cache hits and sample data are not calls).
 *
 * Counts only: credits are not computed here; the live balance is on Settings.
 * History starts when migration 0089 was applied. Same audience as the other
 * project reports.
 */
const VESSEL_FINDER_USAGE_ROW_LIMIT = 1000;

reportsRoutes.get(
  "/api/reports/vessel-finder-usage",
  requireAuth,
  requireRole(["admin", "project_manager", "finance"]),
  async (req, res) => {
    try {
      const filters = parseVesselFinderUsageFilters(
        req.query as Record<string, unknown>,
      );
      const log = vesselFinderUsageLog;

      const conditions = [];
      if (filters.dateFrom) conditions.push(gte(log.calledAt, filters.dateFrom));
      if (filters.dateTo) conditions.push(lte(log.calledAt, filters.dateTo));
      if (filters.projectId) conditions.push(eq(log.projectId, filters.projectId));
      if (filters.userId) conditions.push(eq(log.userId, filters.userId));
      const where = conditions.length > 0 ? and(...conditions) : undefined;

      // The linked employee's name when there is one, else the username. A
      // subquery rather than a join, so a user linked to two employee records
      // cannot duplicate rows.
      const userName = sql<string | null>`coalesce(
        (select nullif(trim(e.first_name || ' ' || e.last_name), '')
           from employees e where e.user_id = ${log.userId}
           order by e.id limit 1),
        ${users.username})`;

      const rows = await db
        .select({
          id: log.id,
          calledAt: log.calledAt,
          imo: log.imo,
          source: log.source,
          success: log.success,
          recordsReturned: log.recordsReturned,
          errorMessage: log.errorMessage,
          projectId: log.projectId,
          projectTitle: projects.title,
          vesselName: projects.vesselName,
          userId: log.userId,
          userName,
        })
        .from(log)
        .leftJoin(projects, eq(projects.id, log.projectId))
        .leftJoin(users, eq(users.id, log.userId))
        .where(where)
        .orderBy(desc(log.calledAt), desc(log.id))
        // Bounded like the email log; the totals below cover every match.
        .limit(VESSEL_FINDER_USAGE_ROW_LIMIT);

      const [totals] = await db
        .select({
          total: sql<number>`count(*)::int`,
          successful: sql<number>`(count(*) filter (where ${log.success}))::int`,
          failed: sql<number>`(count(*) filter (where not ${log.success}))::int`,
          terrestrial: sql<number>`(count(*) filter (where ${log.source} = 'terrestrial'))::int`,
          satellite: sql<number>`(count(*) filter (where ${log.source} = 'satellite'))::int`,
        })
        .from(log)
        .where(where);

      // Filter choices: only people and projects that appear in the log, so
      // the page needs no access to the full user or project lists.
      const userOptions = await db
        .selectDistinct({ id: log.userId, name: userName })
        .from(log)
        .innerJoin(users, eq(users.id, log.userId));
      const projectOptions = await db
        .selectDistinct({ id: log.projectId, title: projects.title })
        .from(log)
        .innerJoin(projects, eq(projects.id, log.projectId));

      res.json({
        rows,
        totals,
        truncated: rows.length === VESSEL_FINDER_USAGE_ROW_LIMIT,
        filterOptions: {
          users: userOptions.sort((a, b) =>
            String(a.name ?? "").localeCompare(String(b.name ?? "")),
          ),
          projects: projectOptions.sort((a, b) =>
            String(a.title ?? "").localeCompare(String(b.title ?? "")),
          ),
        },
      });
    } catch (error) {
      console.error("VesselFinder usage report error:", error);
      res
        .status(500)
        .json({ message: "Failed to load VesselFinder usage report" });
    }
  },
);
