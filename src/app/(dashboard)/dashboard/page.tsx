"use client";

import { CommunicationHealthCard } from "@/components/dashboard/communication-health-card";
import { CrmActionSummary } from "@/components/dashboard/crm-action-summary";
import { DateRangeFilter } from "@/components/dashboard/date-range-filter";
import { KpiCards } from "@/components/dashboard/kpi-cards";
import { PipelineHealthCard } from "@/components/dashboard/pipeline-health-card";
import { ReceivablesPayablesCard } from "@/components/dashboard/receivables-payables-card";
import { RevenueChart } from "@/components/dashboard/revenue-chart";
import { SalesFunnelCard } from "@/components/dashboard/sales-funnel-card";
import { TodaysFollowUpsCard } from "@/components/dashboard/todays-follow-ups-card";
import { TopDestinationsCustomersCard } from "@/components/dashboard/top-destinations-customers-card";
import { UpcomingTripsList } from "@/components/dashboard/upcoming-trips-list";
import { QuickLogModal } from "@/components/enquiries/quick-log-modal";
import { Button } from "@/components/ui/button";
import {
  DashboardApiResponse,
  dashboardClient,
  DashboardCRMApiResponse,
  DashboardFinanceApiResponse,
  DashboardOperationsApiResponse,
  enquiryClient,
  EnquiryWithRelations,
} from "@/lib/api-client";
import { CRMUpcomingFollowUpItem } from "@/lib/services/dashboard-service";
import { DashboardPreset } from "@/lib/validation/dashboard-schema";
import {
  AlertCircle,
  Calendar,
  Clock,
  Compass,
  FileDown,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

export default function DashboardPage() {
  const router = useRouter();
  const { isLoading: authLoading, currentUser, isAgencyOwner, hasStaffPermission } = useAuth();
  const isAuthReady = !authLoading && Boolean(currentUser.id);
  const canViewFinance = isAuthReady && (isAgencyOwner || hasStaffPermission("FINANCE", "view"));
  const canExportDashboard = isAuthReady && (isAgencyOwner || hasStaffPermission("DASHBOARD", "export"));
  const canViewFollowUps = isAuthReady && (isAgencyOwner || hasStaffPermission("FOLLOW_UPS", "view"));

  // Filter state
  const [preset, setPreset] = React.useState<DashboardPreset>("THIS_YEAR");
  const [startDate, setStartDate] = React.useState<string | undefined>(undefined);
  const [endDate, setEndDate] = React.useState<string | undefined>(undefined);

  // Data state
  const [data, setData] = React.useState<DashboardApiResponse | null>(null);
  const [financeData, setFinanceData] = React.useState<DashboardFinanceApiResponse | null>(null);
  const [opsData, setOpsData] = React.useState<DashboardOperationsApiResponse | null>(null);
  const [crmData, setCrmData] = React.useState<DashboardCRMApiResponse | null>(null);

  const [loading, setLoading] = React.useState(true);
  const [crmLoading, setCrmLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [crmError, setCrmError] = React.useState<string | null>(null);

  // Request race-condition mitigation refs
  const dashboardRequestIdRef = React.useRef(0);
  const crmRequestIdRef = React.useRef(0);

  // Quick Log modal state
  const [quickLogEnquiry, setQuickLogEnquiry] = React.useState<EnquiryWithRelations | null>(null);
  const [quickLogFollowUpId, setQuickLogFollowUpId] = React.useState<string | null>(null);
  const [isQuickLogOpen, setIsQuickLogOpen] = React.useState(false);
  const [loadingEnquiryId, setLoadingEnquiryId] = React.useState<string | null>(null);

  // Contextual date & greeting in Asia/Kolkata
  const formattedTodayDate = React.useMemo(() => {
    try {
      return new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        weekday: "long",
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date());
    } catch {
      return new Date().toLocaleDateString("en-IN");
    }
  }, []);

  const greeting = React.useMemo(() => {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      hour12: false,
    }).format(new Date());
    const hour = Number.parseInt(hourStr, 10) % 24;
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  const fetchDashboardData = React.useCallback(
    async (isSilent = false) => {
      if (!isAuthReady) return;
      const requestId = ++dashboardRequestIdRef.current;
      try {
        if (!isSilent) setLoading(true);
        setError(null);

        const filter = { preset, startDate, endDate };

        const [summaryRes, finRes, opsRes] = await Promise.allSettled([
          dashboardClient.getSummary(filter),
          canViewFinance ? dashboardClient.getFinance(filter) : Promise.resolve(null),
          dashboardClient.getOperations(15),
        ]);

        if (requestId !== dashboardRequestIdRef.current) return;

        if (summaryRes.status === "fulfilled") {
          setData(summaryRes.value);
        } else {
          throw summaryRes.reason;
        }

        if (finRes.status === "fulfilled") {
          setFinanceData(finRes.value);
        }

        if (opsRes.status === "fulfilled") {
          setOpsData(opsRes.value);
        }
      } catch (err: any) {
        if (requestId !== dashboardRequestIdRef.current) return;
        console.error("Dashboard fetch error:", err);
        setError(err.message || "Failed to load authoritative dashboard metrics.");
        if (!isSilent) toast.error("Could not refresh dashboard data.");
      } finally {
        if (requestId === dashboardRequestIdRef.current && !isSilent) {
          setLoading(false);
        }
      }
    },
    [preset, startDate, endDate, isAuthReady, canViewFinance]
  );

  const fetchCrmData = React.useCallback(
    async (isSilent = false) => {
      if (!isAuthReady) return;
      if (!canViewFollowUps) {
        setCrmData(null);
        setCrmError(null);
        setCrmLoading(false);
        return;
      }
      const requestId = ++crmRequestIdRef.current;
      try {
        if (!isSilent) setCrmLoading(true);
        setCrmError(null);

        const res = await dashboardClient.getCRM();

        if (requestId !== crmRequestIdRef.current) return;

        setCrmData(res);
        setCrmError(null);
      } catch (err: any) {
        if (requestId !== crmRequestIdRef.current) return;
        console.error("Dashboard CRM fetch error:", err);
        setCrmError(err?.message || "Failed to load CRM follow-ups.");
      } finally {
        if (requestId === crmRequestIdRef.current && !isSilent) {
          setCrmLoading(false);
        }
      }
    },
    [isAuthReady, canViewFollowUps]
  );

  const handleQuickLog = async (item: CRMUpcomingFollowUpItem) => {
    try {
      setLoadingEnquiryId(item.enquiryId);
      const res = await enquiryClient.getEnquiry(item.enquiryId);
      if (res.success && res.data) {
        setQuickLogEnquiry(res.data);
        setQuickLogFollowUpId(item.id || null);
        setIsQuickLogOpen(true);
      } else {
        toast.error(res.error?.message || "Failed to load enquiry details for logging.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to load enquiry details.");
    } finally {
      setLoadingEnquiryId(null);
    }
  };

  const handleQuickLogSuccess = async () => {
    await Promise.allSettled([fetchCrmData(true), fetchDashboardData(true)]);
  };

  React.useEffect(() => {
    if (!isAuthReady) return;
    fetchDashboardData();
  }, [isAuthReady, fetchDashboardData]);

  React.useEffect(() => {
    fetchCrmData();
  }, [fetchCrmData]);

  const handleRefresh = async () => {
    toast.info("Refreshing live dashboard metrics...");
    await Promise.allSettled([fetchDashboardData(false), fetchCrmData(false)]);
    toast.success("Dashboard metrics updated.");
  };

  const handlePresetChange = (newPreset: DashboardPreset) => {
    setPreset(newPreset);
    setStartDate(undefined);
    setEndDate(undefined);
  };

  const handleCustomRangeChange = (start: string, end: string) => {
    setPreset("CUSTOM_RANGE");
    setStartDate(start);
    setEndDate(end);
  };

  return (
    <div className="flex flex-col w-full min-w-0 overflow-x-hidden min-h-[calc(100vh-64px)] bg-slate-50/50 pb-6 md:pb-8">
      <div className="max-w-[1550px] w-full min-w-0 mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-4 space-y-4">
        {/* 1. Executive Command Header + Global Period Filter */}
        <div className="bg-white border border-slate-200/80 rounded-2xl px-3.5 py-3 sm:px-5 sm:py-3.5 shadow-2xs relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-full bg-gradient-to-l from-teal-50/70 via-indigo-50/20 to-transparent pointer-events-none" />

          <div className="flex flex-col gap-3 relative z-10 min-w-0">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 min-w-0">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800 bg-teal-50 border border-teal-200/80 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <Sparkles className="h-3 w-3 text-teal-600" />
                    <span>Command Center</span>
                  </span>
                  <span className="text-xs text-slate-500 font-medium flex items-center gap-1">
                    <Calendar className="h-3 w-3 text-slate-400" />
                    <span>{formattedTodayDate}</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-900">
                    {greeting}, Travel Desk
                  </h1>
                  <p className="text-xs text-slate-500 hidden md:inline">
                    Bookings, collections, conversion funnel, and CRM follow-ups
                  </p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <Button
                  onClick={() => router.push("/enquiries/new")}
                  className="text-white font-semibold text-xs h-8 px-3 rounded-lg shadow-xs gap-1.5 cursor-pointer transition-all hover:shadow-sm"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Enquiry</span>
                </Button>

                <Button
                  variant="outline"
                  onClick={() => router.push("/follow-ups")}
                  className="text-xs h-8 px-2.5 rounded-lg border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 cursor-pointer font-medium"
                >
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  <span className="hidden sm:inline">Follow-ups</span>
                </Button>

                <Button
                  variant="outline"
                  onClick={() => router.push("/trips")}
                  className="text-xs h-8 px-2.5 rounded-lg border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 cursor-pointer font-medium"
                >
                  <Compass className="h-3.5 w-3.5 text-slate-500" />
                  <span className="hidden sm:inline">Trips</span>
                </Button>

                {canExportDashboard && (
                  <Button
                    variant="outline"
                    onClick={() => window.open(dashboardClient.getExportUrl({ preset, startDate, endDate }), "_blank")}
                    className="text-xs h-8 px-2.5 rounded-lg border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 cursor-pointer font-medium"
                    title="Export dashboard metrics to CSV"
                  >
                    <FileDown className="h-3.5 w-3.5 text-slate-500" />
                    <span className="hidden sm:inline">Export</span>
                  </Button>
                )}

                <Button
                  variant="outline"
                  onClick={handleRefresh}
                  className="text-xs h-8 px-2.5 rounded-lg border-slate-200 text-slate-700 hover:bg-slate-50 gap-1.5 cursor-pointer font-medium"
                  title="Refresh live dashboard metrics"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
                  <span className="hidden sm:inline">Refresh</span>
                </Button>
              </div>
            </div>

            {/* Integrated Period Filter Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2 w-2 rounded-full bg-indigo-600 shrink-0" />
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Reporting Window &amp; Executive KPIs
                </span>
              </div>
              <DateRangeFilter
                preset={preset}
                startDate={startDate}
                endDate={endDate}
                onPresetChange={handlePresetChange}
                onCustomRangeChange={handleCustomRangeChange}
                loading={loading}
              />
            </div>
          </div>
        </div>

        {/* Global Reporting Error Banner */}
        {error && !loading && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-rose-800 flex items-center justify-between shadow-2xs">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => fetchDashboardData()}>
              Retry
            </Button>
          </div>
        )}

        {/* 2. Primary Executive KPI Row */}
        <KpiCards
          summary={data?.summary}
          overdueCount={crmData?.followUps?.overdueCount}
          dueTodayCount={crmData?.followUps?.dueTodayCount}
          loading={loading}
        />

        {/* 3. Compact Live Sales Triage Radar */}
        <CrmActionSummary
          overdueCount={crmData?.followUps?.overdueCount}
          dueTodayCount={crmData?.followUps?.dueTodayCount}
          upcomingCount={crmData?.followUps?.upcomingCount}
          uncontactedLeadsCount={crmData?.followUps?.uncontactedLeadsCount}
          staleLeadsCount={crmData?.followUps?.staleLeadsCount}
          urgentEnquiriesCount={crmData?.followUps?.urgentEnquiriesCount}
          crmLoading={crmLoading}
          crmError={crmError}
          onRetryCrm={() => fetchCrmData()}
        />

        {/* 4. Balanced Analytics Bento: Revenue + Velocity Strip (2 cols) | Conversion Funnel (1 col) */}
        <div className="grid gap-4 grid-cols-1 xl:grid-cols-3 items-stretch">
          <div className="xl:col-span-2 min-w-0 flex flex-col gap-4">
            <RevenueChart analytics={data?.revenueTrend} loading={loading} />
            <PipelineHealthCard summary={data?.summary} funnel={data?.funnel} loading={loading} />
          </div>

          <div className="xl:col-span-1 min-w-0">
            <SalesFunnelCard funnel={data?.funnel} loading={loading} />
          </div>
        </div>

        {/* 5. Operational Radar & Follow-Up Obligations (Equal-height Bento) */}
        <div className="grid gap-4 grid-cols-1 xl:grid-cols-3 items-stretch">
          <div className="xl:col-span-2 min-w-0">
            <TodaysFollowUpsCard
              followUps={crmData?.followUps}
              loading={crmLoading}
              error={crmError}
              onRetry={() => fetchCrmData()}
              onQuickLog={handleQuickLog}
              loadingEnquiryId={loadingEnquiryId}
            />
          </div>

          <div className="xl:col-span-1 min-w-0">
            <UpcomingTripsList trips={opsData?.upcomingDepartures} loading={loading} />
          </div>
        </div>

        {/* 6. Business Intelligence & Communication Channels (Balanced 3-Col Bento) */}
        <div className="grid gap-4 grid-cols-1 xl:grid-cols-3 items-stretch">
          <div className="xl:col-span-2 min-w-0">
            <TopDestinationsCustomersCard
              destinations={data?.destinations}
              customers={data?.customers}
              loading={loading}
            />
          </div>
          <div className="xl:col-span-1 min-w-0">
            <CommunicationHealthCard
              communication={data?.summary.communication}
              loading={loading}
            />
          </div>
        </div>

        {/* 7. Detailed Receivables & Supplier Payables Ledger */}
        {financeData && (
          <ReceivablesPayablesCard
            receivables={financeData?.receivables}
            payables={financeData?.payables}
            loading={loading}
          />
        )}
      </div>

      {/* Quick Log Modal for CRM follow-ups */}
      <QuickLogModal
        enquiry={quickLogEnquiry}
        initialFollowUpId={quickLogFollowUpId}
        isOpen={isQuickLogOpen}
        onClose={() => {
          setIsQuickLogOpen(false);
          setQuickLogEnquiry(null);
          setQuickLogFollowUpId(null);
        }}
        onSuccess={handleQuickLogSuccess}
      />
    </div>
  );
}
