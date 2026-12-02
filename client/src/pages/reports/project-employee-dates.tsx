import { formatDisplayDate } from "@/lib/utils";

import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { printByUrl } from "@/lib/print-utils";
import { ArrowLeft, CalendarRange, Download, Filter, Users } from "lucide-react";

interface AssignmentRow {
  assignmentId: number;
  projectId: number;
  projectTitle: string;
  vesselName: string | null;
  projectStartDate: string | null;
  projectPlannedEndDate: string | null;
  projectActualEndDate: string | null;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  assignmentStartDate: string | null;
  assignmentEndDate: string | null;
  effectiveStartDate: string | null;
  effectiveEndDate: string | null;
  startFromProject: boolean;
  endFromProject: boolean;
  ongoing: boolean;
  days: number | null;
}

interface ReportResponse {
  assignments: AssignmentRow[];
}

interface ProjectOption {
  id: number;
  title: string;
}

interface EmployeeOption {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
}

const emptyFilters = {
  dateFrom: "",
  dateTo: "",
  projectId: "all",
  employeeId: "all",
};

function buildParams(filters: typeof emptyFilters) {
  const params = new URLSearchParams();
  if (filters.dateFrom) params.append("dateFrom", filters.dateFrom);
  if (filters.dateTo) params.append("dateTo", filters.dateTo);
  if (filters.projectId !== "all") params.append("projectId", filters.projectId);
  if (filters.employeeId !== "all") params.append("employeeId", filters.employeeId);
  return params;
}

function DateCell({ date, fromProject }: { date: string | null; fromProject: boolean }) {
  if (!date) return <span className="text-muted-foreground">—</span>;
  return (
    <div>
      {formatDisplayDate(date)}
      {fromProject && (
        <div className="text-xs italic text-muted-foreground">from project</div>
      )}
    </div>
  );
}

