import { Router } from "express";
import { ZodError } from "zod";
import { checkEmailInBody } from "@shared/email";
import { db } from "../db";
import {
  desc,
  eq,
} from "drizzle-orm";
import {
  employees,
  projects,
} from "../../migrations/schema";
import {
  insertEmployeeDocumentSchema,
  insertEmployeeNextOfKinSchema,
  insertEmployeeSchema,
  insertEmployeeTrainingRecordSchema,
  projectEmployees,
  updateEmployeeSchema,
} from "@shared/schema";
import {
  requireAuth,
  requireRole,
} from "../middleware/auth";
import { storage } from "../storage";
import { upload } from "../middleware/upload";
import {
  appOriginFrom,
  notifyEmployeeDocumentChange,
} from "../notifications/document-change";
import { findExpiringDocumentWarnings } from "../notifications/expiry-check";
import { generateTemporaryPassword } from "../lib/temp-password";
import { sendWelcomeEmail } from "../notifications/welcome";
import {
  NO_ATTACHMENT,
  acceptFeedbackAttachment,
  attachmentColumnsFrom,
  discardUpload,
  removeStoredFile,
  sendFeedbackAttachment,
  toClientFeedback,
} from "../lib/feedback-attachment";
import { isTrueFlag, parseEmployeeFeedbackBody } from "../lib/feedback-input";

export const employeesRoutes = Router();

/**
 * Documents and training records expiring within 3 months (or already
 * expired), for the warning shown under each name in the project team picker.
 *
 * Deliberately NOT under /api/employees/...: GET /api/employees/:id is
 * registered first and would capture the path.
 */
employeesRoutes.get(
  "/api/document-expiry/warnings",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (_req, res) => {
    try {
      res.json(await findExpiringDocumentWarnings());
    } catch (error) {
      console.error("Expiring document warnings failed:", error);
      res.status(500).json({ message: "Failed to load expiring documents" });
    }
  },
);

// Employee routes
employeesRoutes.put(
  "/api/employees/:id",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const emailError = checkEmailInBody(req.body);
      if (emailError) return res.status(400).json({ message: emailError });

      const id = parseInt(req.params.id);
      const updateData = req.body;

      // Convert date strings to Date objects
      if (updateData.hireDate) {
        updateData.hireDate = new Date(updateData.hireDate);
      }
      if (updateData.dateOfBirth) {
        updateData.dateOfBirth = new Date(updateData.dateOfBirth);
      }

      const parsedData = insertEmployeeSchema.parse(updateData);
      const result = await storage.updateEmployee(id, parsedData);
      if (!result) {
        return res.status(404).json({ message: "Employee not found" });
      }
      res.json(result);
    } catch (error) {
      console.error("Update employee error:", error);
      if (error instanceof ZodError) {
        return res
          .status(400)
          .json({ message: "Invalid data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to update employee" });
    }
  },
);

employeesRoutes.get("/api/employees", requireAuth, async (req, res) => {
  try {
    const employees = await storage.getEmployees();
    res.json(employees);
  } catch (error) {
    res.status(500).json({ message: "Failed to get employees" });
  }
});

