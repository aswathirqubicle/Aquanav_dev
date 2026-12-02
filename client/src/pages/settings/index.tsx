import { formatDisplayDate } from "@/lib/utils";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Settings, Building, Database, Download, RefreshCw, Activity, Trash2, Loader2, CheckCircle, XCircle, AlertTriangle, DollarSign, Plus, Pencil, Trash, Save, X, Mail, FileText } from "lucide-react";
import { Company, insertCompanySchema, ExchangeRate } from "@shared/schema";
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { z } from "zod";

/** Offsite backup status, as reported by GET /api/system/backup-status. */
interface BackupJobStatus {
  job: string;
  ok: boolean;
  finishedAt: string | null;
  ageHours: number | null;
  stale: boolean;
  bytes: number | null;
  remote: string | null;
  message: string | null;
}
interface BackupStatus {
  configured: boolean;
  jobs: BackupJobStatus[];
  error?: string;
}

/** Must match CONFIRMATION_PHRASE in server/lib/db-restore.ts. */
const RESTORE_CONFIRMATION = "REPLACE ALL DATA";

const BACKUP_JOB_LABELS: Record<string, string> = {
  db: "Whole database (nightly)",
  uploads: "All uploaded files (nightly)",
};

function formatBytes(bytes: number | null): string {
  if (bytes === null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

function formatAge(ageHours: number | null): string {
  if (ageHours === null) return "unknown";
  if (ageHours < 1) return `${Math.max(1, Math.round(ageHours * 60))} min ago`;
  if (ageHours < 48) return `${Math.round(ageHours)} h ago`;
  return `${Math.round(ageHours / 24)} days ago`;
}

const updateCompanySchema = insertCompanySchema.extend({
  address: z.string().optional().nullable(),
  bankAccount: z.string().optional().nullable(),
  bankAccount2: z.string().optional().nullable(),
});

type UpdateCompanyData = z.infer<typeof updateCompanySchema>;

// The destructive "Rebuild General Ledger" card is hidden from Settings.
const SHOW_LEDGER_REBUILD = false;

export default function SettingsIndex() {
  const [, setLocation] = useLocation();
  const { isAuthenticated, user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [companyData, setCompanyData] = useState<UpdateCompanyData>({
    name: "",
    address: "",
    bankAccount: "",
    bankAccount2: "",
    phone: "",
    email: "",
    website: "",
    vatNumber: "",
    financialYearStartDay: 1,
    financialYearStartMonth: 1,
    financialYearEndDay: 31,
    financialYearEndMonth: 12,
  });

  const [logoPreview, setLogoPreview] = useState<string | null>(null);

  const isAdmin = user?.role === "admin";
  const isFinance = user?.role === "finance";
  const hasAccess = isAdmin || isFinance;

  // ---- Ledger rebuild (Phase 11) ----
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isRebuilding, setIsRebuilding] = useState(false);
  const [rebuildPreview, setRebuildPreview] = useState<any>(null);
  const [rebuildResult, setRebuildResult] = useState<any>(null);
  const [rebuildConfirm, setRebuildConfirm] = useState("");

  // ---- Microsoft 365 email (CR4) ----
  // The secret is deliberately absent from what the server returns. The form
  // holds it only while it is being typed; leaving it blank keeps the stored
  // one, which is why there is no way to display the current value.
  const [emailForm, setEmailForm] = useState({
    tenantId: "",
    clientId: "",
    clientSecretId: "",
    clientSecret: "",
    senderEmail: "",
    isEnabled: false,
  });
  const [emailStatus, setEmailStatus] = useState<any>(null);
  const [isSavingEmail, setIsSavingEmail] = useState(false);
  const [testAddress, setTestAddress] = useState("");
  const [isSendingTest, setIsSendingTest] = useState(false);

  const loadEmailSettings = async () => {
    try {
      const response = await apiRequest("/api/email-settings");
      const data = await response.json();
      setEmailStatus(data);
      setEmailForm((prev) => ({
        ...prev,
        tenantId: data.tenantId || "",
        clientId: data.clientId || "",
        clientSecretId: data.clientSecretId || "",
        senderEmail: data.senderEmail || "",
        isEnabled: !!data.isEnabled,
        clientSecret: "",
      }));
    } catch {
      // Non-admins never see this tab; a failure here should not break Settings.
    }
  };

  useEffect(() => {
    if (isAdmin) loadEmailSettings();
  }, [isAdmin]);

  const handleSaveEmail = async () => {
    setIsSavingEmail(true);
    try {
      const response = await apiRequest("/api/email-settings", {
        method: "PUT",
        body: emailForm,
      });
      const data = await response.json();
      setEmailStatus(data);
      setEmailForm((prev) => ({ ...prev, clientSecret: "" }));
      toast({ title: "Saved", description: "Email settings updated." });
    } catch (error: any) {
      toast({
        title: "Could not save",
        description: error.message || "Failed to save email settings.",
        variant: "destructive",
      });
    } finally {
      setIsSavingEmail(false);
    }
  };

  // ---- VesselFinder API key ----
  // Same shape as the email secret: never returned by the server, blank keeps
  // the stored one.
  const [vesselFinderKey, setVesselFinderKey] = useState("");
  const [vesselFinderStatus, setVesselFinderStatus] = useState<any>(null);
  const [isSavingVesselFinder, setIsSavingVesselFinder] = useState(false);

  const loadVesselFinderSettings = async () => {
    try {
      const response = await apiRequest("/api/system/vessel-finder-settings");
      const data = await response.json();
      setVesselFinderStatus(data);
      setVesselFinderKey("");
    } catch {
      // Non-admins never see this tab; a failure here should not break Settings.
    }
  };

  useEffect(() => {
    if (isAdmin) loadVesselFinderSettings();
  }, [isAdmin]);

  // Remaining credits, from VesselFinder's free /status call. Only asked for
  // when a key is stored; the server caches for about a minute and the refresh
  // button bypasses that.
  const [vesselFinderCredits, setVesselFinderCredits] = useState<{
    credits: number;
    expirationDate: string | null;
    checkedAt: string;
  } | null>(null);
  const [vesselFinderCreditsError, setVesselFinderCreditsError] = useState<string | null>(null);
  const [isLoadingVesselFinderCredits, setIsLoadingVesselFinderCredits] = useState(false);

  const loadVesselFinderCredits = async (refresh = false) => {
    setIsLoadingVesselFinderCredits(true);
    setVesselFinderCreditsError(null);
    try {
      const response = await apiRequest(
        `/api/system/vessel-finder-settings/credits${refresh ? "?refresh=1" : ""}`,
      );
      setVesselFinderCredits(await response.json());
    } catch (error: any) {
      setVesselFinderCredits(null);
      // apiRequest throws "<status>: <body>"; show the server's message.
      const raw = String(error?.message || "");
      let message = "Could not check remaining credits.";
      try {
        const parsed = JSON.parse(raw.replace(/^\d+:\s*/, ""));
        if (parsed?.message) message = parsed.message;
      } catch {
        // Not JSON; keep the generic message.
      }
      setVesselFinderCreditsError(message);
    } finally {
      setIsLoadingVesselFinderCredits(false);
    }
  };

  useEffect(() => {
    if (isAdmin && vesselFinderStatus?.hasApiKey) {
      loadVesselFinderCredits();
    } else {
      setVesselFinderCredits(null);
      setVesselFinderCreditsError(null);
    }
  }, [isAdmin, vesselFinderStatus?.hasApiKey, vesselFinderStatus?.updatedAt]);

  const handleSaveVesselFinder = async () => {
    setIsSavingVesselFinder(true);
    try {
      const response = await apiRequest("/api/system/vessel-finder-settings", {
        method: "PUT",
        body: { apiKey: vesselFinderKey },
      });
      const data = await response.json();
      setVesselFinderStatus(data);
      setVesselFinderKey("");
      toast({ title: "Saved", description: "VesselFinder settings updated." });
    } catch (error: any) {
      toast({
        title: "Could not save",
        description: error.message || "Failed to save VesselFinder settings.",
        variant: "destructive",
      });
    } finally {
      setIsSavingVesselFinder(false);
    }
  };

  const handleSendTest = async () => {
    setIsSendingTest(true);
    try {
      await apiRequest("/api/email-settings/test", {
        method: "POST",
        body: { to: testAddress },
      });
      toast({
        title: "Test sent",
        description: `A message was sent to ${testAddress}.`,
      });
    } catch (error: any) {
      toast({
        title: "Test failed",
        description: error.message || "Could not send the test message.",
        variant: "destructive",
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  // ---- Per-document default Notes / Terms (CR) ----
  // Starting text loaded into a new document of the chosen type. The user can
  // edit or clear it per document, so nothing here is enforced.
  const DOCUMENT_DEFAULT_TYPES = [
    { value: "sales_quotation", label: "Sales Quotation" },
    { value: "sales_invoice", label: "Sales Invoice" },
    { value: "proforma_invoice", label: "Proforma Invoice" },
    { value: "credit_note", label: "Credit Note" },
    { value: "purchase_order", label: "Purchase Order" },
    { value: "purchase_invoice", label: "Purchase Invoice" },
  ];
  const [docDefaults, setDocDefaults] = useState<any[]>([]);
  const [docDefaultType, setDocDefaultType] = useState("purchase_order");
  const [docDefaultForm, setDocDefaultForm] = useState({ notes: "", termsAndConditions: "" });
  const [isSavingDocDefault, setIsSavingDocDefault] = useState(false);

  const loadDocDefaults = async () => {
    try {
      const response = await apiRequest("/api/document-defaults");
      setDocDefaults(await response.json());
    } catch {
      // Tab simply shows empty defaults; saving will surface any real error.
    }
  };

  useEffect(() => {
    if (isAdmin) loadDocDefaults();
  }, [isAdmin]);

  // Seed the editor whenever the type changes or the rows arrive, so switching
  // type always shows what is stored rather than the previous type's text.
  useEffect(() => {
    const row = docDefaults.find((d) => d.documentType === docDefaultType);
    setDocDefaultForm({
      notes: row?.notes || "",
      termsAndConditions: row?.termsAndConditions || "",
    });
  }, [docDefaultType, docDefaults]);

  const handleSaveDocDefault = async () => {
    setIsSavingDocDefault(true);
    try {
      await apiRequest(`/api/document-defaults/${docDefaultType}`, {
        method: "PUT",
        body: docDefaultForm,
      });
      await loadDocDefaults();
      toast({ title: "Saved", description: "Document defaults updated." });
    } catch (error: any) {
      toast({
        title: "Could not save",
        description: error.message || "Failed to save document defaults.",
        variant: "destructive",
      });
    } finally {
      setIsSavingDocDefault(false);
    }
  };

  const handleRebuildPreview = async () => {
    setIsPreviewing(true);
    setRebuildResult(null);
    try {
      const response = await apiRequest("/api/system/gl-rebuild/preview", { method: "POST" });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || "Failed to compute preview");
      }
      setRebuildPreview(await response.json());
    } catch (error: any) {
      toast({ title: "Preview failed", description: error.message, variant: "destructive" });
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleRebuildExecute = async () => {
    setIsRebuilding(true);
    try {
      const response = await apiRequest("/api/system/gl-rebuild/execute", {
        method: "POST",
        body: { confirm: "REBUILD LEDGER" },
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || "Rebuild failed");
      }
      const result = await response.json();
      setRebuildResult(result);
      setRebuildPreview(null);
      setRebuildConfirm("");
      toast({
        title: "Ledger rebuilt",
        description: `${result.postedRows} rows posted. Backups: ${result.backupTables.join(", ")}`,
      });
    } catch (error: any) {
      toast({ title: "Rebuild failed", description: error.message, variant: "destructive" });
    } finally {
      setIsRebuilding(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) {
      setLocation("/login");
    } else if (!hasAccess) {
      setLocation("/dashboard");
    }
  }, [isAuthenticated, hasAccess, setLocation]);

  const { data: company, isLoading } = useQuery<Company>({
    queryKey: ["/api/company"],
    enabled: isAuthenticated && user?.role === "admin",
  });

  const {
    data: backupStatus,
    isLoading: isLoadingBackup,
    refetch: refetchBackup,
    isRefetching: isRefetchingBackup,
  } = useQuery<BackupStatus>({
    queryKey: ["/api/system/backup-status"],
    enabled: isAuthenticated && user?.role === "admin",
    // The host writes this once a night; polling harder would tell us nothing.
    refetchInterval: 15 * 60 * 1000,
  });

  useEffect(() => {
    if (company) {
      console.log("company", company)
      setCompanyData({
        name: company.name || "",
        address: company.address || "",
        bankAccount: company.bankAccount || "",
        bankAccount2: company.bankAccount2 || "",
        phone: company.phone || "",
        email: company.email || "",
        website: company.website || "",
        vatNumber: company.vatNumber || "",
        financialYearStartDay: company.financialYearStartDay || 1,
        financialYearStartMonth: company.financialYearStartMonth || 1,
        financialYearEndDay: company.financialYearEndDay || 31,
        financialYearEndMonth: company.financialYearEndMonth || 12,
      });

      // ✅ show existing logo
      setLogoPreview(company.logo || null);
    }
  }, [company]);

  const updateCompanyMutation = useMutation({
    mutationFn: async (data: UpdateCompanyData) => {
      console.log("data", data);
      const formData = new FormData();

      formData.append("name", data.name);
      formData.append("email", data.email ?? "");
      formData.append("phone", data.phone ?? "");
      formData.append("address", data.address ?? "");
      formData.append("bankAccount", data.bankAccount ?? "");
      formData.append("bankAccount2", data.bankAccount2 ?? "");
      formData.append("website", data.website ?? "");
      formData.append("vatNumber", data.vatNumber ?? "");
      // Numbers have to be stringified explicitly: this is multipart, so every
      // value arrives at the server as a string regardless, and the four
      // financial-year fields were simply never appended at all.
      formData.append("financialYearStartDay", String(data.financialYearStartDay ?? 1));
      formData.append("financialYearStartMonth", String(data.financialYearStartMonth ?? 1));
      formData.append("financialYearEndDay", String(data.financialYearEndDay ?? 31));
      formData.append("financialYearEndMonth", String(data.financialYearEndMonth ?? 12));

      if (companyLogoFile) {
        formData.append("companyLogo", companyLogoFile); // ✅ fixed
      }

      const response = await fetch("/api/company", {
        method: "PUT",
        body: formData,
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Update failed");
      }

      return response.json();

    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/company"] });
      toast({
        title: "Company Settings Updated",
        description: "Company information has been updated successfully.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message || "Failed to update company settings",
        variant: "destructive",
      });
    },
  });

  if (!isAuthenticated || !hasAccess) {
    return null;
  }

  const handleCompanySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateCompanyMutation.mutate(companyData);
  };

  const handleCompanyChange = (field: keyof UpdateCompanyData, value: string | number) => {
    setCompanyData(prev => ({ ...prev, [field]: value }));
  };

  const [companyLogoFile, setCompanyLogoFile] = useState<File | null>(null);

  const [isBackupLoading, setIsBackupLoading] = useState(false);
  const [isExportLoading, setIsExportLoading] = useState(false);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [isHealthChecking, setIsHealthChecking] = useState(false);
  const [ftpHost, setFtpHost] = useState("");
  const [ftpUser, setFtpUser] = useState("");
  const [ftpPass, setFtpPass] = useState("");
  const [offsiteKey, setOffsiteKey] = useState("");
  const [restoreDatabase, setRestoreDatabase] = useState(true);
  const [restoreFiles, setRestoreFiles] = useState(true);
  const [offsiteFiles, setOffsiteFiles] = useState<{ name: string; bytes: number; modified: string | null }[] | null>(null);
  const [isListingOffsite, setIsListingOffsite] = useState(false);
  const [isOffsiteRestoring, setIsOffsiteRestoring] = useState(false);
  const [offsiteResult, setOffsiteResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreConfirm, setRestoreConfirm] = useState("");
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [healthData, setHealthData] = useState<any>(null);
  const [optimizeResult, setOptimizeResult] = useState<any>(null);

  const handleBackupDownload = async () => {
    setIsBackupLoading(true);
    try {
      const response = await fetch("/api/system/backup", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to download backup");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `aquanav_backup_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({ title: "Backup Downloaded", description: "System backup has been downloaded successfully." });
    } catch (error: any) {
      toast({ title: "Backup Failed", description: error.message || "Failed to download backup", variant: "destructive" });
    } finally {
      setIsBackupLoading(false);
    }
  };

  const handleDataExport = async () => {
    setIsExportLoading(true);
    try {
      const response = await fetch("/api/system/export", { credentials: "include" });
      if (!response.ok) throw new Error("Failed to export data");
      const data = await response.json();

      const csvContent: string[] = [];
      for (const [tableName, csv] of Object.entries(data.tables as Record<string, string>)) {
        csvContent.push(`\n=== TABLE: ${tableName} ===\n`);
        csvContent.push(csv);
      }
      const blob = new Blob([csvContent.join('\n')], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `aquanav_export_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({ title: "Data Exported", description: "All data has been exported as CSV." });
    } catch (error: any) {
      toast({ title: "Export Failed", description: error.message || "Failed to export data", variant: "destructive" });
    } finally {
      setIsExportLoading(false);
    }
  };

  const handleClearCache = () => {
    queryClient.clear();
    toast({ title: "Cache Cleared", description: "Application cache has been cleared. Data will be refreshed on next load." });
  };

  const handleOptimizeDatabase = async () => {
    setIsOptimizing(true);
    setOptimizeResult(null);
    try {
      const response = await apiRequest("/api/system/optimize", { method: "POST" });
      const result = await response.json();
      setOptimizeResult(result);
      toast({ title: "Database Optimized", description: `Optimization completed in ${result.duration}. ${result.details.tablesReindexed} tables reindexed.` });
    } catch (error: any) {
      toast({ title: "Optimization Failed", description: error.message || "Failed to optimize database", variant: "destructive" });
    } finally {
      setIsOptimizing(false);
    }
  };

  const handleListOffsite = async () => {
    setIsListingOffsite(true);
    setOffsiteFiles(null);
    setOffsiteResult(null);
    try {
      const response = await fetch("/api/system/restore-offsite/list", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ host: ftpHost, user: ftpUser, password: ftpPass }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not list backups");
      setOffsiteFiles(data.files ?? []);
      if ((data.files ?? []).length === 0) {
        toast({
          title: "No backups found",
          description: "Connected to the account, but it holds no backup archives.",
          variant: "destructive",
        });
      }
    } catch (error: any) {
      setOffsiteResult({ ok: false, message: error.message });
      toast({ title: "Could not reach the backup account", description: error.message, variant: "destructive" });
    } finally {
      setIsListingOffsite(false);
    }
  };

  const handleOffsiteRestore = async () => {
    const parts = [
      ...(restoreDatabase ? ["db"] : []),
      ...(restoreFiles ? ["uploads"] : []),
    ];
    setIsOffsiteRestoring(true);
    setOffsiteResult(null);
    try {
      const response = await fetch("/api/system/restore-offsite", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: ftpHost,
          user: ftpUser,
          password: ftpPass,
          identity: offsiteKey,
          parts,
          confirm: RESTORE_CONFIRMATION,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Restore failed");
      setOffsiteResult({
        ok: true,
        message:
          `${data.message}` +
          (data.filesRestored ? ` ${data.filesRestored.toLocaleString()} files restored.` : ""),
      });
      // Nothing held in memory survives: it all described the replaced data.
      setOffsiteKey("");
      setFtpPass("");
      queryClient.clear();
      toast({ title: "Restore complete", description: data.message });
    } catch (error: any) {
      setOffsiteResult({ ok: false, message: error.message || "Restore failed" });
      toast({ title: "Restore failed", description: error.message, variant: "destructive" });
    } finally {
      setIsOffsiteRestoring(false);
    }
  };

  const handleRestore = async () => {
    if (!restoreFile) return;
    setIsRestoring(true);
    setRestoreResult(null);
    try {
      const form = new FormData();
      form.append("dump", restoreFile);
      form.append("confirm", RESTORE_CONFIRMATION);
      const response = await fetch("/api/system/restore", {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Restore failed");
      setRestoreResult({ ok: true, message: data.message });
      setRestoreFile(null);
      setRestoreConfirm("");
      // Everything on screen came from the database that was just replaced.
      queryClient.clear();
      toast({ title: "Restore complete", description: data.message });
    } catch (error: any) {
      setRestoreResult({ ok: false, message: error.message || "Restore failed" });
      toast({
        title: "Restore failed",
        description: error.message || "Restore failed",
        variant: "destructive",
      });
    } finally {
      setIsRestoring(false);
    }
  };

  const handleHealthCheck = async () => {
    setIsHealthChecking(true);
    setHealthData(null);
    try {
      const response = await fetch("/api/system/health", { credentials: "include" });
      if (!response.ok) throw new Error("Health check failed");
      const data = await response.json();
      setHealthData(data);
      toast({ title: "Health Check Complete", description: `Database is ${data.status}. ${data.database.totalTables} tables, ${data.database.totalRows} total rows.` });
    } catch (error: any) {
      setHealthData({ status: "unhealthy", error: error.message });
      toast({ title: "Health Check Failed", description: error.message || "Failed to run health check", variant: "destructive" });
    } finally {
      setIsHealthChecking(false);
    }
  };


  const SUPPORTED_CURRENCIES = ["AED", "USD", "EUR", "GBP", "SAR", "INR", "PKR", "PHP", "BDT", "NPR", "LKR", "EGP", "JOD", "KWD", "BHD", "OMR", "QAR", "SGD"];

  const { data: exchangeRatesData = [], isLoading: isLoadingRates } = useQuery<ExchangeRate[]>({
    queryKey: ["/api/exchange-rates"],
    enabled: isAuthenticated && hasAccess,
  });

  const [showAddRate, setShowAddRate] = useState(false);
  const [editingRateId, setEditingRateId] = useState<number | null>(null);
  const [rateForm, setRateForm] = useState({ fromCurrency: "AED", toCurrency: "USD", rate: "", isActive: true });

  const createRateMutation = useMutation({
    mutationFn: async (data: typeof rateForm) => {
      const response = await apiRequest("/api/exchange-rates", { method: "POST", body: data });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/exchange-rates"] });
      setShowAddRate(false);
      setRateForm({ fromCurrency: "AED", toCurrency: "USD", rate: "", isActive: true });
      toast({ title: "Exchange Rate Added", description: "New currency conversion rate has been saved." });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message || "Failed to add exchange rate", variant: "destructive" });
    },
  });

  const updateRateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: typeof rateForm }) => {
      const response = await apiRequest(`/api/exchange-rates/${id}`, { method: "PUT", body: data });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/exchange-rates"] });
      setEditingRateId(null);
      setRateForm({ fromCurrency: "AED", toCurrency: "USD", rate: "", isActive: true });
      toast({ title: "Exchange Rate Updated", description: "Currency conversion rate has been updated." });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message || "Failed to update exchange rate", variant: "destructive" });
    },
  });

  const deleteRateMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await apiRequest(`/api/exchange-rates/${id}`, { method: "DELETE" });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/exchange-rates"] });
      toast({ title: "Exchange Rate Deleted", description: "Currency conversion rate has been removed." });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message || "Failed to delete exchange rate", variant: "destructive" });
    },
  });

  const handleStartEdit = (rate: ExchangeRate) => {
    setEditingRateId(rate.id);
    setRateForm({
      fromCurrency: rate.fromCurrency,
      toCurrency: rate.toCurrency,
      rate: String(rate.rate),
      isActive: rate.isActive,
    });
  };

  const handleCancelEdit = () => {
    setEditingRateId(null);
    setRateForm({ fromCurrency: "AED", toCurrency: "USD", rate: "", isActive: true });
  };

  const handleSaveRate = () => {
    if (!rateForm.rate || parseFloat(rateForm.rate) <= 0) {
      toast({ title: "Invalid Rate", description: "Please enter a valid positive exchange rate.", variant: "destructive" });
      return;
    }
    if (rateForm.fromCurrency === rateForm.toCurrency) {
      toast({ title: "Invalid Currencies", description: "From and To currencies must be different.", variant: "destructive" });
      return;
    }
    if (editingRateId) {
      updateRateMutation.mutate({ id: editingRateId, data: rateForm });
    } else {
      createRateMutation.mutate(rateForm);
    }
  };


  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">System Settings</h1>
          <p className="text-slate-600 dark:text-slate-400">Configure system preferences and company information</p>
        </div>
        <div className="flex items-center space-x-2">
          <Settings className="h-5 w-5 text-slate-400" />
          <span className="text-sm text-slate-600 dark:text-slate-400">Administrator Panel</span>
        </div>
      </div>

      <Tabs defaultValue={isFinance && !isAdmin ? "currency" : "company"} className="space-y-6">
        <TabsList className={`grid w-full ${isAdmin ? 'grid-cols-5' : 'grid-cols-1'}`}>
          {isAdmin && <TabsTrigger value="company">Company</TabsTrigger>}
          <TabsTrigger value="currency">Currency Rates</TabsTrigger>
          {isAdmin && <TabsTrigger value="documents">Documents Default</TabsTrigger>}
          {isAdmin && <TabsTrigger value="email">Email</TabsTrigger>}
          {isAdmin && <TabsTrigger value="system">System</TabsTrigger>}
        </TabsList>

        <TabsContent value="company">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <Building className="h-5 w-5 mr-2" />
                Company Information
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="text-center py-8">
                  <p className="text-slate-500 dark:text-slate-400">Loading company information...</p>
                </div>
              ) : (
                <form onSubmit={handleCompanySubmit} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <Label htmlFor="companyName">Company Name *</Label>
                      <Input
                        id="companyName"
                        value={companyData.name}
                        onChange={(e) => handleCompanyChange("name", e.target.value)}
                        placeholder="Your Company Name"
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="companyWebsite">Website</Label>
                      <Input
                        id="companyWebsite"
                        value={companyData.website}
                        onChange={(e) => handleCompanyChange("website", e.target.value)}
                        placeholder="https://www.yourcompany.com"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <Label htmlFor="companyTrn">TRN</Label>
                      <Input
                        id="companyTrn"
                        value={companyData.vatNumber ?? ""}
                        onChange={(e) => handleCompanyChange("vatNumber", e.target.value)}
                        placeholder="100000000000003"
                        data-testid="input-company-trn"
                      />
                      <p className="text-xs text-slate-500">
                        Tax Registration Number. Printed on tax invoices and tax
                        credit notes, which UAE VAT requires it on. Leave blank
                        if the company is not VAT-registered and it stays off
                        the document entirely.
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <Label htmlFor="companyLogo">Company Logo</Label>
                      <Input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          setCompanyLogoFile(file);

                          if (file) {
                            // ✅ show selected image immediately
                            const previewUrl = URL.createObjectURL(file);
                            setLogoPreview(previewUrl);
                          } else {
                            // 🔁 revert to original logo
                            setLogoPreview(company?.logo || null);
                          }
                        }}
                      />
                    </div>
                    <div className="space-y-2">
                      {logoPreview && (
                        <img
                          src={logoPreview}
                          alt="Company Logo Preview"
                          className="h-20 object-contain mt-2 border rounded"
                        />
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <Label htmlFor="companyAddress">Address</Label>
                      <Textarea
                        id="companyAddress"
                        value={companyData.address}
                        onChange={(e) => handleCompanyChange("address", e.target.value)}
                        placeholder="Company address..."
                        rows={3}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="bankAccount">Bank Account 1</Label>
                      <div className="mt-1 border border-input rounded-md overflow-hidden">
                        <ReactQuill
                          theme="snow"
                          value={companyData.bankAccount || ""}
                          onChange={(value) => handleCompanyChange("bankAccount", value)}
                          placeholder="Bank account details"
                          modules={{
                            toolbar: [
                              ['bold', 'italic', 'underline', 'strike'],
                              [{ 'list': 'ordered' }, { 'list': 'bullet' }],
                              ['clean']
                            ],
                          }}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="bankAccount2">Bank Account 2</Label>
                      <div className="mt-1 border border-input rounded-md overflow-hidden">
                        <ReactQuill
                          theme="snow"
                          value={companyData.bankAccount2 || ""}
                          onChange={(value) => handleCompanyChange("bankAccount2", value)}
                          placeholder="Additional bank account details"
                          modules={{
                            toolbar: [
                              ['bold', 'italic', 'underline', 'strike'],
                              [{ 'list': 'ordered' }, { 'list': 'bullet' }],
                              ['clean']
                            ],
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <Label htmlFor="companyPhone">Phone</Label>
                      <Input
                        id="companyPhone"
                        value={companyData.phone}
                        onChange={(e) => handleCompanyChange("phone", e.target.value)}
                        placeholder="+1-555-0123"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="companyEmail">Email</Label>
                      <Input
                        id="companyEmail"
                        type="email"
                        value={companyData.email}
                        onChange={(e) => handleCompanyChange("email", e.target.value)}
                        placeholder="info@yourcompany.com"
                      />
                    </div>
                  </div>

                  <Separator className="my-6" />

                  <div className="space-y-4">
                    <h3 className="text-lg font-medium">Financial Year Settings</h3>
                    <p className="text-sm text-muted-foreground">Configure your organization's financial year period.</p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-4 p-4 border rounded-lg">
                        <h4 className="font-medium text-sm">Financial Year Start</h4>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <Label htmlFor="fyStartDay">Day</Label>
                            <select
                              id="fyStartDay"
                              value={companyData.financialYearStartDay || 1}
                              onChange={(e) => handleCompanyChange("financialYearStartDay", parseInt(e.target.value))}
                              className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm"
                            >
                              {Array.from({ length: 31 }, (_, i) => (
                                <option key={i + 1} value={i + 1}>{i + 1}</option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="fyStartMonth">Month</Label>
                            <select
                              id="fyStartMonth"
                              value={companyData.financialYearStartMonth || 1}
                              onChange={(e) => handleCompanyChange("financialYearStartMonth", parseInt(e.target.value))}
                              className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm"
                            >
                              <option value={1}>January</option>
                              <option value={2}>February</option>
                              <option value={3}>March</option>
                              <option value={4}>April</option>
                              <option value={5}>May</option>
                              <option value={6}>June</option>
                              <option value={7}>July</option>
                              <option value={8}>August</option>
                              <option value={9}>September</option>
                              <option value={10}>October</option>
                              <option value={11}>November</option>
                              <option value={12}>December</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-4 p-4 border rounded-lg">
                        <h4 className="font-medium text-sm">Financial Year End</h4>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <Label htmlFor="fyEndDay">Day</Label>
                            <select
                              id="fyEndDay"
                              value={companyData.financialYearEndDay || 31}
                              onChange={(e) => handleCompanyChange("financialYearEndDay", parseInt(e.target.value))}
                              className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm"
                            >
                              {Array.from({ length: 31 }, (_, i) => (
                                <option key={i + 1} value={i + 1}>{i + 1}</option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="fyEndMonth">Month</Label>
                            <select
                              id="fyEndMonth"
                              value={companyData.financialYearEndMonth || 12}
                              onChange={(e) => handleCompanyChange("financialYearEndMonth", parseInt(e.target.value))}
                              className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm"
                            >
                              <option value={1}>January</option>
                              <option value={2}>February</option>
                              <option value={3}>March</option>
                              <option value={4}>April</option>
                              <option value={5}>May</option>
                              <option value={6}>June</option>
                              <option value={7}>July</option>
                              <option value={8}>August</option>
                              <option value={9}>September</option>
                              <option value={10}>October</option>
                              <option value={11}>November</option>
                              <option value={12}>December</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end space-x-2 pt-6">
                    <Button type="button" variant="outline">
                      Cancel
                    </Button>
                    <Button type="submit" disabled={updateCompanyMutation.isPending}>
                      {updateCompanyMutation.isPending ? "Updating..." : "Update Company Info"}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="currency">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center">
                  <DollarSign className="h-5 w-5 mr-2" />
                  Currency Exchange Rates
                </CardTitle>
                <Button onClick={() => { setShowAddRate(true); setEditingRateId(null); setRateForm({ fromCurrency: "AED", toCurrency: "USD", rate: "", isActive: true }); }} size="sm">
                  <Plus className="h-4 w-4 mr-2" />
                  Add Rate
                </Button>
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Manually configure conversion rates between AED and other currencies. Base currency is AED.
              </p>
            </CardHeader>
            <CardContent>
              {(showAddRate || editingRateId) && (
                <div className="mb-6 p-4 border rounded-lg bg-slate-50 dark:bg-slate-900 space-y-4">
                  <h4 className="font-medium text-slate-900 dark:text-slate-100">
                    {editingRateId ? "Edit Exchange Rate" : "Add New Exchange Rate"}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                    <div className="space-y-2">
                      <Label htmlFor="fromCurrency">From Currency</Label>
                      <select
                        id="fromCurrency"
                        value={rateForm.fromCurrency}
                        onChange={(e) => setRateForm(prev => ({ ...prev, fromCurrency: e.target.value }))}
                        className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm"
                      >
                        {SUPPORTED_CURRENCIES.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="toCurrency">To Currency</Label>
                      <select
                        id="toCurrency"
                        value={rateForm.toCurrency}
                        onChange={(e) => setRateForm(prev => ({ ...prev, toCurrency: e.target.value }))}
                        className="w-full h-10 px-3 rounded-md border border-input bg-background text-sm"
                      >
                        {SUPPORTED_CURRENCIES.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="rateValue">Rate (1 {rateForm.fromCurrency} = ? {rateForm.toCurrency})</Label>
                      <Input
                        id="rateValue"
                        type="number"
                        step="0.00000001"
                        min="0"
                        value={rateForm.rate}
                        onChange={(e) => setRateForm(prev => ({ ...prev, rate: e.target.value }))}
                        placeholder="e.g. 0.27229"
                      />
                    </div>
                    <div className="flex space-x-2">
                      <Button onClick={handleSaveRate} disabled={createRateMutation.isPending || updateRateMutation.isPending} className="flex-1">
                        {(createRateMutation.isPending || updateRateMutation.isPending) ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4 mr-2" />
                        )}
                        Save
                      </Button>
                      <Button variant="outline" onClick={() => { setShowAddRate(false); handleCancelEdit(); }}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Switch
                      checked={rateForm.isActive}
                      onCheckedChange={(checked) => setRateForm(prev => ({ ...prev, isActive: checked }))}
                    />
                    <Label className="text-sm">Active</Label>
                  </div>
                </div>
              )}

              {isLoadingRates ? (
                <div className="text-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin mx-auto text-slate-400" />
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">Loading exchange rates...</p>
                </div>
              ) : exchangeRatesData.length === 0 ? (
                <div className="text-center py-12 border rounded-lg bg-slate-50 dark:bg-slate-900">
                  <DollarSign className="h-12 w-12 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
                  <h3 className="text-lg font-medium text-slate-600 dark:text-slate-400">No Exchange Rates Configured</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Click "Add Rate" to set up your first currency conversion rate.</p>
                </div>
              ) : (
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full">
                    <thead className="bg-slate-50 dark:bg-slate-900">
                      <tr>
                        <th className="text-left p-3 font-medium text-sm text-slate-600 dark:text-slate-400">From</th>
                        <th className="text-left p-3 font-medium text-sm text-slate-600 dark:text-slate-400">To</th>
                        <th className="text-right p-3 font-medium text-sm text-slate-600 dark:text-slate-400">Rate</th>
                        <th className="text-center p-3 font-medium text-sm text-slate-600 dark:text-slate-400">Status</th>
                        <th className="text-right p-3 font-medium text-sm text-slate-600 dark:text-slate-400">Last Updated</th>
                        <th className="text-right p-3 font-medium text-sm text-slate-600 dark:text-slate-400">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {exchangeRatesData.map((rate, idx) => (
                        <tr key={rate.id} className={idx % 2 === 0 ? 'bg-white dark:bg-slate-950' : 'bg-slate-50 dark:bg-slate-900'}>
                          <td className="p-3">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                              {rate.fromCurrency}
                            </span>
                          </td>
                          <td className="p-3">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">
                              {rate.toCurrency}
                            </span>
                          </td>
                          <td className="p-3 text-right font-mono text-sm text-slate-900 dark:text-slate-100">
                            1 {rate.fromCurrency} = {parseFloat(String(rate.rate)).toFixed(8)} {rate.toCurrency}
                          </td>
                          <td className="p-3 text-center">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${rate.isActive
                              ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
                              : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
                              }`}>
                              {rate.isActive ? "Active" : "Inactive"}
                            </span>
                          </td>
                          <td className="p-3 text-right text-sm text-slate-500 dark:text-slate-400">
                            {rate.updatedAt ? formatDisplayDate(rate.updatedAt) : "-"}
                          </td>
                          <td className="p-3 text-right">
                            <div className="flex justify-end space-x-1">
                              <Button variant="ghost" size="sm" onClick={() => handleStartEdit(rate)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => deleteRateMutation.mutate(rate.id)} disabled={deleteRateMutation.isPending}
                                className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950">
                                <Trash className="h-4 w-4" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="mt-4 p-3 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg">
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  <strong>Note:</strong> These exchange rates are manually configured and will be used across the system for currency conversions.
                  Make sure to keep them updated regularly. Rates are expressed as: 1 unit of source currency = X units of target currency.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="system">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <CardTitle className="flex items-center">
                      <Database className="h-5 w-5 mr-2" />
                      Offsite Backup
                    </CardTitle>
                    <CardDescription>
                      Encrypted copies sent to the backup server. Each run replaces the previous copy.
                    </CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => refetchBackup()}
                    disabled={isLoadingBackup || isRefetchingBackup}
                  >
                    {isRefetchingBackup ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {isLoadingBackup ? (
                  <div className="flex items-center text-sm text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Checking backup status...
                  </div>
                ) : !backupStatus?.configured ? (
                  <div className="flex items-start p-4 border rounded-lg">
                    <AlertTriangle className="h-5 w-5 mr-3 mt-0.5 text-amber-500 shrink-0" />
                    <div className="text-sm">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        No backup job on this server
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        Nothing has reported a backup here. Expected on a development machine;
                        on the live server it means the scheduled job is not installed.
                      </p>
                    </div>
                  </div>
                ) : backupStatus.error ? (
                  <div className="flex items-start p-4 border rounded-lg">
                    <XCircle className="h-5 w-5 mr-3 mt-0.5 text-red-500 shrink-0" />
                    <div className="text-sm">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        Backup status unreadable
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">{backupStatus.error}</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {backupStatus.jobs.map((job) => {
                      const failed = !job.ok;
                      const warn = job.ok && job.stale;
                      return (
                        <div
                          key={job.job}
                          className="flex items-start justify-between gap-4 p-4 border rounded-lg"
                        >
                          <div className="flex items-start min-w-0">
                            {failed ? (
                              <XCircle className="h-5 w-5 mr-3 mt-0.5 text-red-500 shrink-0" />
                            ) : warn ? (
                              <AlertTriangle className="h-5 w-5 mr-3 mt-0.5 text-amber-500 shrink-0" />
                            ) : (
                              <CheckCircle className="h-5 w-5 mr-3 mt-0.5 text-green-600 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 dark:text-slate-100">
                                {BACKUP_JOB_LABELS[job.job] ?? job.job}
                              </p>
                              <p className="text-sm text-slate-500 dark:text-slate-400">
                                {job.finishedAt
                                  ? `${formatDisplayDate(job.finishedAt)} · ${formatAge(job.ageHours)} · ${formatBytes(job.bytes)}`
                                  : "Never completed"}
                              </p>
                              {job.message && (
                                <p className="text-sm text-red-600 dark:text-red-400 break-words">
                                  {job.message}
                                </p>
                              )}
                            </div>
                          </div>
                          <Badge
                            variant={failed ? "destructive" : warn ? "secondary" : "default"}
                            className="shrink-0"
                          >
                            {failed ? "Failed" : warn ? "Overdue" : "Healthy"}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-red-200 dark:border-red-900">
              <CardHeader>
                <CardTitle className="flex items-center">
                  <AlertTriangle className="h-5 w-5 mr-2 text-red-500" />
                  Restore From Offsite Backup
                </CardTitle>
                <CardDescription>
                  Brings back the database and the uploaded files from the backup server.
                  The server fetches them itself, so nothing large is uploaded from here.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 border border-red-200 dark:border-red-900 rounded-lg bg-red-50 dark:bg-red-950/30 text-sm space-y-2">
                  <p className="font-medium text-red-900 dark:text-red-200">Before you restore</p>
                  <ul className="list-disc pl-5 space-y-1 text-red-800 dark:text-red-300">
                    <li>Everything entered since last night's backup will be gone.</li>
                    <li>The current database and files are copied aside first, so an administrator with server access can undo this.</li>
                    <li>Restore both halves together — a database newer than the files shows broken images.</li>
                    <li>The details below are used once and never saved.</li>
                  </ul>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="ftp-host">Backup server host</Label>
                    <Input id="ftp-host" value={ftpHost} disabled={isOffsiteRestoring}
                      onChange={(e) => setFtpHost(e.target.value)} placeholder="147.93.17.154" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ftp-user">Username</Label>
                    <Input id="ftp-user" value={ftpUser} disabled={isOffsiteRestoring}
                      onChange={(e) => setFtpUser(e.target.value)} autoComplete="off" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ftp-pass">Password</Label>
                    <Input id="ftp-pass" type="password" value={ftpPass} disabled={isOffsiteRestoring}
                      onChange={(e) => setFtpPass(e.target.value)} autoComplete="off" />
                  </div>
                </div>

                <div>
                  <Button variant="outline" onClick={handleListOffsite}
                    disabled={isListingOffsite || isOffsiteRestoring || !ftpHost || !ftpUser || !ftpPass}>
                    {isListingOffsite ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                    Check available backups
                  </Button>
                </div>

                {offsiteFiles && offsiteFiles.length > 0 && (
                  <div className="border rounded-lg divide-y">
                    {offsiteFiles.map((f) => (
                      <div key={f.name} className="flex items-center justify-between p-3 text-sm">
                        <span className="font-mono">{f.name}</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {formatBytes(f.bytes)}{f.modified ? ` · ${f.modified}` : ""}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-3">
                  <Label>What to restore</Label>
                  <div className="flex items-center justify-between p-3 border rounded-lg">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">Whole database</p>
                      <p className="text-sm text-slate-500 dark:text-slate-400">Every table — projects, invoices, employees, payroll, settings, users</p>
                    </div>
                    <Switch checked={restoreDatabase} disabled={isOffsiteRestoring}
                      onCheckedChange={setRestoreDatabase} />
                  </div>
                  <div className="flex items-center justify-between p-3 border rounded-lg">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">All uploaded files</p>
                      <p className="text-sm text-slate-500 dark:text-slate-400">Every uploaded file — photo groups, employee and supplier documents, report images</p>
                    </div>
                    <Switch checked={restoreFiles} disabled={isOffsiteRestoring}
                      onCheckedChange={setRestoreFiles} />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="offsite-key">Backup key (private)</Label>
                  <Textarea id="offsite-key" value={offsiteKey} disabled={isOffsiteRestoring}
                    onChange={(e) => setOffsiteKey(e.target.value)} rows={3}
                    className="font-mono text-xs"
                    placeholder="AGE-SECRET-KEY-1..." />
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    The key the backups were encrypted with. Used for this restore only and never stored.
                  </p>
                </div>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" className="w-full"
                      disabled={
                        isOffsiteRestoring || !ftpHost || !ftpUser || !ftpPass ||
                        !offsiteKey.trim() || (!restoreDatabase && !restoreFiles)
                      }>
                      {isOffsiteRestoring ? (
                        <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Restoring — this can take several minutes</>
                      ) : (
                        <><AlertTriangle className="h-4 w-4 mr-2" />Restore From Offsite Backup</>
                      )}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Replace all data?</AlertDialogTitle>
                      <AlertDialogDescription>
                        {restoreDatabase && restoreFiles
                          ? "The database and every uploaded file"
                          : restoreDatabase
                            ? "The database"
                            : "Every uploaded file"}{" "}
                        will be replaced by the contents of last night's backup. Anything
                        entered since then will be lost. The current data is copied aside
                        on the server first.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={handleOffsiteRestore} className="bg-red-600 hover:bg-red-700">
                        Replace All Data
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {offsiteResult && (
                  <div className="flex items-start p-4 border rounded-lg">
                    {offsiteResult.ok
                      ? <CheckCircle className="h-5 w-5 mr-3 mt-0.5 text-green-600 shrink-0" />
                      : <XCircle className="h-5 w-5 mr-3 mt-0.5 text-red-500 shrink-0" />}
                    <p className="text-sm text-slate-700 dark:text-slate-300 break-words">{offsiteResult.message}</p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-red-200 dark:border-red-900">
              <CardHeader>
                <CardTitle className="flex items-center">
                  <AlertTriangle className="h-5 w-5 mr-2 text-red-500" />
                  Restore Database From a File
                </CardTitle>
                <CardDescription>
                  For a backup you already hold locally. Database only — use the offsite
                  restore above to bring back uploaded files too.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 border border-red-200 dark:border-red-900 rounded-lg bg-red-50 dark:bg-red-950/30 text-sm space-y-2">
                  <p className="font-medium text-red-900 dark:text-red-200">Before you restore</p>
                  <ul className="list-disc pl-5 space-y-1 text-red-800 dark:text-red-300">
                    <li>Everything entered since that backup was taken will be gone.</li>
                    <li>A safety copy of the current data is saved first, so this can be undone by an administrator with server access.</li>
                    <li>Everyone will be signed out and should stay out until it finishes.</li>
                    <li>
                      Upload the <strong>.dump</strong> file from inside the backup, not the
                      encrypted <strong>.age</strong> file. Decrypt it first with your backup key.
                    </li>
                  </ul>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="restore-file">Backup file (.dump)</Label>
                  <Input
                    id="restore-file"
                    type="file"
                    accept=".dump"
                    disabled={isRestoring}
                    onChange={(e) => {
                      setRestoreFile(e.target.files?.[0] ?? null);
                      setRestoreResult(null);
                    }}
                  />
                  {restoreFile && (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      {restoreFile.name} · {formatBytes(restoreFile.size)}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="restore-confirm">
                    Type <span className="font-mono">{RESTORE_CONFIRMATION}</span> to enable the button
                  </Label>
                  <Input
                    id="restore-confirm"
                    value={restoreConfirm}
                    disabled={isRestoring}
                    onChange={(e) => setRestoreConfirm(e.target.value)}
                    placeholder={RESTORE_CONFIRMATION}
                  />
                </div>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="destructive"
                      className="w-full"
                      disabled={
                        isRestoring ||
                        !restoreFile ||
                        restoreConfirm !== RESTORE_CONFIRMATION
                      }
                    >
                      {isRestoring ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Restoring — do not close this page
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-4 w-4 mr-2" />
                          Restore From This Backup
                        </>
                      )}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Replace all data?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Every project, invoice, employee record and document in this system
                        will be replaced by the contents of {restoreFile?.name}. Anything
                        entered since that backup was taken will be lost. A safety copy of
                        the current data is saved on the server first.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleRestore}
                        className="bg-red-600 hover:bg-red-700"
                      >
                        Replace All Data
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {restoreResult && (
                  <div className="flex items-start p-4 border rounded-lg">
                    {restoreResult.ok ? (
                      <CheckCircle className="h-5 w-5 mr-3 mt-0.5 text-green-600 shrink-0" />
                    ) : (
                      <XCircle className="h-5 w-5 mr-3 mt-0.5 text-red-500 shrink-0" />
                    )}
                    <p className="text-sm text-slate-700 dark:text-slate-300 break-words">
                      {restoreResult.message}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Download className="h-5 w-5 mr-2" />
                  Data Management
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 border rounded-lg space-y-3">
                    <h4 className="font-medium text-slate-900 dark:text-slate-100">Download System Backup</h4>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Download a complete JSON backup of all database tables and records.
                    </p>
                    <Button variant="outline" onClick={handleBackupDownload} disabled={isBackupLoading} className="w-full">
                      {isBackupLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                      {isBackupLoading ? "Preparing Backup..." : "Download Backup (JSON)"}
                    </Button>
                  </div>
                  <div className="p-4 border rounded-lg space-y-3">
                    <h4 className="font-medium text-slate-900 dark:text-slate-100">Export All Data</h4>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Export all data tables in CSV format for use in spreadsheet applications.
                    </p>
                    <Button variant="outline" onClick={handleDataExport} disabled={isExportLoading} className="w-full">
                      {isExportLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                      {isExportLoading ? "Preparing Export..." : "Export All Data (CSV)"}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Database className="h-5 w-5 mr-2" />
                  Maintenance
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 border rounded-lg space-y-3">
                    <h4 className="font-medium text-slate-900 dark:text-slate-100">Clear Cache</h4>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Clear application cache to force fresh data loads on all pages.
                    </p>
                    <Button variant="outline" onClick={handleClearCache} className="w-full">
                      <Trash2 className="h-4 w-4 mr-2" />
                      Clear Cache
                    </Button>
                  </div>
                  <div className="p-4 border rounded-lg space-y-3">
                    <h4 className="font-medium text-slate-900 dark:text-slate-100">Optimize Database</h4>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Run VACUUM ANALYZE and reindex tables to improve performance.
                    </p>
                    <Button variant="outline" onClick={handleOptimizeDatabase} disabled={isOptimizing} className="w-full">
                      {isOptimizing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                      {isOptimizing ? "Optimizing..." : "Optimize Database"}
                    </Button>
                  </div>
                  <div className="p-4 border rounded-lg space-y-3">
                    <h4 className="font-medium text-slate-900 dark:text-slate-100">System Health Check</h4>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Check database connectivity, table stats, and overall system health.
                    </p>
                    <Button variant="outline" onClick={handleHealthCheck} disabled={isHealthChecking} className="w-full">
                      {isHealthChecking ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Activity className="h-4 w-4 mr-2" />}
                      {isHealthChecking ? "Checking..." : "Run Health Check"}
                    </Button>
                  </div>
                </div>

                {optimizeResult && (
                  <div className="mt-6 p-4 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg">
                    <div className="flex items-center mb-3">
                      <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400 mr-2" />
                      <h4 className="font-medium text-green-900 dark:text-green-100">Database Optimization Results</h4>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                      <div>
                        <span className="text-green-700 dark:text-green-300 block">Duration</span>
                        <span className="font-medium text-green-900 dark:text-green-100">{optimizeResult.duration}</span>
                      </div>
                      <div>
                        <span className="text-green-700 dark:text-green-300 block">Tables Reindexed</span>
                        <span className="font-medium text-green-900 dark:text-green-100">{optimizeResult.details?.tablesReindexed} / {optimizeResult.details?.totalTables}</span>
                      </div>
                      <div>
                        <span className="text-green-700 dark:text-green-300 block">Dead Rows Before</span>
                        <span className="font-medium text-green-900 dark:text-green-100">{optimizeResult.details?.deadTuplesBefore?.toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="text-green-700 dark:text-green-300 block">Dead Rows After</span>
                        <span className="font-medium text-green-900 dark:text-green-100">{optimizeResult.details?.deadTuplesAfter?.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Hidden from Settings at the client's request. The card and its
                handlers stay so it can be shown again by flipping
                SHOW_LEDGER_REBUILD; the /api/system/gl-rebuild endpoints are
                unchanged and still admin-only. */}
            {/* ---- Ledger rebuild (Phase 11) — destructive, admin only ---- */}
            {SHOW_LEDGER_REBUILD && (
            <Card className="border-destructive/40">
              <CardHeader>
                <CardTitle className="flex items-center">
                  <AlertTriangle className="h-5 w-5 mr-2 text-destructive" />
                  Rebuild General Ledger
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Deletes the general ledger and re-posts it from the sales invoices,
                  purchase invoices, payments and credit notes that currently exist, so it
                  reflects the current posting rules. If the chart of accounts has drifted
                  from the planned list it is replaced first. Cancelled and draft documents
                  are not posted. The payroll sub-ledger is cleared. Everything touched is
                  backed up to timestamped tables first.
                </p>

                <Button variant="outline" onClick={handleRebuildPreview} disabled={isPreviewing}>
                  {isPreviewing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Activity className="h-4 w-4 mr-2" />}
                  {isPreviewing ? "Calculating..." : "Preview Changes"}
                </Button>

                {rebuildPreview && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                      <div className="p-3 border rounded-lg">
                        <span className="block text-slate-500">Rows now</span>
                        <span className="font-medium">{rebuildPreview.current.rows}</span>
                      </div>
                      <div className="p-3 border rounded-lg">
                        <span className="block text-slate-500">Rows after</span>
                        <span className="font-medium">{rebuildPreview.rebuilt.rows}</span>
                      </div>
                      <div className="p-3 border rounded-lg">
                        <span className="block text-slate-500">Total after</span>
                        <span className="font-medium">{Number(rebuildPreview.rebuilt.debit).toLocaleString(undefined,{minimumFractionDigits:2})}</span>
                      </div>
                      <div className="p-3 border rounded-lg">
                        <span className="block text-slate-500">Balanced</span>
                        <span className={rebuildPreview.rebuilt.balanced ? "font-medium text-green-600" : "font-medium text-destructive"}>
                          {rebuildPreview.rebuilt.balanced ? "Yes" : "No"}
                        </span>
                      </div>
                    </div>

                    {!rebuildPreview.chart.ok && (
                      <div className="p-3 border border-amber-300 bg-amber-50 dark:bg-amber-950 rounded-lg text-sm">
                        <p className="font-medium text-amber-900 dark:text-amber-100">
                          Chart of accounts will be replaced with the planned list
                        </p>
                        <p className="text-amber-800 dark:text-amber-200">
                          {rebuildPreview.chart.missing.length} missing, {rebuildPreview.chart.renamed.length} renamed,
                          {" "}{rebuildPreview.chart.unexpected.length} not in the planned list
                        </p>
                      </div>
                    )}

                    <div className="border rounded-lg overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50 dark:bg-slate-900">
                          <tr>
                            <th className="text-left p-2">Account</th>
                            <th className="text-right p-2">Now</th>
                            <th className="text-right p-2">After</th>
                            <th className="text-right p-2">Change</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rebuildPreview.accounts.map((a: any) => (
                            <tr key={a.accountName} className="border-t">
                              <td className="p-2">{a.accountName}</td>
                              <td className="p-2 text-right font-mono">{Number(a.currentNet).toLocaleString(undefined,{minimumFractionDigits:2})}</td>
                              <td className="p-2 text-right font-mono">{Number(a.rebuiltNet).toLocaleString(undefined,{minimumFractionDigits:2})}</td>
                              <td className={`p-2 text-right font-mono ${Math.abs(a.delta) > 0.005 ? "text-amber-600 font-medium" : "text-slate-400"}`}>
                                {Number(a.delta).toLocaleString(undefined,{minimumFractionDigits:2})}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <p className="text-xs text-slate-500">
                      Skipping {rebuildPreview.skipped.cancelledSales} cancelled sales and
                      {" "}{rebuildPreview.skipped.cancelledPurchase} cancelled purchase invoices.
                    </p>

                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="destructive" disabled={!rebuildPreview.rebuilt.balanced || isRebuilding}>
                          {isRebuilding ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <AlertTriangle className="h-4 w-4 mr-2" />}
                          {isRebuilding ? "Rebuilding..." : "Rebuild Ledger"}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Rebuild the general ledger?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This deletes all {rebuildPreview.current.rows} ledger rows and the payroll
                            sub-ledger, then posts {rebuildPreview.rebuilt.rows} rows from the current
                            documents. Backups are taken first, but this cannot be undone from the app.
                            Type REBUILD LEDGER below to confirm.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <Input
                          value={rebuildConfirm}
                          onChange={(e) => setRebuildConfirm(e.target.value)}
                          placeholder="REBUILD LEDGER"
                        />
                        <AlertDialogFooter>
                          <AlertDialogCancel onClick={() => setRebuildConfirm("")}>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={handleRebuildExecute}
                            disabled={rebuildConfirm !== "REBUILD LEDGER"}
                          >
                            Rebuild Ledger
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                )}

                {rebuildResult && (
                  <div className="p-4 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-lg text-sm space-y-1">
                    <div className="flex items-center mb-2">
                      <CheckCircle className="h-5 w-5 text-green-600 mr-2" />
                      <span className="font-medium text-green-900 dark:text-green-100">Ledger rebuilt</span>
                    </div>
                    <p className="text-green-800 dark:text-green-200">
                      Removed {rebuildResult.deletedGl} ledger rows and {rebuildResult.deletedPayroll} payroll entries;
                      posted {rebuildResult.postedRows} rows totalling{" "}
                      {Number(rebuildResult.totalDebit).toLocaleString(undefined,{minimumFractionDigits:2})}.
                    </p>
                    {rebuildResult.chartRepaired && (
                      <p className="text-green-800 dark:text-green-200">
                        Chart of accounts replaced: {rebuildResult.chartRepaired.removed} removed,
                        {" "}{rebuildResult.chartRepaired.inserted} inserted.
                      </p>
                    )}
                    <p className="text-green-700 dark:text-green-300 text-xs">
                      Backups: {rebuildResult.backupTables.join(", ")}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
            )}


            {healthData && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center">
                    {healthData.status === "healthy" ? (
                      <CheckCircle className="h-5 w-5 mr-2 text-green-600" />
                    ) : (
                      <XCircle className="h-5 w-5 mr-2 text-red-600" />
                    )}
                    System Health Report
                    <span className={`ml-3 px-2 py-0.5 text-xs rounded-full ${
                      healthData.status === "healthy" 
                        ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200" 
                        : "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200"
                    }`}>
                      {healthData.status?.toUpperCase()}
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {healthData.status === "unhealthy" ? (
                    <div className="flex items-center text-red-600 dark:text-red-400">
                      <AlertTriangle className="h-5 w-5 mr-2" />
                      <span>{healthData.error || "Database connection failed"}</span>
                    </div>
                  ) : (
                    <div className="space-y-6">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div className="p-3 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg text-center">
                          <div className="text-2xl font-bold text-blue-700 dark:text-blue-300">{healthData.database?.latency}</div>
                          <div className="text-xs text-blue-600 dark:text-blue-400">DB Latency</div>
                        </div>
                        <div className="p-3 bg-purple-50 dark:bg-purple-950 border border-purple-200 dark:border-purple-800 rounded-lg text-center">
                          <div className="text-2xl font-bold text-purple-700 dark:text-purple-300">{healthData.database?.size}</div>
                          <div className="text-xs text-purple-600 dark:text-purple-400">Database Size</div>
                        </div>
                        <div className="p-3 bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 rounded-lg text-center">
                          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{healthData.database?.totalTables}</div>
                          <div className="text-xs text-emerald-600 dark:text-emerald-400">Total Tables</div>
                        </div>
                        <div className="p-3 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg text-center">
                          <div className="text-2xl font-bold text-amber-700 dark:text-amber-300">{healthData.database?.totalRows?.toLocaleString()}</div>
                          <div className="text-xs text-amber-600 dark:text-amber-400">Total Rows</div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                        <div className="flex justify-between p-2 bg-slate-50 dark:bg-slate-900 rounded">
                          <span className="text-slate-600 dark:text-slate-400">Total Indexes</span>
                          <span className="font-medium text-slate-900 dark:text-slate-100">{healthData.database?.totalIndexes}</span>
                        </div>
                        <div className="flex justify-between p-2 bg-slate-50 dark:bg-slate-900 rounded">
                          <span className="text-slate-600 dark:text-slate-400">Index Scans</span>
                          <span className="font-medium text-slate-900 dark:text-slate-100">{healthData.database?.totalIndexScans?.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between p-2 bg-slate-50 dark:bg-slate-900 rounded">
                          <span className="text-slate-600 dark:text-slate-400">Dead Rows (need cleanup)</span>
                          <span className={`font-medium ${healthData.database?.deadTuples > 1000 ? 'text-amber-600 dark:text-amber-400' : 'text-green-600 dark:text-green-400'}`}>
                            {healthData.database?.deadTuples?.toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <Separator />

                      <div>
                        <h4 className="font-medium text-slate-900 dark:text-slate-100 mb-3">Table Details</h4>
                        <div className="max-h-64 overflow-y-auto border rounded-lg">
                          <table className="w-full text-sm">
                            <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0">
                              <tr>
                                <th className="text-left p-2 font-medium text-slate-600 dark:text-slate-400">Table Name</th>
                                <th className="text-right p-2 font-medium text-slate-600 dark:text-slate-400">Rows</th>
                              </tr>
                            </thead>
                            <tbody>
                              {healthData.tables?.map((table: any, idx: number) => (
                                <tr key={table.name} className={idx % 2 === 0 ? 'bg-white dark:bg-slate-950' : 'bg-slate-50 dark:bg-slate-900'}>
                                  <td className="p-2 text-slate-900 dark:text-slate-100">{table.name}</td>
                                  <td className="p-2 text-right font-mono text-slate-700 dark:text-slate-300">{table.rows.toLocaleString()}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="text-xs text-slate-400 dark:text-slate-500 text-right">
                        Last checked: {new Date(healthData.timestamp).toLocaleString()}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {isAdmin && (
              <Card>
                <CardHeader>
                  <CardTitle>Vessel tracking (VesselFinder)</CardTitle>
                  <CardDescription>
                    The account key used for the Live Location tab on projects.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {vesselFinderStatus && !vesselFinderStatus.encryptionConfigured && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm">
                      <p className="font-medium text-amber-900 dark:text-amber-200">
                        EMAIL_ENCRYPTION_KEY is not set on the server
                      </p>
                      <p className="text-amber-800 dark:text-amber-300 mt-1">
                        The API key is encrypted before it is stored, so it
                        cannot be saved until that key exists in the server
                        environment.
                      </p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="vesselFinderApiKey">
                      API key
                      {vesselFinderStatus?.hasApiKey && (
                        <Badge variant="secondary" className="ml-2 text-xs">stored</Badge>
                      )}
                    </Label>
                    <Input
                      id="vesselFinderApiKey"
                      type="password"
                      value={vesselFinderKey}
                      onChange={(e) => setVesselFinderKey(e.target.value)}
                      placeholder={
                        vesselFinderStatus?.hasApiKey
                          ? "Leave blank to keep the stored key"
                          : "Paste your VesselFinder API key"
                      }
                      data-testid="input-vessel-finder-api-key"
                    />
                    <p className="text-xs text-slate-500">
                      Encrypted before it is stored and never sent back to this
                      page. Leave blank to keep the existing one.
                    </p>
                  </div>

                  {vesselFinderStatus?.hasApiKey && (
                    <div
                      className="flex flex-wrap items-center gap-2 text-sm"
                      data-testid="vessel-finder-credits"
                    >
                      {isLoadingVesselFinderCredits && !vesselFinderCredits ? (
                        <span className="text-slate-500 flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Checking remaining credits…
                        </span>
                      ) : vesselFinderCreditsError ? (
                        <span className="text-destructive">
                          {vesselFinderCreditsError}
                        </span>
                      ) : vesselFinderCredits ? (
                        <span>
                          Remaining credits:{" "}
                          <span className="font-semibold">
                            {vesselFinderCredits.credits.toLocaleString()}
                          </span>
                          {vesselFinderCredits.expirationDate && (
                            <span className="text-slate-500">
                              {" "}(account expires{" "}
                              {formatDisplayDate(
                                vesselFinderCredits.expirationDate.slice(0, 10),
                              ) || vesselFinderCredits.expirationDate}
                              )
                            </span>
                          )}
                        </span>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => loadVesselFinderCredits(true)}
                        disabled={isLoadingVesselFinderCredits}
                        title="Check remaining credits now"
                        data-testid="button-refresh-vessel-finder-credits"
                      >
                        <RefreshCw
                          className={`h-4 w-4 ${isLoadingVesselFinderCredits ? "animate-spin" : ""}`}
                        />
                        <span className="sr-only">Refresh credits</span>
                      </Button>
                    </div>
                  )}

                  <Button
                    onClick={handleSaveVesselFinder}
                    disabled={isSavingVesselFinder}
                    data-testid="button-save-vessel-finder-settings"
                  >
                    {isSavingVesselFinder ? "Saving..." : "Save"}
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        </TabsContent>

        <TabsContent value="documents">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <FileText className="h-5 w-5 mr-2" />
                Document Defaults
              </CardTitle>
              <CardDescription>
                Standing Notes and Terms &amp; Conditions loaded into a new
                document of each type as its starting text. Whoever creates the
                document can still edit or remove them on that document.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 max-w-sm">
                <Label>Document Type</Label>
                <Select value={docDefaultType} onValueChange={setDocDefaultType}>
                  <SelectTrigger data-testid="select-doc-default-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DOCUMENT_DEFAULT_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="docDefaultNotes">Default Notes</Label>
                <Textarea
                  id="docDefaultNotes"
                  rows={6}
                  value={docDefaultForm.notes}
                  onChange={(e) => setDocDefaultForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="e.g. * The copy of this PO should be attached along with the invoice."
                  data-testid="textarea-doc-default-notes"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="docDefaultTerms">Default Terms &amp; Conditions</Label>
                <Textarea
                  id="docDefaultTerms"
                  rows={8}
                  value={docDefaultForm.termsAndConditions}
                  onChange={(e) => setDocDefaultForm((prev) => ({ ...prev, termsAndConditions: e.target.value }))}
                  placeholder="Standing terms printed on every document of this type"
                  data-testid="textarea-doc-default-terms"
                />
              </div>
              <Button
                onClick={handleSaveDocDefault}
                disabled={isSavingDocDefault}
                data-testid="button-save-doc-default"
              >
                {isSavingDocDefault ? "Saving..." : "Save Defaults"}
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="email">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Mail className="h-5 w-5 mr-2" />
                  Microsoft 365 Email
                </CardTitle>
                <CardDescription>
                  Aquanav sends document expiry reminders and the monthly digest
                  through your Microsoft 365 tenant. These come from the Entra
                  app registration your IT team creates.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {emailStatus && !emailStatus.encryptionConfigured && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm">
                    <p className="font-medium text-amber-900 dark:text-amber-200">
                      EMAIL_ENCRYPTION_KEY is not set on the server
                    </p>
                    <p className="text-amber-800 dark:text-amber-300 mt-1">
                      The client secret is encrypted before it is stored, so it
                      cannot be saved until that key exists in the server
                      environment. Everything else on this page can still be
                      filled in.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="tenantId">Directory (tenant) ID</Label>
                    <Input
                      id="tenantId"
                      value={emailForm.tenantId}
                      onChange={(e) =>
                        setEmailForm((prev) => ({ ...prev, tenantId: e.target.value }))
                      }
                      placeholder="00000000-0000-0000-0000-000000000000"
                      data-testid="input-tenant-id"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="clientId">Application (client) ID</Label>
                    <Input
                      id="clientId"
                      value={emailForm.clientId}
                      onChange={(e) =>
                        setEmailForm((prev) => ({ ...prev, clientId: e.target.value }))
                      }
                      placeholder="00000000-0000-0000-0000-000000000000"
                      data-testid="input-client-id"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="clientSecretId">Client secret ID</Label>
                    <Input
                      id="clientSecretId"
                      value={emailForm.clientSecretId}
                      onChange={(e) =>
                        setEmailForm((prev) => ({ ...prev, clientSecretId: e.target.value }))
                      }
                      placeholder="Reference only — not used to authenticate"
                      data-testid="input-client-secret-id"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="clientSecret">
                      Client secret value
                      {emailStatus?.hasClientSecret && (
                        <Badge variant="secondary" className="ml-2 text-xs">stored</Badge>
                      )}
                    </Label>
                    <Input
                      id="clientSecret"
                      type="password"
                      value={emailForm.clientSecret}
                      onChange={(e) =>
                        setEmailForm((prev) => ({ ...prev, clientSecret: e.target.value }))
                      }
                      placeholder={
                        emailStatus?.hasClientSecret
                          ? "Leave blank to keep the stored secret"
                          : "Paste the secret value from Entra"
                      }
                      data-testid="input-client-secret"
                    />
                    <p className="text-xs text-slate-500">
                      Encrypted before it is stored and never sent back to this
                      page. Leave blank to keep the existing one.
                    </p>
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="senderEmail">Send from</Label>
                    <Input
                      id="senderEmail"
                      type="email"
                      value={emailForm.senderEmail}
                      onChange={(e) =>
                        setEmailForm((prev) => ({ ...prev, senderEmail: e.target.value }))
                      }
                      placeholder="noreply@yourcompany.com"
                      data-testid="input-sender-email"
                    />
                    <p className="text-xs text-slate-500">
                      A mailbox in your tenant. The app registration needs the
                      <strong> Mail.Send application permission with admin consent</strong>;
                      delegated permission signs in successfully and then fails
                      when sending.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="text-sm font-medium">Send notifications</p>
                    <p className="text-xs text-slate-500">
                      While off, reminders are worked out but nothing is sent.
                    </p>
                  </div>
                  <Switch
                    checked={emailForm.isEnabled}
                    onCheckedChange={(checked) =>
                      setEmailForm((prev) => ({ ...prev, isEnabled: checked }))
                    }
                    data-testid="switch-email-enabled"
                  />
                </div>

                <Button
                  onClick={handleSaveEmail}
                  disabled={isSavingEmail}
                  data-testid="button-save-email-settings"
                >
                  {isSavingEmail ? "Saving..." : "Save Email Settings"}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Send a test message</CardTitle>
                <CardDescription>
                  Confirms the credentials and the Mail.Send permission without
                  waiting for a scheduled run.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col sm:flex-row gap-2 max-w-xl">
                  <Input
                    type="email"
                    value={testAddress}
                    onChange={(e) => setTestAddress(e.target.value)}
                    placeholder="you@yourcompany.com"
                    data-testid="input-test-email"
                  />
                  <Button
                    variant="outline"
                    onClick={handleSendTest}
                    disabled={isSendingTest || !testAddress.trim()}
                    data-testid="button-send-test-email"
                  >
                    {isSendingTest ? "Sending..." : "Send test"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
