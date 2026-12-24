"use client";

import { OwnerRestrictedCard } from "@/components/shared/owner-restricted-card";
import { useAuth } from "@/context/auth-context";
import { OperationsAnalyticsKpiGrid } from "@/components/operations/analytics/operations-analytics-kpi-grid";
import { OperationsFinancialAnalyticsCard } from "@/components/operations/analytics/operations-financial-analytics-card";
import { OperationsIssuesAnalyticsCard } from "@/components/operations/analytics/operations-issues-analytics-card";
import { OperationsReadinessChart } from "@/components/operations/analytics/operations-readiness-chart";
import { OperationsRiskCard } from "@/components/operations/analytics/operations-risk-card";
import { OperationsSatisfactionCard } from "@/components/operations/analytics/operations-satisfaction-card";
import { OperationsSupplierScorecard } from "@/components/operations/analytics/operations-supplier-scorecard";
import { OperationsTrendChart } from "@/components/operations/analytics/operations-trend-chart";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
AnalyticsPreset,
OperationsAnalyticsDashboard,
operationsClient,
} from "@/lib/api-client/operations-client";
import {
AlertCircle,
Calendar,
Compass,
Download,
RefreshCw
} from "lucide-react";
import Link from "next/link";
import { useRouter,useSearchParams } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

const PRESET_LABELS: { label: string; value: AnalyticsPreset }[] = [
  { label: "Today", value: "TODAY" },
  { label: "Last 7 Days", value: "LAST_7_DAYS" },
  { label: "Last 30 Days", value: "LAST_30_DAYS" },
  { label: "Last 90 Days", value: "LAST_90_DAYS" },
  { label: "This Month", value: "CURRENT_MONTH" },
  { label: "Last Month", value: "PREVIOUS_MONTH" },
  { label: "This Year", value: "CURRENT_YEAR" },
  { label: "Custom Range", value: "CUSTOM" },
];

export default function OperationsAnalyticsPage() {
  const { isAgencyOwner, isAgencyStaff, hasStaffPermission } = useAuth();

  if (!isAgencyOwner && (!isAgencyStaff || !hasStaffPermission("OPERATIONS", "view"))) {
    return (
      <div className="max-w-7xl mx-auto p-4 sm:p-6">
        <OwnerRestrictedCard
          featureName="Operations Analytics"
          badgeText="Access Restricted"
          description="You do not have permission to access this page. Please contact your Agency Owner to request access."
        />
      </div>
    );
  }
  return <OperationsAnalyticsPageInner />;
}