employeesRoutes.post(
  "/api/employees",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const emailError = checkEmailInBody(req.body);
      if (emailError) return res.status(400).json({ message: emailError });

      const { createUserAccount, ...employeeData } = req.body;

      console.log("Received employee data:", employeeData);

      // Convert hireDate string to Date object if provided
      if (
        employeeData.hireDate &&
        typeof employeeData.hireDate === "string" &&
        employeeData.hireDate.trim() !== ""
      ) {
        employeeData.hireDate = new Date(employeeData.hireDate);
      } else {
        employeeData.hireDate = null;
      }

      // Ensure category has a default value
      if (!employeeData.category || employeeData.category.trim() === "") {
        employeeData.category = "permanent";
      }

      // Convert salary to decimal string if provided
      if (employeeData.salary && typeof employeeData.salary === "number") {
        employeeData.salary = employeeData.salary.toString();
      } else if (
        employeeData.salary &&
        typeof employeeData.salary === "string" &&
        employeeData.salary.trim() === ""
      ) {
        employeeData.salary = null;
      }

      // Clean up null/empty string fields
      Object.keys(employeeData).forEach((key) => {
        if (employeeData[key] === "" || employeeData[key] === undefined) {
          employeeData[key] = null;
        }
      });

      // Ensure required fields are not null
      if (!employeeData.firstName || employeeData.firstName.trim() === "") {
        return res.status(400).json({ message: "First name is required" });
      }
      if (!employeeData.lastName || employeeData.lastName.trim() === "") {
        return res.status(400).json({ message: "Last name is required" });
      }
      if (
        !employeeData.employeeCode ||
        employeeData.employeeCode.trim() === ""
      ) {
        return res.status(400).json({ message: "Employee code is required" });
      }
      if (employeeData.category === "permanent" && !employeeData.hireDate) {
        return res
          .status(400)
          .json({ message: "Hire date is required for permanent employees" });
      }

      employeeData.employeeCode = employeeData.employeeCode.trim();

      const existingEmployee = (await storage.getEmployees()).find(
        (employee) =>
          employee.employeeCode.toLowerCase() ===
          employeeData.employeeCode.toLowerCase(),
      );
      if (existingEmployee) {
        return res
          .status(409)
          .json({ message: "Employee code already exists" });
      }

      // If a login is being created alongside the employee, check it can
      // actually be created first. Otherwise the employee row is written and
      // the user creation below fails, leaving a half-finished record that
      // still reports success.
      if (createUserAccount && employeeData.email && employeeData.email.trim()) {
        const existingUser = await storage.getUserByEmail(
          employeeData.email.trim(),
        );
        if (existingUser) {
          return res.status(409).json({
            message:
              "A user account already exists with this email address. Use a different email, or untick create user account.",
          });
        }

        const intendedUsername =
          `${employeeData.firstName.toLowerCase()}.${employeeData.lastName.toLowerCase()}`.replace(
            /\s+/g,
            "",
          );
        const existingUsername =
          await storage.getUserByUsername(intendedUsername);
        if (existingUsername) {
          return res.status(409).json({
            message: `A user account already exists with the username "${intendedUsername}", which is generated from this employee's name. Create the login manually, or untick create user account.`,
          });
        }
      }

      const parsedEmployeeData = insertEmployeeSchema.parse(employeeData);
      const employee = await storage.createEmployee(parsedEmployeeData);

      // Create user account only if explicitly requested and email is provided
      if (createUserAccount && employee.email && employee.email.trim()) {
        try {
          const username =
            `${employee.firstName.toLowerCase()}.${employee.lastName.toLowerCase()}`.replace(
              /\s+/g,
              "",
            );
          // Random, not derived from the employee code: the old
          // "<code>@<year>" default could be guessed by anyone who knew it.
          const defaultPassword = generateTemporaryPassword();

          const userData = {
            username: username,
            email: employee.email.trim(),
            password: defaultPassword,
            role: "employee" as const,
            isActive: employee.isActive,
          };

          const user = await storage.createUser(userData);

          // Link the user to the employee
          await storage.updateEmployee(employee.id, { userId: user.id });

          res.status(201).json({
            ...employee,
            userId: user.id,
            generatedCredentials: {
              username: username,
              password: defaultPassword,
              message:
                "User account created successfully. A welcome email with these details is being sent to the employee.",
            },
          });

          // After the response, so creating the employee never waits on
          // Microsoft or fails because of email. The admin still sees the
          // credentials above if the email cannot be sent.
          void sendWelcomeEmail({
            employee,
            username,
            temporaryPassword: defaultPassword,
            appOrigin: appOriginFrom(req.get("origin")),
          });
        } catch (userError) {
          console.error("User creation error:", userError);
          // If user creation fails, still return the employee but with a warning
          res.status(201).json({
            ...employee,
            warning:
              "Employee created but user account creation failed. Please create manually.",
          });
        }
      } else {
        res.status(201).json(employee);
      }
    } catch (error: any) {
      console.error("Employee creation error:", error);
      if (error instanceof ZodError) {
        return res
          .status(400)
          .json({ message: "Invalid data", errors: error.errors });
      }
      // The employee code check above is case insensitive while the database
      // constraint is an exact match, so a race can still reach the database.
      if (error.code === "23505") {
        return res
          .status(409)
          .json({ message: "Employee code already exists" });
      }
      res.status(500).json({ message: "Failed to create employee" });
    }
  },
);

