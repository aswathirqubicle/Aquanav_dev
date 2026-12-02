import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { ArrowLeft, Download, Filter, Info, Ship } from "lucide-react";

interface UsageRow {
  id: number;
  calledAt: string;
  imo: string;
  source: "terrestrial" | "satellite";
  success: boolean;
  recordsReturned: number | null;
  errorMessage: string | null;
  projectId: number | null;
  projectTitle: string | null;
  vesselName: string | null;
  userId: number | null;
  userName: string | null;
}

interface UsageResponse {
  rows: UsageRow[];
  totals: {
    total: number;
    successful: number;
    failed: number;
    terrestrial: number;
    satellite: number;
  };
  truncated: boolean;
  filterOptions: {
    users: { id: number; name: string | null }[];
    projects: { id: number; title: string | null }[];
  };
}

const ALLOWED_ROLES = ["admin", "project_manager", "finance"];

const toISODate = (date: Date) => date.toISOString().split("T")[0];

const formatCalledAt = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const sourceLabel = (source: string) =>
  source === "satellite" ? "Satellite" : "Terrestrial";

export default function VesselFinderUsageReport() {
  const [, setLocation] = useLocation();
  const { isAuthenticated, user } = useAuth();
  const [showFilters, setShowFilters] = useState(true);

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [filters, setFilters] = useState({
    dateFrom: toISODate(thirtyDaysAgo),
    dateTo: "",
    projectId: "all",
    userId: "all",
  });

  const allowed = !!user && ALLOWED_ROLES.includes(user.role);

  useEffect(() => {
    if (!isAuthenticated) {
      setLocation("/login");
    } else if (user && !ALLOWED_ROLES.includes(user.role)) {
      setLocation("/dashboard");
    }
  }, [isAuthenticated, user, setLocation]);

  const { data, isLoading, isError, error } = useQuery<UsageResponse>({
    queryKey: ["/api/reports/vessel-finder-usage", filters],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters.dateFrom) params.append("dateFrom", filters.dateFrom);
      if (filters.dateTo) params.append("dateTo", filters.dateTo);
      if (filters.projectId !== "all") params.append("projectId", filters.projectId);
      if (filters.userId !== "all") params.append("userId", filters.userId);

      const response = await apiRequest(`/api/reports/vessel-finder-usage?${params}`);
      return response.json();
    },
    enabled: isAuthenticated && allowed,
  });

  const rows = data?.rows ?? [];
  const totals = data?.totals;

  const exportToCSV = () => {
    const headers = [
      "Date",
      "Project",
      "Vessel",
      "IMO",
      "Employee / User",
      "Source",
      "Result",
      "Records",
      "Error",
    ];
    const csvRows = rows.map((row) => [
      formatCalledAt(row.calledAt),
      row.projectTitle || "",
      row.vesselName || "",
      row.imo,
      row.userName || "",
      sourceLabel(row.source),
      row.success ? "Success" : "Failed",
      row.recordsReturned ?? "",
      row.errorMessage || "",
    ]);

    const csvContent = [headers, ...csvRows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csvContent], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vesselfinder-usage-${filters.dateFrom || "all"}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!isAuthenticated) return null;

  return (
    <div className="container mx-auto py-6 px-4 sm:px-6">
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
            <h1 className="text-xl sm:text-2xl font-bold">VesselFinder Usage</h1>
            <p className="text-sm text-muted-foreground">
              Every live vessel-position lookup sent to VesselFinder
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <Button
            variant={showFilters ? "default" : "outline"}
            onClick={() => setShowFilters(!showFilters)}
            className="gap-2"
            data-testid="button-toggle-vf-usage-filters"
          >
            <Filter className="h-4 w-4" />
            Filters
          </Button>
          <Button
            variant="outline"
            onClick={exportToCSV}
            disabled={rows.length === 0}
            className="gap-2"
            data-testid="button-export-vf-usage"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </div>

      <Card className="mb-4 border-blue-200 bg-blue-50/50 dark:bg-blue-950/20">
        <CardContent className="p-4 flex gap-3 text-sm">
          <Info className="h-4 w-4 mt-0.5 flex-shrink-0 text-blue-600" />
          <div className="space-y-1">
            <p>
              History starts from when this report was deployed; lookups made
              before then were not recorded.
            </p>
            <p className="text-muted-foreground">
              Only real calls to VesselFinder are listed. Positions served from
              the 4-hour cache, and sample data shown when no API key is
              stored, are not calls and do not appear. The remaining credit
              balance is under Settings.
            </p>
          </div>
        </CardContent>
      </Card>

      {showFilters && (
        <Card className="mb-4">
          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-2">
                <Label htmlFor="vf-from">From</Label>
                <Input
                  id="vf-from"
                  type="date"
                  value={filters.dateFrom}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, dateFrom: e.target.value }))
                  }
                  data-testid="input-vf-usage-from"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="vf-to">To</Label>
                <Input
                  id="vf-to"
                  type="date"
                  value={filters.dateTo}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, dateTo: e.target.value }))
                  }
                  data-testid="input-vf-usage-to"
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
                  <SelectTrigger data-testid="select-vf-usage-project">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All projects</SelectItem>
                    {(data?.filterOptions.projects ?? []).map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        {p.title || `Project #${p.id}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Employee / User</Label>
                <Select
                  value={filters.userId}
                  onValueChange={(value) =>
                    setFilters((prev) => ({ ...prev, userId: value }))
                  }
                >
                  <SelectTrigger data-testid="select-vf-usage-user">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Everyone</SelectItem>
                    {(data?.filterOptions.users ?? []).map((u) => (
                      <SelectItem key={u.id} value={String(u.id)}>
                        {u.name || `User #${u.id}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="mb-4">
        <CardContent className="p-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="flex items-center gap-2">
            <Ship className="h-4 w-4 text-muted-foreground" />
            <span className="font-semibold">{totals?.total ?? 0}</span> lookups
          </span>
          <span className="text-green-700 dark:text-green-400">
            <span className="font-semibold">{totals?.successful ?? 0}</span> successful
          </span>
          <span className="text-destructive">
            <span className="font-semibold">{totals?.failed ?? 0}</span> failed
          </span>
          <span>
            <span className="font-semibold">{totals?.terrestrial ?? 0}</span> terrestrial
          </span>
          <span>
            <span className="font-semibold">{totals?.satellite ?? 0}</span> satellite
          </span>
          {data?.truncated && (
            <span className="text-xs text-muted-foreground">
              showing the {rows.length} most recent; the counts cover every match
            </span>
          )}
        </CardContent>
      </Card>

      {isLoading ? (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            Loading VesselFinder usage…
          </CardContent>
        </Card>
      ) : isError ? (
        <Card>
          <CardContent className="p-8 text-center text-destructive">
            {(error as Error)?.message || "Failed to load VesselFinder usage"}
          </CardContent>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            <Ship className="h-8 w-8 mx-auto mb-3 opacity-50" />
            No VesselFinder lookups match these filters.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px]">
                <thead className="bg-gray-50 dark:bg-gray-900">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Project</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">IMO</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Employee / User</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Source</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3 text-sm whitespace-nowrap">
                        {formatCalledAt(row.calledAt)}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        <div className="font-medium">
                          {row.projectTitle ||
                            (row.projectId ? `Project #${row.projectId}` : "—")}
                        </div>
                        {row.vesselName && (
                          <div className="text-xs text-muted-foreground">
                            {row.vesselName}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm font-mono">{row.imo}</td>
                      <td className="px-4 py-3 text-sm">{row.userName || "—"}</td>
                      <td className="px-4 py-3 text-sm">
                        <Badge
                          variant={row.source === "satellite" ? "default" : "outline"}
                          className="text-xs"
                        >
                          {sourceLabel(row.source)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {row.success ? (
                          <div>
                            <Badge variant="secondary" className="text-xs">Success</Badge>
                            {row.recordsReturned === 0 && (
                              <div className="text-xs text-muted-foreground mt-1">
                                no position returned
                              </div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <Badge variant="destructive" className="text-xs">Failed</Badge>
                            {row.errorMessage && (
                              <div
                                className="text-xs text-muted-foreground mt-1 max-w-[280px] break-words"
                                title={row.errorMessage}
                              >
                                {row.errorMessage.slice(0, 120)}
                                {row.errorMessage.length > 120 ? "…" : ""}
                              </div>
                            )}
                          </div>
                        )}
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