function OperationsAnalyticsPageInner() {
  const { isAgencyOwner, isAgencyStaff, hasStaffPermission } = useAuth();

  const router = useRouter();
  const searchParams = useSearchParams();

  const [preset, setPreset] = React.useState<AnalyticsPreset>("LAST_30_DAYS");
  const [startDate, setStartDate] = React.useState<string>("");
  const [endDate, setEndDate] = React.useState<string>("");

  const [data, setData] = React.useState<OperationsAnalyticsDashboard | null>(null);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [error, setError] = React.useState<string | null>(null);

  const fetchAnalytics = React.useCallback(
    async (isSilent = false) => {
      try {
        if (!isSilent) setLoading(true);
        setError(null);

        const res = await operationsClient.getOperationsAnalytics({
          preset,
          startDate: preset === "CUSTOM" && startDate ? startDate : undefined,
          endDate: preset === "CUSTOM" && endDate ? endDate : undefined,
        });

        setData(res.data);
      } catch (err: any) {
        console.error("Operations analytics fetch error:", err);
        setError(err.message || "Failed to load live operations analytics.");
        if (!isSilent) toast.error("Could not load operations analytics data.");
      } finally {
        if (!isSilent) setLoading(false);
      }
    },
    [preset, startDate, endDate]
  );

  React.useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handleRefresh = async () => {
    toast.info("Refreshing operations analytics...");
    await fetchAnalytics(false);
    toast.success("Operations analytics updated.");
  };

  const handleExportCsv = () => {
    if (!isAgencyOwner && (!isAgencyStaff || !hasStaffPermission("OPERATIONS", "export"))) {
      toast.error("You do not have permission to export operations analytics.");
      return;
    }
    const url = operationsClient.getOperationsAnalyticsExportUrl({
      preset,
      startDate: preset === "CUSTOM" && startDate ? startDate : undefined,
      endDate: preset === "CUSTOM" && endDate ? endDate : undefined,
    });
    window.open(url, "_blank");
    toast.success("Operations Analytics CSV export downloaded.");
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-50/50 pb-12">
      {/* 1. Page Header */}
      <PageHeader
        title="Operations Analytics & Performance Insights"
        description="Executive operational health, readiness distributions, deterministic risk scoring, supplier scorecards, and financial variance audits."
        breadcrumbs={[
          { label: "Operations", href: "/operations" },
          { label: "Analytics & Performance" },
        ]}
        primaryAction={{
          label: "Export CSV",
          onClick: handleExportCsv,
          icon: Download,
        }}
        secondaryActions={[
          {
            label: "Refresh",
            onClick: handleRefresh,
            icon: RefreshCw,
            variant: "outline",
          },
        ]}
      />

      {/* 2. Controls & Date Presets Bar */}
      <div className="px-3 sm:px-4 md:px-8 mt-2">
        <div className="rounded-xl border border-slate-200/80 bg-white p-3 sm:p-3.5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            <div className="flex items-center gap-1.5 min-w-max">
              <span className="text-xs font-medium text-slate-500 mr-1 flex items-center gap-1 shrink-0 whitespace-nowrap">
                <Calendar className="h-3.5 w-3.5" /> Date Range:
              </span>
              {PRESET_LABELS.map((p) => (
                <button
                  key={p.value}
                  onClick={() => setPreset(p.value)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all shrink-0 whitespace-nowrap ${
                    preset === p.value
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/60"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {preset === "CUSTOM" && (
            <div className="flex flex-wrap items-center gap-2 text-xs w-full sm:w-auto">
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-8 text-xs w-full sm:w-36"
              />
              <span className="text-slate-400">to</span>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-8 text-xs w-full sm:w-36"
              />
              <Button size="sm" onClick={() => fetchAnalytics()} className="h-8 text-xs">
                Apply
              </Button>
            </div>
          )}

          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            <Link href="/operations">
              <Button variant="ghost" size="sm" className="h-8 text-xs gap-1 text-slate-600 hover:text-slate-900">
                <Compass className="h-3.5 w-3.5" /> Command Center
              </Button>
            </Link>
          </div>
        </div>
      </div>

      {/* 3. Error Alert */}
      {error && !loading && (
        <div className="px-3 sm:px-4 md:px-8 mt-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-4 text-rose-800 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => fetchAnalytics()}>
              Retry
            </Button>
          </div>
        </div>
      )}

      {/* 4. Main Dashboard Grid */}
      <div className="px-3 py-4 sm:px-4 sm:py-6 md:px-8 space-y-4 sm:space-y-6">
        {/* Executive KPI Grid */}
        <OperationsAnalyticsKpiGrid overview={data?.overview} loading={loading} />

        {/* Section 1: Risk Matrix & Readiness Distribution */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <OperationsRiskCard riskData={data?.risk} loading={loading} />
          <OperationsReadinessChart readinessData={data?.readiness} loading={loading} />
        </div>

        {/* Section 2: Issue Velocity & Supplier Scorecard */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <OperationsIssuesAnalyticsCard issueData={data?.issues} loading={loading} />
          <OperationsSupplierScorecard supplierData={data?.suppliers} loading={loading} />
        </div>

        {/* Section 3: Financial Variance & Guest Satisfaction */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {(isAgencyOwner || hasStaffPermission("FINANCE", "commercialMargins")) ? (
            <OperationsFinancialAnalyticsCard financialData={data?.financial} loading={loading} />
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col justify-center items-center text-center space-y-2">
              <h4 className="text-sm font-bold text-slate-800">Financial Variance Analysis</h4>
              <p className="text-xs text-slate-500 max-w-sm">
                Financial variance audits and supplier margins require the Commercial Margins permission under Finance.
              </p>
            </div>
          )}
          <OperationsSatisfactionCard satisfactionData={data?.guestSatisfaction} loading={loading} />
        </div>

        {/* Section 4: Operational & Issue Trends Chart */}
        <OperationsTrendChart trends={data?.trends} loading={loading} />
      </div>
    </div>
  );
}