employeesRoutes.patch(
  "/api/employees/:id",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const emailError = checkEmailInBody(req.body);
      if (emailError) return res.status(400).json({ message: emailError });

      const id = Number(req.params.id);
      const raw = { ...req.body };

      if (raw.category === "permanent" && !raw.hireDate) {
        return res
          .status(400)
          .json({ message: "Hire date is required for permanent employees" });
      }

      // First parse/coerce with Zod (this converts strings to Date for date fields)
      const parsed = updateEmployeeSchema.parse(raw);

      // Now format fields for DB:
      // - For timestamp columns (hireDate) keep JS Date objects (drizzle accepts Date for timestamp)
      // - For date-only columns (dateOfBirth) convert to "YYYY-MM-DD" string
      const prepared: any = { ...parsed };

      if (prepared.hireDate) {
        // ensure it's a Date (z.coerce.date already made it Date) — keep as Date
        // optionally: prepared.hireDate = new Date(prepared.hireDate);
      }

      if (prepared.dateOfBirth) {
        const d = new Date(prepared.dateOfBirth);
        prepared.dateOfBirth = d.toISOString().split("T")[0]; // YYYY-MM-DD
      }

      // Remove undefined values to avoid accidental NULLs
      Object.keys(prepared).forEach(
        (k) => prepared[k] === undefined && delete prepared[k],
      );

      const result = await storage.updateEmployee(id, prepared);
      if (!result)
        return res.status(404).json({ message: "Employee not found" });

      res.json(result);
    } catch (err) {
      console.error("Update employee error:", err);
      if (err instanceof ZodError) {
        return res
          .status(400)
          .json({ message: "Invalid data", errors: err.errors });
      }
      res.status(500).json({ message: "Failed to update employee" });
    }
  },
);

// Get single employee with full details
employeesRoutes.get("/api/employees/:id", requireAuth, async (req, res) => {
  try {
    const employeeId = parseInt(req.params.id);
    const employee = await storage.getEmployee(employeeId);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    res.json(employee);
  } catch (error) {
    res.status(500).json({ message: "Failed to get employee" });
  }
});

// Employee Next of Kin routes
employeesRoutes.get("/api/employees/:id/next-of-kin", requireAuth, async (req, res) => {
  try {
    const employeeId = parseInt(req.params.id);
    const nextOfKin = await storage.getEmployeeNextOfKin(employeeId);
    res.json(nextOfKin);
  } catch (error) {
    res.status(500).json({ message: "Failed to get next of kin data" });
  }
});

employeesRoutes.get("/api/employees/:id/next-of-kin", requireAuth, async (req, res) => {
  try {
    const employeeId = parseInt(req.params.id);
    const nextOfKinRecords = await storage.getEmployeeNextOfKin(employeeId);
    res.json(nextOfKinRecords);
  } catch (error) {
    res.status(500).json({ message: "Failed to get next of kin records" });
  }
});

employeesRoutes.post(
  "/api/employees/:id/next-of-kin",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const employeeId = parseInt(req.params.id);
      const nextOfKinData = { ...req.body, employeeId };

      const parsedData = insertEmployeeNextOfKinSchema.parse(nextOfKinData);
      const result = await storage.createEmployeeNextOfKin(parsedData);
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof ZodError) {
        return res
          .status(400)
          .json({ message: "Invalid data", errors: error.errors });
      }
      res
        .status(500)
        .json({ message: "Failed to create next of kin record" });
    }
  },
);

employeesRoutes.put(
  "/api/employees/next-of-kin/:id",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const updateData = req.body;

      const result = await storage.updateEmployeeNextOfKin(id, updateData);
      if (!result) {
        return res
          .status(404)
          .json({ message: "Next of kin record not found" });
      }
      res.json(result);
    } catch (error) {
      res
        .status(500)
        .json({ message: "Failed to update next of kin record" });
    }
  },
);

employeesRoutes.delete(
  "/api/employees/next-of-kin/:id",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    console.log("DELETE NOK API HIT"); // 👈 add this
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deleteEmployeeNextOfKin(id);

      res.json({ message: "Next of kin record deleted successfully" });
    } catch (error) {
      res
        .status(500)
        .json({ message: "Failed to delete next of kin record" });
    }
  },
);

