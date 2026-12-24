"use client";

import { useAuth } from "@/context/auth-context";
import { OwnerRestrictedCard } from "@/components/shared/owner-restricted-card";

import { LockedFeatureCard } from "@/components/shared/locked-feature-card";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSubscription } from "@/context/subscription-context";
import { reportingClient } from "@/lib/api-client/reporting-client";
import { formatCurrency } from "@/lib/costing-engine";
import {
  AgencyBIReportResult
} from "@/lib/services/reporting-service";
import { ReportPreset, ReportType } from "@/lib/validation/reporting-schema";
import {
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Layers,
  MapPin,
  PieChart,
  RefreshCw,
  Search,
  TrendingUp,
  Users
} from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

const EXPORT_CSV_LABELS: Record<string, string> = {
  OVERVIEW: "Overview CSV",
  RECEIVABLES: "Receivables CSV",
  PAYABLES: "Payables CSV",
  DESTINATIONS: "Destinations CSV",
};

export default function ReportsPage() {
  const { isLoading, isAgencyOwner, isAgencyStaff, hasStaffPermission } = useAuth();

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-4">
        <div className="h-8 w-56 rounded-lg bg-slate-100 animate-pulse" />
        <div className="h-40 rounded-xl bg-slate-100 animate-pulse" />
      </div>
    );
  }

  if (!isAgencyOwner && (!isAgencyStaff || !hasStaffPermission("REPORTS", "view"))) {
    return (
      <div className="max-w-7xl mx-auto p-4 sm:p-6">
        <OwnerRestrictedCard
          featureName="Reports & BI Analytics"
          badgeText="Access Restricted"
          description="You do not have permission to view reports and business analytics. Contact your Agency Owner to request access."
        />
      </div>
    );
  }

  return <ReportsPageContent />;
}