export default function ProjectEmployeeDatesReport() {
  const [, setLocation] = useLocation();
  const { isAuthenticated, user } = useAuth();
  const { toast } = useToast();
  const [showFilters, setShowFilters] = useState(true);
  const [isPrinting, setIsPrinting] = useState(false);
  const [filters, setFilters] = useState(emptyFilters);

  useEffect(() => {
    if (!isAuthenticated) {
      setLocation("/login");
    } else if (
      user?.role !== "admin" &&
      user?.role !== "project_manager" &&
      user?.role !== "finance"
    ) {
      setLocation("/dashboard");
    }
  }, [isAuthenticated, user, setLocation]);

  const { data: projects = [] } = useQuery<ProjectOption[]>({
    queryKey: ["/api/projects"],
    enabled: isAuthenticated,
  });

  const { data: employees = [] } = useQuery<EmployeeOption[]>({
    queryKey: ["/api/employees"],
    enabled: isAuthenticated,
  });

  const { data, isLoading, isError, error } = useQuery<ReportResponse>({
    queryKey: ["/api/reports/project-employee-dates", filters],
    queryFn: async () => {
      const response = await apiRequest(
        `/api/reports/project-employee-dates?${buildParams(filters)}`,
      );
      if (!response.ok) {
        throw new Error("Failed to fetch project and employee dates");
      }
      return response.json();
    },
    enabled: isAuthenticated,
  });

  const rows = data?.assignments ?? [];

  const hasActiveFilters =
    filters.dateFrom !== "" ||
    filters.dateTo !== "" ||
    filters.projectId !== "all" ||
    filters.employeeId !== "all";

  const handleDownloadPDF = async () => {
    setIsPrinting(true);
    try {
      await printByUrl(
        `/api/reports/project-employee-dates/pdf?${buildParams(filters)}`,
      );
    } catch (err) {
      toast({
        title: "Error",
        description: "Failed to open the printable report.",
        variant: "destructive",
      });
    } finally {
      setIsPrinting(false);
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  const sortedProjects = [...projects].sort((a, b) => b.id - a.id);
  const sortedEmployees = [...employees].sort((a, b) =>
    `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`),
  );

  return (
    <div className="container mx-auto py-6 px-4 sm:px-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-4">
        <div className="flex items-start gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setLocation("/reports")}
            className="mt-1"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold">
              Project &amp; Employee Dates
            </h1>
            <p className="text-sm text-muted-foreground">
              Project start and end dates with each employee's assignment
              period and days on the project
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <Button
            variant={showFilters ? "default" : "outline"}
            onClick={() => setShowFilters(!showFilters)}
            className="gap-2"
            data-testid="button-toggle-project-employee-dates-filters"
          >
            <Filter className="h-4 w-4" />
            Filters
            {hasActiveFilters && (
              <span className="ml-1 rounded-full bg-primary-foreground/20 px-2 text-xs">
                on
              </span>
            )}
          </Button>
          <Button
            variant="outline"
            onClick={handleDownloadPDF}
            disabled={isPrinting || isLoading}
            className="gap-2"
            data-testid="button-download-project-employee-dates-pdf"
          >
            <Download className="h-4 w-4" />
            Download PDF
          </Button>
        </div>
      </div>

      {/* Filters */}
      {showFilters && (
        <Card className="mb-4">
          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ped-from">From</Label>
                <Input
                  id="ped-from"
                  type="date"
                  value={filters.dateFrom}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, dateFrom: e.target.value }))
                  }
                  data-testid="input-project-employee-dates-from"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ped-to">To</Label>
                <Input
                  id="ped-to"
                  type="date"
                  value={filters.dateTo}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, dateTo: e.target.value }))
                  }
                  data-testid="input-project-employee-dates-to"
                />
              </div>
              <div className="space-y-2">
                <Label>Project</Label>
                <Select
                  value={filters.projectId}
                  onValueChange={(value) =>
                    setFilters((prev) => ({ ...prev, projectId: value }))
                  }
                >
                  <SelectTrigger data-testid="select-project-employee-dates-project">
                    <SelectValue placeholder="All projects" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All projects</SelectItem>
                    {sortedProjects.map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        #{p.id} {p.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Employee</Label>
                <Select
                  value={filters.employeeId}
                  onValueChange={(value) =>
                    setFilters((prev) => ({ ...prev, employeeId: value }))
                  }
                >
                  <SelectTrigger data-testid="select-project-employee-dates-employee">
                    <SelectValue placeholder="All employees" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All employees</SelectItem>
                    {sortedEmployees.map((e) => (
                      <SelectItem key={e.id} value={String(e.id)}>
                        {e.firstName} {e.lastName} ({e.employeeCode})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end">
                <Button
                  variant="outline"
                  onClick={() => setFilters(emptyFilters)}
                  disabled={!hasActiveFilters}
                  className="w-full"
                >
                  Clear filters
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-3">
              An assignment is shown when its period overlaps the dates chosen.
              Where an assignment has no start or end date of its own, the
              project's start or actual end is used. With no end date at all it
              is ongoing, and its days are counted to today or the "To" date,
              whichever is earlier.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Summary */}
      <Card className="mb-4">
        <CardContent className="p-4 flex items-center gap-3">
          <Users className="h-5 w-5 text-muted-foreground" />
          <div className="text-sm">
            <span className="font-semibold">{rows.length}</span>{" "}
            {rows.length === 1 ? "assignment" : "assignments"}
            {filters.dateFrom && filters.dateTo
              ? ` between ${formatDisplayDate(filters.dateFrom)} and ${formatDisplayDate(filters.dateTo)}`
              : filters.dateFrom
                ? ` from ${formatDisplayDate(filters.dateFrom)}`
                : filters.dateTo
                  ? ` up to ${formatDisplayDate(filters.dateTo)}`
                  : ""}
          </div>
        </CardContent>
      </Card>

      {/* Body */}
      {isLoading ? (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            Loading assignments…
          </CardContent>
        </Card>
      ) : isError ? (
        <Card>
          <CardContent className="p-8 text-center text-destructive">
            {(error as Error)?.message ||
              "Failed to load project and employee dates"}
          </CardContent>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            <CalendarRange className="h-8 w-8 mx-auto mb-3 opacity-50" />
            No assignments match these filters.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px]">
                <thead>
                  <tr className="border-b bg-gray-50 dark:bg-gray-900">
                    {[
                      "Project",
                      "Vessel",
                      "Project Start",
                      "Planned End",
                      "Actual End",
                      "Employee",
                      "Assignment Start",
                      "Assignment End",
                    ].map((h) => (
                      <th
                        key={h}
                        className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                      >
                        {h}
                      </th>
                    ))}
                    <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Days
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {rows.map((row) => (
                    <tr
                      key={row.assignmentId}
                      data-testid={`project-employee-dates-row-${row.assignmentId}`}
                    >
                      <td className="px-4 py-3 text-sm">
                        <div className="text-xs text-muted-foreground">
                          Project #{row.projectId}
                        </div>
                        <div className="font-medium">{row.projectTitle}</div>
                      </td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">
                        {row.vesselName || "—"}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {row.projectStartDate ? formatDisplayDate(row.projectStartDate) : "—"}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {row.projectPlannedEndDate ? formatDisplayDate(row.projectPlannedEndDate) : "—"}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {row.projectActualEndDate ? formatDisplayDate(row.projectActualEndDate) : "—"}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        <div className="font-medium">{row.employeeName}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.employeeCode}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm">
                        <DateCell
                          date={row.effectiveStartDate}
                          fromProject={row.startFromProject}
                        />
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {row.ongoing ? (
                          <span className="font-semibold text-green-700 dark:text-green-400">
                            Ongoing
                          </span>
                        ) : (
                          <DateCell
                            date={row.effectiveEndDate}
                            fromProject={row.endFromProject}
                          />
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-right font-medium">
                        {row.days ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