// Employee Training Records routes
employeesRoutes.get(
  "/api/employees/:id/training-records",
  requireAuth,
  async (req, res) => {
    try {
      const employeeId = parseInt(req.params.id);
      const trainingRecords =
        await storage.getEmployeeTrainingRecords(employeeId);
      res.json(trainingRecords);
    } catch (error) {
      res.status(500).json({ message: "Failed to get training records" });
    }
  },
);

employeesRoutes.post(
  "/api/employees/:id/training-records",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  upload.array("files"),
  async (req, res) => {
    try {
      const employeeId = parseInt(req.params.id);
      const trainingData = { ...req.body, employeeId };

      if (req.files && Array.isArray(req.files) && req.files.length > 0) {
        const attachments = req.files.map((file) => ({
          fileName: file.filename,
          originalName: file.originalname,
          filePath: file.path,
          fileSize: file.size,
          mimeType: file.mimetype,
        }));
        trainingData.attachments = attachments;
      }

      const parsedData =
        insertEmployeeTrainingRecordSchema.parse(trainingData);
      const result = await storage.createEmployeeTrainingRecord(parsedData);
      res.status(201).json(result);
    } catch (error) {
      console.error("Training record creation error:", error);
      if (error instanceof ZodError) {
        return res
          .status(400)
          .json({ message: "Invalid data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to create training record" });
    }
  },
);

employeesRoutes.put(
  "/api/employees/training-records/:id",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  upload.array("files"),
  async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const { existingAttachments, ...updateData } = req.body;

      const currentRecord = await storage.getEmployeeTrainingRecord(id);
      if (!currentRecord) {
        return res.status(404).json({ message: "Training record not found" });
      }

      let attachments = [];
      if (existingAttachments) {
        attachments = Array.isArray(existingAttachments)
          ? existingAttachments.map((a) => JSON.parse(a))
          : [JSON.parse(existingAttachments)];
      }

      if (req.files && Array.isArray(req.files) && req.files.length > 0) {
        const newAttachments = req.files.map((file) => ({
          fileName: file.filename,
          originalName: file.originalname,
          filePath: file.path,
          fileSize: file.size,
          mimeType: file.mimetype,
        }));
        attachments = [...attachments, ...newAttachments];
      }

      const result = await storage.updateEmployeeTrainingRecord(id, {
        ...updateData,
        attachments,
      });

      res.json(result);
    } catch (error) {
      console.error("Update training record error:", error);
      res.status(500).json({ message: "Failed to update training record" });
    }
  },
);

employeesRoutes.delete(
  "/api/employees/training-records/:id",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deleteEmployeeTrainingRecord(id);
      res.json({ message: "Training record deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete training record" });
    }
  },
);

// Employee Documents routes

// Admin and project managers manage anyone's documents. An employee may add
// and edit documents on their own record only (deleting stays with admin/PM,
// so expiry tracking can't silently lose a visa). Runs before multer so a
// refused request never leaves uploaded files on disk.
const DOCUMENT_MANAGERS = ["admin", "project_manager"];

const allowOwnEmployeeRecord = async (req: any, res: any, next: any) => {
  const role = req.session.userRole;
  if (DOCUMENT_MANAGERS.includes(role)) return next();
  if (role !== "employee") {
    return res.status(403).json({ message: "Insufficient permissions" });
  }
  try {
    const own = await storage.getEmployeeByUserId(req.session.userId!);
    if (!own || own.id !== Number(req.params.id)) {
      return res
        .status(403)
        .json({ message: "You can only add documents to your own record" });
    }
    next();
  } catch (error) {
    res.status(500).json({ message: "Failed to check document access" });
  }
};