function ReportsPageContent() {
  const { isAgencyOwner, hasStaffPermission } = useAuth();
  const canExportReports = isAgencyOwner || hasStaffPermission("REPORTS", "export");
  const canViewMargins = isAgencyOwner || hasStaffPermission("FINANCE", "commercialMargins");
  const canViewPayables = isAgencyOwner || hasStaffPermission("FINANCE", "supplierDisbursements");

  const { isFeatureAllowed, loading: subLoading } = useSubscription();
  const isAllowed = isFeatureAllowed("REPORTS_ANALYTICS");

  const [reportData, setReportData] = React.useState<AgencyBIReportResult | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [activeTab, setActiveTab] = React.useState<
    "OVERVIEW" | "REVENUE" | "CRM" | "DESTINATIONS" | "RECEIVABLES" | "PAYABLES" | "CUSTOMERS"
  >("OVERVIEW");

  // Date Filter State
  const [preset, setPreset] = React.useState<ReportPreset>("THIS_YEAR");
  const [showCustomInputs, setShowCustomInputs] = React.useState(false);
  const [customStart, setCustomStart] = React.useState("");
  const [customEnd, setCustomEnd] = React.useState("");

  // Search filter for tables
  const [tableSearch, setTableSearch] = React.useState("");

  const fetchReport = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await reportingClient.getReport({
        preset,
        startDate: preset === "CUSTOM_RANGE" ? customStart : undefined,
        endDate: preset === "CUSTOM_RANGE" ? customEnd : undefined,
      });

      if (res.success && res.data) {
        setReportData(res.data);
      }
    } catch (err: any) {
      if (err?.code !== "FEATURE_NOT_ALLOWED" && err?.statusCode !== 403) {
        toast.error(err.message || "Failed to load report data");
      }
    } finally {
      setLoading(false);
    }
  }, [preset, customStart, customEnd]);

  React.useEffect(() => {
    if (isAllowed) {
      fetchReport();
    }
  }, [isAllowed, fetchReport]);

  const handlePresetSelect = (val: string | null) => {
    if (!val) return;
    const selected = val as ReportPreset;
    if (selected === "CUSTOM_RANGE") {
      setShowCustomInputs(true);
    } else {
      setShowCustomInputs(false);
      setPreset(selected);
    }
  };

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (customStart && customEnd) {
      setPreset("CUSTOM_RANGE");
      fetchReport();
    }
  };

  const kpis = reportData?.kpis;

  // Compute signed graph scale (supports negative booking-attributed grossProfit)
  const timeSeries = reportData?.revenueTrend || [];
  const rawMax = Math.max(
    ...timeSeries.map((d) =>
      Math.max(d.collectedAmount, d.bookingValue, canViewMargins ? d.grossProfit : 0)
    ),
    100000
  );
  const maxAmount = Math.ceil(rawMax / 100000) * 100000;
  const rawMin = canViewMargins
    ? Math.min(...timeSeries.map((d) => d.grossProfit), 0)
    : 0;
  const minAbs = rawMin < 0 ? Math.ceil(Math.abs(rawMin) / 10000) * 10000 : 0;
  const hasNegativeProfit = minAbs > 0;
  const totalSpan = maxAmount + minAbs;
  const positiveRegionPct = totalSpan > 0 ? (maxAmount / totalSpan) * 100 : 100;
  const negativeRegionPct = totalSpan > 0 ? (minAbs / totalSpan) * 100 : 0;
  const yAxisTicks = hasNegativeProfit
    ? [maxAmount, Math.round(maxAmount * 0.5), 0, -minAbs]
    : [
      maxAmount,
      Math.round(maxAmount * 0.75),
      Math.round(maxAmount * 0.5),
      Math.round(maxAmount * 0.25),
      0,
    ];

  const formatShortRupees = (val: number) => {
    const sign = val < 0 ? "-" : "";
    const abs = Math.abs(val);
    if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
    if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
    return `${sign}₹${abs.toLocaleString("en-IN")}`;
  };

  if (subLoading) {
    return (
      <div className="flex flex-col min-h-screen bg-slate-50/50 pb-12">
        <div className="max-w-[1550px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6">
          <PageHeader
            title="Reports & Analytics"
            description="Real-time executive telemetry, sales conversion, profit margins, receivables, and vendor liabilities."
            breadcrumbs={[{ label: "Reports & Analytics" }]}
          />
          <div className="h-64 bg-slate-100 rounded-3xl border border-slate-200/80 animate-pulse" />
        </div>
      </div>
    );
  }

  if (!isAllowed) {
    return (
      <div className="flex flex-col min-h-screen bg-slate-50/50 pb-12">
        <div className="max-w-[1550px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6">
          <PageHeader
            title="Reports & Analytics"
            description="Real-time executive telemetry, sales conversion, profit margins, receivables, and vendor liabilities."
            breadcrumbs={[{ label: "Reports & Analytics" }]}
          />
          <LockedFeatureCard
            featureName="Reports & Analytics"
            featureKey="REPORTS_ANALYTICS"
            description="Periodic sales trajectories, gross profit margins, customer receivables, and supplier liability ledgers are available with the Professional Plan."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-slate-50/50 pb-12">
      <div className="max-w-[1550px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6">
        <PageHeader
          title="Agency BI & Accounting Reports"
          description="Real-time executive telemetry, sales conversion, profit margins, receivables, and vendor liabilities."
          breadcrumbs={[{ label: "Reports" }]}
          primaryAction={
            canExportReports
              ? {
                label: "Export PDF",
                onClick: () => {
                  window.open(
                    reportingClient.getPdfUrl({
                      preset,
                      startDate: preset === "CUSTOM_RANGE" ? customStart : undefined,
                      endDate: preset === "CUSTOM_RANGE" ? customEnd : undefined,
                    }),
                    "_blank"
                  );
                },
                icon: FileText,
              }
              : undefined
          }
          secondaryActions={[
            {
              label: loading ? "Refreshing..." : "Refresh",
              onClick: () => fetchReport(),
              icon: RefreshCw,
              variant: "outline",
            },
          ]}
        />

        {/* ─── TIME HORIZON & EXPORT TOOLBAR ───────────────────────────────────── */}
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 text-slate-600 text-xs font-bold shrink-0">
              <Clock className="h-4 w-4 text-indigo-600" />
              <span>Time Horizon:</span>
            </div>

            {/* Export CSV Dropdown */}
            {canExportReports && (
              <Select
                onValueChange={(val) => {
                  if (val) {
                    window.open(
                      reportingClient.getExportUrl(
                        {
                          preset,
                          startDate: preset === "CUSTOM_RANGE" ? customStart : undefined,
                          endDate: preset === "CUSTOM_RANGE" ? customEnd : undefined,
                        },
                        val as ReportType
                      ),
                      "_blank"
                    );
                  }
                }}
              >
                <SelectTrigger className="h-8 text-xs font-semibold bg-slate-50 border-slate-200 hover:border-slate-300 text-slate-800 rounded-xl w-[140px] focus-visible:ring-2 focus-visible:ring-indigo-500/20 focus-visible:border-indigo-500 shadow-2xs">
                  <FileSpreadsheet className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                  <SelectValue placeholder="Export CSV">
                    {(val) => EXPORT_CSV_LABELS[val] ?? "Export CSV"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="rounded-2xl bg-white/95 backdrop-blur-md p-1.5 text-slate-800 shadow-xl border border-slate-200/90 z-50">
                  <SelectItem value="OVERVIEW">Overview CSV</SelectItem>
                  <SelectItem value="RECEIVABLES">Receivables CSV</SelectItem>
                  {canViewPayables && <SelectItem value="PAYABLES">Payables CSV</SelectItem>}
                  <SelectItem value="DESTINATIONS">Destinations CSV</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <div className="hidden sm:flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl">
              {[
                { id: "TODAY", label: "Today" },
                { id: "THIS_WEEK", label: "This Week" },
                { id: "THIS_MONTH", label: "This Month" },
                { id: "LAST_MONTH", label: "Last Month" },
                { id: "THIS_QUARTER", label: "Quarter" },
                { id: "THIS_YEAR", label: "This Year" },
                { id: "ALL_TIME", label: "All Time" },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setShowCustomInputs(false);
                    setPreset(p.id as ReportPreset);
                  }}
                  disabled={loading}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${preset === p.id && !showCustomInputs
                    ? "bg-white text-indigo-700 shadow-2xs font-bold"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                    }`}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowCustomInputs(!showCustomInputs)}
                disabled={loading}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${showCustomInputs
                  ? "bg-white text-indigo-700 shadow-2xs font-bold"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                  }`}
              >
                Custom...
              </button>
            </div>

            {/* Mobile Dropdown */}
            <div className="sm:hidden w-full">
              <Select value={preset} onValueChange={handlePresetSelect} disabled={loading}>
                <SelectTrigger className="h-8 text-xs bg-slate-50 border-slate-200">
                  <SelectValue placeholder="Select Range" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TODAY">Today</SelectItem>
                  <SelectItem value="THIS_WEEK">This Week</SelectItem>
                  <SelectItem value="THIS_MONTH">This Month</SelectItem>
                  <SelectItem value="LAST_MONTH">Last Month</SelectItem>
                  <SelectItem value="THIS_QUARTER">This Quarter</SelectItem>
                  <SelectItem value="THIS_YEAR">This Year</SelectItem>
                  <SelectItem value="ALL_TIME">All Time</SelectItem>
                  <SelectItem value="CUSTOM_RANGE">Custom Range...</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Custom Range Inputs */}
            {showCustomInputs && (
              <form onSubmit={handleApplyCustom} className="flex items-center gap-2 w-full sm:w-auto pt-2 sm:pt-0">
                <Input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-8 text-xs w-[135px] bg-slate-50 border-slate-200"
                  required
                />
                <span className="text-slate-400 text-xs">to</span>
                <Input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-8 text-xs w-[135px] bg-slate-50 border-slate-200"
                  required
                />
                <Button size="sm" type="submit" disabled={loading} className="h-8 text-xs px-3 bg-indigo-600 hover:bg-indigo-700 font-bold">
                  Apply
                </Button>
              </form>
            )}
          </div>
        </div>

        {/* ─── 6 EXECUTIVE SUMMARY KPI SCORECARDS ─────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3.5">
          {/* 1. Gross Booking Value (GBV) */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
            <div className="flex items-center justify-between text-indigo-600 gap-1">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider truncate">Gross Bookings</span>
              <TrendingUp className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-indigo-500 shrink-0" />
            </div>
            <p className="text-base min-[380px]:text-lg sm:text-xl lg:text-2xl font-black text-slate-900 tracking-tight truncate" title={formatCurrency(kpis?.grossBookingValue || 0)}>
              {loading ? "..." : formatCurrency(kpis?.grossBookingValue || 0)}
            </p>
            <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">
              {kpis?.confirmedBookings || 0} confirmed bookings
            </p>
          </div>

          {/* 2. Collections Received */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
            <div className="flex items-center justify-between text-emerald-600 gap-1">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider truncate">Collections</span>
              <CheckCircle2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-emerald-500 shrink-0" />
            </div>
            <p className="text-base min-[380px]:text-lg sm:text-xl lg:text-2xl font-black text-emerald-700 tracking-tight truncate" title={formatCurrency(kpis?.amountCollected || 0)}>
              {loading ? "..." : formatCurrency(kpis?.amountCollected || 0)}
            </p>
            <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">Actual net payments</p>
          </div>

          {/* 3. Outstanding Receivables */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
            <div className="flex items-center justify-between text-amber-600 gap-1">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider truncate">Receivables</span>
              <CreditCard className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-500 shrink-0" />
            </div>
            <p className="text-base min-[380px]:text-lg sm:text-xl lg:text-2xl font-black text-amber-700 tracking-tight truncate" title={formatCurrency(kpis?.outstandingReceivables || 0)}>
              {loading ? "..." : formatCurrency(kpis?.outstandingReceivables || 0)}
            </p>
            <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">Pending customer balances</p>
          </div>

          {/* 4. Gross Profit & Margin */}
          {canViewMargins && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
              <div className="flex items-center justify-between text-purple-600 gap-1">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider truncate">Gross Profit</span>
                <PieChart className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-purple-500 shrink-0" />
              </div>
              <p className={`text-base min-[380px]:text-lg sm:text-xl lg:text-2xl font-black tracking-tight truncate ${(kpis?.grossProfit || 0) < 0 ? "text-rose-600" : "text-purple-700"}`} title={formatCurrency(kpis?.grossProfit || 0)}>
                {loading ? "..." : formatCurrency(kpis?.grossProfit || 0)}
              </p>
              <p className="text-[10px] sm:text-[11px] text-purple-600 font-semibold truncate">
                {kpis?.grossMarginPercent || 0}% profit margin
              </p>
            </div>
          )}

          {/* 5. Supplier Payables */}
          {canViewPayables && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
              <div className="flex items-center justify-between text-rose-600 gap-1">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider truncate">Payables</span>
                <Building2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-rose-500 shrink-0" />
              </div>
              <p className="text-base min-[380px]:text-lg sm:text-xl lg:text-2xl font-black text-rose-700 tracking-tight truncate" title={formatCurrency(kpis?.supplierOutstanding || 0)}>
                {loading ? "..." : formatCurrency(kpis?.supplierOutstanding || 0)}
              </p>
              <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">
                of {formatCurrency(kpis?.supplierPayables || 0)} total
              </p>
            </div>
          )}

          {/* 6. CRM Conversion Rate */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
            <div className="flex items-center justify-between text-blue-600 gap-1">
              <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider truncate">Conversion</span>
              <Users className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-blue-500 shrink-0" />
            </div>
            <p className="text-base min-[380px]:text-lg sm:text-xl lg:text-2xl font-black text-blue-700 tracking-tight truncate">
              {loading ? "..." : `${kpis?.enquiryConversionRate || 0}%`}
            </p>
            <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">
              {kpis?.wonEnquiries || 0} won of {kpis?.totalEnquiries || 0} leads
            </p>
          </div>
        </div>

        {/* ─── TAB NAVIGATION BAR ────────────────────────────────────────── */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scrollbar-none flex-nowrap pb-1 border-b border-slate-200/80">
          {[
            { id: "OVERVIEW", label: "Executive Overview", icon: Layers },
            { id: "REVENUE", label: "Revenue & Collections", icon: TrendingUp },
            { id: "CRM", label: "CRM & Funnel", icon: Users },
            { id: "DESTINATIONS", label: "Destinations", icon: MapPin },
            { id: "RECEIVABLES", label: "Customer Receivables", icon: CreditCard },
            ...(canViewPayables
              ? [{ id: "PAYABLES", label: "Supplier Payables", icon: Building2 }]
              : []),
            { id: "CUSTOMERS", label: "Customer Retention", icon: CheckCircle2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold shrink-0 whitespace-nowrap transition-all cursor-pointer ${isActive
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                  }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* ─── TAB 1: EXECUTIVE OVERVIEW ─────────────────────────────────── */}
        {activeTab === "OVERVIEW" && (
          <div className="space-y-6">
            {/* Visual Canvas: Revenue & Collections Trend */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>
                      {canViewMargins ? "Revenue, Collections & Profit Trajectory" : "Revenue & Collections Trajectory"}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    {canViewMargins
                      ? "Gross booking volume, real customer cash collections, and booking-attributed gross profit."
                      : "Gross booking volume and real customer cash collections."}
                  </p>
                </div>
                <div className="flex items-center gap-3 sm:gap-4 text-xs font-bold flex-wrap">
                  <div className="flex items-center gap-1.5 text-indigo-700">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-600 shrink-0" /> Bookings
                  </div>
                  <div className="flex items-center gap-1.5 text-emerald-700">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" /> Collections
                  </div>
                  {canViewMargins && (
                    <div className="flex items-center gap-1.5 text-purple-700">
                      <span className="h-2.5 w-2.5 rounded-full bg-purple-500 shrink-0" /> Profit / Loss
                    </div>
                  )}
                </div>
              </div>

              {/* Chart Canvas */}
              {timeSeries.length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-slate-400">
                  No transaction records found for this period.
                </div>
              ) : (
                <div className="relative w-full h-[220px] flex pt-2">
                  <div className="w-12 sm:w-14 h-full flex flex-col justify-between text-[9px] sm:text-[10px] text-slate-400 pr-1.5 sm:pr-2 text-right font-mono select-none shrink-0">
                    {yAxisTicks.map((t) => (
                      <span key={t}>{formatShortRupees(t)}</span>
                    ))}
                  </div>
                  <div className="flex-1 h-full relative border-l border-b border-slate-100 min-w-0 overflow-x-auto">
                    <div className="relative h-full min-w-[420px] sm:min-w-0">
                    {hasNegativeProfit && (
                      <div
                        className="absolute left-0 right-0 border-t border-dashed border-slate-300 pointer-events-none"
                        style={{ top: `${positiveRegionPct}%` }}
                      />
                    )}
                    <div className="absolute inset-0 flex items-stretch justify-around px-0.5 sm:px-1 pt-4">
                      {timeSeries.map((point, idx) => {
                        const bH = maxAmount > 0 && point.bookingValue > 0 ? Math.max(3, (point.bookingValue / maxAmount) * 100) : 0;
                        const cH = maxAmount > 0 && point.collectedAmount > 0 ? Math.max(3, (point.collectedAmount / maxAmount) * 100) : 0;
                        const gp = canViewMargins ? (point.grossProfit ?? 0) : 0;
                        const isNegGp = gp < 0;
                        const pPosH = !isNegGp && gp > 0 && maxAmount > 0 ? Math.max(3, (gp / maxAmount) * 100) : 0;
                        const pNegH = isNegGp && minAbs > 0 ? Math.max(4, (Math.abs(gp) / minAbs) * 100) : 0;
                        const tooltipAlignClass =
                          idx === 0
                            ? "left-0"
                            : idx === timeSeries.length - 1
                            ? "right-0"
                            : "left-1/2 -translate-x-1/2";

                        return (
                          <div
                            key={point.label}
                            tabIndex={0}
                            className="relative flex flex-col items-center h-full group px-0.5 sm:px-1 flex-1 max-w-[55px] cursor-pointer focus:outline-none"
                          >
                            {/* Interactive Hover / Focus Tooltip */}
                            <div
                              className={`pointer-events-none invisible opacity-0 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 transition-opacity duration-150 absolute bottom-full mb-2 ${tooltipAlignClass} z-30 w-48 rounded-lg border border-slate-200 bg-white/95 backdrop-blur-sm p-2.5 shadow-lg text-[11px]`}
                            >
                              <div className="font-bold text-slate-900 border-b border-slate-100 pb-1 mb-1.5">
                                {point.label}
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-1.5 text-slate-600">
                                    <span className="h-2 w-2 rounded-full bg-indigo-500 shrink-0" />
                                    Revenue
                                  </span>
                                  <span className="font-semibold text-slate-900 tabular-nums">
                                    {formatCurrency(point.bookingValue ?? 0)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-1.5 text-slate-600">
                                    <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                                    Collections
                                  </span>
                                  <span className="font-semibold text-slate-900 tabular-nums">
                                    {formatCurrency(point.collectedAmount ?? 0)}
                                  </span>
                                </div>
                                {canViewMargins && (
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-1.5 text-slate-600">
                                      <span
                                        className={`h-2 w-2 rounded-full shrink-0 ${
                                          isNegGp ? "bg-rose-500" : "bg-purple-500"
                                        }`}
                                      />
                                      Profit
                                    </span>
                                    <span
                                      className={`font-semibold tabular-nums ${
                                        isNegGp ? "text-rose-600" : "text-slate-900"
                                      }`}
                                    >
                                      {formatCurrency(gp)}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="flex-1 w-full flex flex-col">
                              <div
                                className="flex items-end gap-0.5 sm:gap-1 w-full justify-center"
                                style={{ height: `${positiveRegionPct}%` }}
                              >
                                <div
                                  className="w-2 sm:w-2.5 bg-indigo-500 rounded-t-sm transition-all duration-300 group-hover:bg-indigo-600"
                                  style={{ height: `${bH}%` }}
                                />
                                <div
                                  className="w-2 sm:w-2.5 bg-emerald-500 rounded-t-sm transition-all duration-300 group-hover:bg-emerald-600"
                                  style={{ height: `${cH}%` }}
                                />
                                {canViewMargins && (
                                  <div
                                    className="w-2 sm:w-2.5 bg-purple-500 rounded-t-sm transition-all duration-300 group-hover:bg-purple-600"
                                    style={{ height: `${pPosH}%` }}
                                  />
                                )}
                              </div>
                              {hasNegativeProfit && (
                                <div
                                  className="flex items-start gap-0.5 sm:gap-1 w-full justify-center"
                                  style={{ height: `${negativeRegionPct}%` }}
                                >
                                  <div className="w-2 sm:w-2.5" />
                                  <div className="w-2 sm:w-2.5" />
                                  {canViewMargins && (
                                    <div
                                      className="w-2 sm:w-2.5 bg-rose-500 rounded-b-sm transition-all duration-300 group-hover:bg-rose-600"
                                      style={{ height: `${pNegH}%` }}
                                    />
                                  )}
                                </div>
                              )}
                            </div>
                            <span className="text-[9px] sm:text-[10px] text-slate-500 font-semibold mt-2 text-center whitespace-nowrap block truncate w-full" title={point.label}>
                              <span className="sm:hidden">{point.label.split(' ')[0]}</span>
                              <span className="hidden sm:inline">{point.label}</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 2-Column Section: CRM Funnel & Top Destinations */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* CRM Funnel */}
              <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Users className="h-4 w-4 text-indigo-600" />
                    <span>CRM Lead Conversion Pipeline</span>
                  </h3>
                  <span className="text-xs text-slate-500 font-medium">
                    Pipeline: {formatCurrency(kpis?.pipelineValue || 0)}
                  </span>
                </div>

                <div className="space-y-3">
                  {(reportData?.salesFunnel || []).map((stage) => (
                    <div key={stage.stage} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                        <span>{stage.label}</span>
                        <span>
                          {stage.count} leads ({stage.conversionPercent}%) • {formatCurrency(stage.value)}
                        </span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-indigo-500 to-indigo-600 rounded-full"
                          style={{ width: `${Math.max(4, Math.min(100, stage.conversionPercent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Top Destinations */}
              <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-emerald-600" />
                    <span>Top Demand Destinations</span>
                  </h3>
                  <span className="text-xs text-slate-500 font-medium">Ranked by revenue</span>
                </div>

                <div className="space-y-2.5">
                  {(reportData?.destinations || []).slice(0, 5).map((dest, i) => (
                    <div
                      key={dest.destination}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex items-center justify-center h-5 w-5 rounded-full bg-indigo-100 text-indigo-700 font-bold text-[10px]">
                          {i + 1}
                        </span>
                        <div>
                          <p className="font-bold text-slate-900">{dest.destination}</p>
                          <p className="text-[11px] text-slate-500">
                            {dest.tripsCount} trips • {dest.bookingsCount} bookings
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-black text-slate-900">{formatCurrency(dest.revenue)}</p>
                        {canViewMargins && (
                          <p className="text-[11px] text-emerald-600 font-semibold">
                            {dest.marginPercent}% margin
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ─── TAB 2: REVENUE & PROFIT ───────────────────────────────────── */}
        {activeTab === "REVENUE" && (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Revenue & Collections Periodic Ledger</h3>
            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-sm shadow-2xs text-slate-600 uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Time Period</th>
                    <th className="px-4 py-3">Bookings Count</th>
                    <th className="px-4 py-3">Gross Booking Value</th>
                    <th className="px-4 py-3">Collections Received</th>
                    {canViewMargins && <th className="px-4 py-3">Gross Profit</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {timeSeries.map((row) => (
                    <tr key={row.dateKey} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-bold text-slate-900">{row.label}</td>
                      <td className="px-4 py-3 text-slate-700">{row.bookingsCount}</td>
                      <td className="px-4 py-3 font-semibold text-indigo-700">{formatCurrency(row.bookingValue)}</td>
                      <td className="px-4 py-3 font-semibold text-emerald-700">{formatCurrency(row.collectedAmount)}</td>
                      {canViewMargins && (
                        <td className={`px-4 py-3 font-semibold ${(row.grossProfit ?? 0) < 0 ? "text-rose-600" : "text-purple-700"}`}>
                          {formatCurrency(row.grossProfit ?? 0)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ─── TAB 3: CRM & FUNNEL ───────────────────────────────────────── */}
        {activeTab === "CRM" && (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">CRM Lead Conversion Stages</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {(reportData?.salesFunnel || []).map((stage) => (
                <div key={stage.stage} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <span className="text-[11px] font-bold uppercase text-indigo-600">{stage.label}</span>
                  <p className="text-2xl font-black text-slate-900">{stage.count}</p>
                  <p className="text-xs text-slate-500 font-medium">Est: {formatCurrency(stage.value)}</p>
                  <p className="text-xs text-emerald-600 font-bold">{stage.conversionPercent}% of total</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ─── TAB 4: DESTINATIONS ───────────────────────────────────────── */}
        {activeTab === "DESTINATIONS" && (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Destination Commercial Performance</h3>
            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-sm shadow-2xs text-slate-600 uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Destination</th>
                    <th className="px-4 py-3">Trips Count</th>
                    <th className="px-4 py-3">Bookings</th>
                    <th className="px-4 py-3">Gross Revenue</th>
                    {canViewMargins && <th className="px-4 py-3">Gross Profit</th>}
                    <th className="px-4 py-3">Avg Booking Value</th>
                    {canViewMargins && <th className="px-4 py-3">Profit Margin</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(reportData?.destinations || []).map((d) => (
                    <tr key={d.destination} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-bold text-slate-900">{d.destination}</td>
                      <td className="px-4 py-3 text-slate-700">{d.tripsCount}</td>
                      <td className="px-4 py-3 text-slate-700">{d.bookingsCount}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{formatCurrency(d.revenue)}</td>
                      {canViewMargins && (
                        <td className={`px-4 py-3 font-semibold ${(d.grossProfit ?? 0) < 0 ? "text-rose-600" : "text-emerald-700"}`}>
                          {formatCurrency(d.grossProfit ?? 0)}
                        </td>
                      )}
                      <td className="px-4 py-3 text-slate-700">{formatCurrency(d.averageBookingValue)}</td>
                      {canViewMargins && <td className="px-4 py-3 font-bold text-purple-700">{d.marginPercent}%</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ─── TAB 5: RECEIVABLES ────────────────────────────────────────── */}
        {activeTab === "RECEIVABLES" && (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Customer Receivables & Outstanding Balances</h3>
                <p className="text-xs text-slate-500">
                  Total Outstanding: <span className="font-bold text-amber-600">{formatCurrency(kpis?.outstandingReceivables || 0)}</span>
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  placeholder="Filter customer, booking #..."
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  className="pl-8 h-8 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-sm shadow-2xs text-slate-600 uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Booking #</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Trip</th>
                    <th className="px-4 py-3">Travel Date</th>
                    <th className="px-4 py-3">Booking Total</th>
                    <th className="px-4 py-3">Paid</th>
                    <th className="px-4 py-3">Balance Due</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(reportData?.receivables || [])
                    .filter(
                      (r) =>
                        r.customerName.toLowerCase().includes(tableSearch.toLowerCase()) ||
                        r.bookingNumber.toLowerCase().includes(tableSearch.toLowerCase())
                    )
                    .map((r) => (
                      <tr key={r.bookingId} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900">{r.bookingNumber}</td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-900">{r.customerName}</p>
                          <p className="text-[11px] text-slate-500">{r.customerPhone}</p>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{r.tripTitle}</td>
                        <td className="px-4 py-3 text-slate-600">{r.travelStartDate || "—"}</td>
                        <td className="px-4 py-3 text-slate-900 font-medium">{formatCurrency(r.totalAmount)}</td>
                        <td className="px-4 py-3 text-emerald-700 font-medium">{formatCurrency(r.paidAmount)}</td>
                        <td className="px-4 py-3 font-bold text-rose-700">{formatCurrency(r.balanceAmount)}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={r.isOverdue ? "OVERDUE" : r.paymentStatus} />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ─── TAB 6: SUPPLIER PAYABLES ──────────────────────────────────── */}
        {canViewPayables && activeTab === "PAYABLES" && (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Supplier Liabilities & Payables</h3>
                <p className="text-xs text-slate-500">
                  Total Outstanding: <span className="font-bold text-rose-600">{formatCurrency(kpis?.supplierOutstanding || 0)}</span>
                </p>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-sm shadow-2xs text-slate-600 uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Payable #</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Service</th>
                    <th className="px-4 py-3">Trip</th>
                    <th className="px-4 py-3">Planned</th>
                    <th className="px-4 py-3">Actual</th>
                    <th className="px-4 py-3">Paid</th>
                    <th className="px-4 py-3">Outstanding</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(reportData?.payables || []).map((p) => (
                    <tr key={p.payableId} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900">{p.payableNumber}</td>
                      <td className="px-4 py-3 font-bold text-slate-900">{p.supplierName}</td>
                      <td className="px-4 py-3 text-slate-700">{p.serviceType}</td>
                      <td className="px-4 py-3 text-slate-700">{p.tripTitle || "—"}</td>
                      <td className="px-4 py-3 text-slate-600">{formatCurrency(p.plannedAmount)}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{formatCurrency(p.actualAmount)}</td>
                      <td className="px-4 py-3 text-emerald-700 font-medium">{formatCurrency(p.paidAmount)}</td>
                      <td className="px-4 py-3 font-bold text-rose-700">{formatCurrency(p.outstandingAmount)}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={p.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ─── TAB 7: CUSTOMERS ──────────────────────────────────────────── */}
        {activeTab === "CUSTOMERS" && (
          <div className="space-y-6">
            {/* Customer Retention KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3.5">
              <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase text-slate-500 truncate block">Total Customer Base</span>
                <p className="text-lg sm:text-2xl font-black text-slate-900 truncate">{reportData?.customers.totalCustomers || 0}</p>
              </div>
              <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase text-indigo-600 truncate block">Repeat Customers</span>
                <p className="text-lg sm:text-2xl font-black text-indigo-700 truncate">{reportData?.customers.repeatCustomers || 0}</p>
              </div>
              <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase text-emerald-600 truncate block">Repeat Booking Rate</span>
                <p className="text-lg sm:text-2xl font-black text-emerald-700 truncate">{reportData?.customers.repeatRatePercent || 0}%</p>
              </div>
              <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1 min-w-0">
                <span className="text-[10px] sm:text-[11px] font-bold uppercase text-purple-600 truncate block">Average Customer LTV</span>
                <p className="text-base sm:text-2xl font-black text-purple-700 truncate" title={formatCurrency(reportData?.customers.averageCustomerLTV || 0)}>
                  {formatCurrency(reportData?.customers.averageCustomerLTV || 0)}
                </p>
              </div>
            </div>

            {/* Top VIP Spenders Table */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900">Top VIP Customers by Lifetime Value (LTV)</h3>
              <div className="overflow-x-auto max-h-[360px] overflow-y-auto overscroll-contain">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-sm shadow-2xs text-slate-600 uppercase font-bold border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Customer Name</th>
                      <th className="px-4 py-3">Phone</th>
                      <th className="px-4 py-3">City</th>
                      <th className="px-4 py-3">Completed Bookings</th>
                      <th className="px-4 py-3">Total Lifetime Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(reportData?.customers.topCustomers || []).map((c) => (
                      <tr key={c.customerId} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-bold text-slate-900">{c.name}</td>
                        <td className="px-4 py-3 text-slate-700">{c.phone}</td>
                        <td className="px-4 py-3 text-slate-600">{c.city || "—"}</td>
                        <td className="px-4 py-3 font-medium text-slate-800">{c.totalBookings}</td>
                        <td className="px-4 py-3 font-bold text-emerald-700">{formatCurrency(c.totalSpent)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