const allowOwnEmployeeDocument = async (req: any, res: any, next: any) => {
  const role = req.session.userRole;
  if (DOCUMENT_MANAGERS.includes(role)) return next();
  if (role !== "employee") {
    return res.status(403).json({ message: "Insufficient permissions" });
  }
  try {
    const own = await storage.getEmployeeByUserId(req.session.userId!);
    const documentId = Number(req.params.id);
    const ownDocuments = own ? await storage.getEmployeeDocuments(own.id) : [];
    if (!ownDocuments.some((d: any) => d.id === documentId)) {
      return res
        .status(403)
        .json({ message: "You can only edit your own documents" });
    }
    next();
  } catch (error) {
    res.status(500).json({ message: "Failed to check document access" });
  }
};
employeesRoutes.get("/api/employees/:id/documents", requireAuth, async (req, res) => {
  try {
    const employeeId = parseInt(req.params.id);
    const documents = await storage.getEmployeeDocuments(employeeId);
    res.json(documents);
  } catch (error) {
    res.status(500).json({ message: "Failed to get employee documents" });
  }
});

employeesRoutes.post(
  "/api/employees/:id/documents",
  requireAuth,
  allowOwnEmployeeRecord,
  upload.array("files", 10),
  async (req, res) => {
    try {
      const employeeId = req.params.id;
      const documentData = { ...req.body, employeeId: Number(employeeId) };
      var f = [];
      if (req.files && Array.isArray(req.files) && req.files.length > 0) {
        for (const file of req.files) {
          f.push({
            fileName: file.filename,
            originalName: file.originalname,
            filePath: file.path,
            fileSize: file.size,
            mimeType: file.mimetype,
          });
        }
        documentData.attachmentPaths = f;
      }
      const parsedData = insertEmployeeDocumentSchema.parse(documentData);
      const result = await storage.createEmployeeDocument(parsedData);
      res.status(201).json(result);
      // Only when the employee did it themselves; admin/PM edits stay quiet.
      // After the response, so the save never waits on email.
      if (req.session.userRole === "employee") {
        void notifyEmployeeDocumentChange({
          documentId: result.id,
          action: "added",
          appOrigin: appOriginFrom(req.get("origin")),
        });
      }
    } catch (error) {
      if (error instanceof ZodError) {
        return res
          .status(400)
          .json({ message: "Invalid data", errors: error.errors });
      }
      res
        .status(500)
        .json({ message: "Failed to create employee document", error });
    }
  },
);

employeesRoutes.put(
  "/api/employees/documents/:id",
  requireAuth,
  allowOwnEmployeeDocument,
  upload.array("files", 10),
  async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const updateData = req.body;
      // An employee edits a document in place; it can't be moved to someone
      // else's record.
      if (req.session.userRole === "employee") {
        delete updateData.employeeId;
      }
      if (req.files && Array.isArray(req.files) && req.files.length > 0) {
        var f = [];
        for (const file of req.files) {
          f.push({
            fileName: file.filename,
            originalName: file.originalname,
            filePath: file.path,
            fileSize: file.size,
            mimeType: file.mimetype,
          });
        }
        updateData.attachmentPaths = f;
      }
      const result = await storage.updateEmployeeDocument(id, updateData);
      if (!result) {
        return res
          .status(404)
          .json({ message: "Employee document not found" });
      }
      res.json(result);
      if (req.session.userRole === "employee") {
        void notifyEmployeeDocumentChange({
          documentId: id,
          action: "updated",
          appOrigin: appOriginFrom(req.get("origin")),
        });
      }
    } catch (error) {
      res.status(500).json({ message: "Failed to update employee document" });
    }
  },
);

employeesRoutes.delete(
  "/api/employees/documents/:id",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deleteEmployeeDocument(id);
      res.json({ message: "Employee document deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete employee document" });
    }
  },
);

// Get expiring employee documents for notification
employeesRoutes.get(
  "/api/employees/expiring-employee-documents",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const daysAhead = parseInt(req.query.daysAhead as string) || 30;
      const expiringDocs =
        await storage.getExpiringEmployeeDocuments(daysAhead);
      res.json(expiringDocs);
    } catch (error) {
      res
        .status(500)
        .json({ message: "Failed to get expiring employee documents" });
    }
  },
);

// Get expiring documents for notification
employeesRoutes.get(
  "/api/employees/expiring-documents",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const daysAhead = parseInt(req.query.daysAhead as string) || 30;
      const expiringDocs = await storage.getExpiringDocuments(daysAhead);
      res.json(expiringDocs);
    } catch (error) {
      res.status(500).json({ message: "Failed to get expiring documents" });
    }
  },
);

// Generate employment contract
employeesRoutes.get(
  "/api/employees/:id/employment-contract",
  requireAuth,
  requireRole(["admin", "project_manager"]),
  async (req, res) => {
    try {
      const employeeId = parseInt(req.params.id);
      const contractHtml =
        await storage.generateEmploymentContract(employeeId);

      res.setHeader("Content-Type", "text/html");
      res.send(contractHtml);
    } catch (error) {
      if (error.message === "Employee not found") {
        return res.status(404).json({ message: "Employee not found" });
      }
      res
        .status(500)
        .json({ message: "Failed to generate employment contract" });
    }
  },
);

// Employee Projects route
employeesRoutes.get(
  "/api/employees/:employeeId/projects",
  requireAuth,
  async (req, res) => {
    try {
      const employeeId = parseInt(req.params.employeeId);
      const assignments = await db
        .select({
          id: projectEmployees.id,
          projectId: projectEmployees.projectId,
          startDate: projectEmployees.startDate,
          endDate: projectEmployees.endDate,
          assignedAt: projectEmployees.assignedAt,
          projectTitle: projects.title,
          projectStatus: projects.status,
          vesselName: projects.vesselName,
        })
        .from(projectEmployees)
        .innerJoin(projects, eq(projects.id, projectEmployees.projectId))
        .where(eq(projectEmployees.employeeId, employeeId))
        .orderBy(desc(projectEmployees.assignedAt));
      res.json(assignments);
    } catch (error) {
      console.error("Error fetching employee projects:", error);
      res.status(500).json({ message: "Failed to fetch employee projects" });
    }
  },
);

// Employee Feedback routes
//
// Admin and project managers read all feedback. Admin edits or deletes any
// entry; a project manager only their own. POST and PUT take JSON or
// multipart with one optional "attachment" (the signed form, PDF or image).
// On PUT: a new file replaces the attachment, removeAttachment=true clears it,
// and neither leaves it as it is.
const FEEDBACK_MANAGERS = ["admin", "project_manager"];

// Runs before multer so a refused edit never leaves a file on disk.
const loadOwnEmployeeFeedback =
  (action: "edit" | "delete") => async (req: any, res: any, next: any) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid feedback ID" });
      }
      const existing = await storage.getEmployeeFeedbackById(id);
      if (!existing) {
        return res.status(404).json({ message: "Feedback not found" });
      }
      if (
        req.session.userRole === "project_manager" &&
        existing.createdById !== req.session.userId
      ) {
        return res
          .status(403)
          .json({ message: `You can only ${action} your own feedback` });
      }
      res.locals.feedback = existing;
      next();
    } catch (error) {
      console.error("Error checking employee feedback access:", error);
      res.status(500).json({ message: "Failed to check feedback access" });
    }
  };

employeesRoutes.get(
  "/api/employees/:employeeId/feedback",
  requireAuth,
  requireRole(FEEDBACK_MANAGERS),
  async (req, res) => {
    try {
      const employeeId = parseInt(req.params.employeeId);
      const feedback = await storage.getEmployeeFeedback(employeeId);
      res.json(feedback.map(toClientFeedback));
    } catch (error) {
      console.error("Error fetching employee feedback:", error);
      res.status(500).json({ message: "Failed to fetch feedback" });
    }
  },
);

employeesRoutes.get(
  "/api/employees/feedback/:id/attachment",
  requireAuth,
  requireRole(FEEDBACK_MANAGERS),
  async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid feedback ID" });
      }
      const existing = await storage.getEmployeeFeedbackById(id);
      if (!existing) {
        return res.status(404).json({ message: "Feedback not found" });
      }
      sendFeedbackAttachment(res, existing);
    } catch (error) {
      console.error("Error downloading employee feedback attachment:", error);
      res.status(500).json({ message: "Failed to download attachment" });
    }
  },
);

employeesRoutes.post(
  "/api/employees/:employeeId/feedback",
  requireAuth,
  requireRole(FEEDBACK_MANAGERS),
  acceptFeedbackAttachment,
  async (req, res) => {
    try {
      const employeeId = parseInt(req.params.employeeId);
      if (isNaN(employeeId)) {
        discardUpload(req);
        return res.status(400).json({ message: "Invalid employee ID" });
      }
      const parsed = parseEmployeeFeedbackBody(req.body);
      if (!parsed.ok) {
        discardUpload(req);
        return res.status(400).json({ message: parsed.message });
      }
      const result = await storage.createEmployeeFeedback({
        employeeId,
        ...parsed.value,
        ...(req.file ? attachmentColumnsFrom(req.file) : NO_ATTACHMENT),
        createdById: req.session.userId!,
      });
      res.status(201).json(toClientFeedback(result));
    } catch (error) {
      discardUpload(req);
      console.error("Error creating employee feedback:", error);
      res.status(500).json({ message: "Failed to create feedback" });
    }
  },
);

employeesRoutes.put(
  "/api/employees/feedback/:id",
  requireAuth,
  requireRole(FEEDBACK_MANAGERS),
  loadOwnEmployeeFeedback("edit"),
  acceptFeedbackAttachment,
  async (req, res) => {
    try {
      const existing = res.locals.feedback;
      const parsed = parseEmployeeFeedbackBody(req.body);
      if (!parsed.ok) {
        discardUpload(req);
        return res.status(400).json({ message: parsed.message });
      }
      const replacing = !!req.file;
      const removing = !replacing && isTrueFlag(req.body.removeAttachment);
      const result = await storage.updateEmployeeFeedback(existing.id, {
        ...parsed.value,
        ...(replacing ? attachmentColumnsFrom(req.file!) : {}),
        ...(removing ? NO_ATTACHMENT : {}),
      });
      if (!result) {
        discardUpload(req);
        return res.status(404).json({ message: "Feedback not found" });
      }
      // Only once the row no longer points at the old file.
      if (
        (replacing || removing) &&
        existing.attachmentPath !== result.attachmentPath
      ) {
        removeStoredFile(existing.attachmentPath);
      }
      res.json(toClientFeedback(result));
    } catch (error) {
      discardUpload(req);
      console.error("Error updating employee feedback:", error);
      res.status(500).json({ message: "Failed to update feedback" });
    }
  },
);

employeesRoutes.delete(
  "/api/employees/feedback/:id",
  requireAuth,
  requireRole(FEEDBACK_MANAGERS),
  loadOwnEmployeeFeedback("delete"),
  async (req, res) => {
    try {
      const existing = res.locals.feedback;
      await storage.deleteEmployeeFeedback(existing.id);
      removeStoredFile(existing.attachmentPath);
      res.json({ message: "Feedback deleted successfully" });
    } catch (error) {
      console.error("Error deleting employee feedback:", error);
      res.status(500).json({ message: "Failed to delete feedback" });
    }
  },
);

// Joining readiness — the admin-facing counterpart to /api/profile. Both an
// employee and an admin can set the date, and both paths record who did it, so
// the history shows whether a date came from the employee or was entered on
// their behalf.
employeesRoutes.patch(
  "/api/employees/:id/joining-readiness",
  requireAuth,
  requireRole(["admin"]),
  async (req, res) => {
    try {
      const employeeId = parseInt(req.params.id);
      const { joiningReadinessDate } = req.body;
      if (
        joiningReadinessDate !== null &&
        joiningReadinessDate !== undefined &&
        typeof joiningReadinessDate !== "string"
      ) {
        return res
          .status(400)
          .json({ message: "Joining readiness date must be a date or empty" });
      }

      const user = await storage.getUser(req.session.userId!);
      const updated = await storage.updateJoiningReadiness(
        employeeId,
        joiningReadinessDate ?? null,
        req.session.userId || null,
        user?.username || null,
      );

      if (!updated) {
        return res.status(404).json({ message: "Employee not found" });
      }

      res.json(updated);
    } catch (error) {
      console.error("Joining readiness update error:", error);
      res.status(500).json({ message: "Failed to update joining readiness" });
    }
  },
);

employeesRoutes.get(
  "/api/employees/:id/readiness-history",
  requireAuth,
  requireRole(["admin"]),
  async (req, res) => {
    try {
      const history = await storage.getReadinessHistory(
        parseInt(req.params.id),
      );
      res.json(history);
    } catch (error) {
      console.error("Readiness history error:", error);
      res.status(500).json({ message: "Failed to load readiness history" });
    }
  },
);
