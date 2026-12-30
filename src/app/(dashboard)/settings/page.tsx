"use client";

import { InvoiceSettingsCard } from "@/components/settings/invoice-settings-card";
import { MetaLeadAdsCard } from "@/components/settings/meta-lead-ads-card";
import { useAuth } from "@/context/auth-context";
import { OwnerRestrictedCard } from "@/components/shared/owner-restricted-card";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { ReadOnlyModeDialog } from "@/components/shared/read-only-mode-dialog";
import { Badge } from "@/components/ui/badge";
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
import {
communicationClient,
CommunicationLogItem,
CommunicationSettings,
} from "@/lib/api-client/communication-client";
import {
taxClient,
TaxRateItem
} from "@/lib/api-client/tax-client";
import { GstTreatment,TaxMode } from "@prisma/client";
import {
Building2,
Check,
CheckCircle2,
HelpCircle,
Image as ImageIcon,
Lock,
MessageSquare,
Percent,
Receipt,
RotateCw,
ShieldCheck,
Sliders,
Sparkles,
Trash2,
Upload,
Users,
Zap
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { TeamManagementPanel } from "@/components/team/team-management-panel";

export default function SettingsPage() {
  const { isAgencyOwner, isAgencyStaff, hasStaffPermission } = useAuth();

  const isViewAllowed =
    isAgencyOwner ||
    (isAgencyStaff &&
      (hasStaffPermission("SETTINGS", "view") ||
        hasStaffPermission("TEAM", "view") ||
        hasStaffPermission("INTEGRATIONS", "view")));

  if (!isViewAllowed) {
    return (
      <div className="max-w-7xl mx-auto p-4 sm:p-6">
        <OwnerRestrictedCard
          featureName="Agency Settings"
          badgeText="Access Restricted"
          description="You do not have permission to view this section. Please contact your Agency Owner to request access."
        />
      </div>
    );
  }

  return <SettingsPageContent />;
}

function SettingsPageContent() {
  const { isAgencyOwner, isAgencyStaff, hasStaffPermission } = useAuth();
  const canViewGeneralSettings = isAgencyOwner || (isAgencyStaff && hasStaffPermission("SETTINGS", "view"));
  const canUpdateSettings = isAgencyOwner || hasStaffPermission("SETTINGS", "update");
  const canDeleteSettings = isAgencyOwner || hasStaffPermission("SETTINGS", "delete");
  const canViewTaxProfile = isAgencyOwner || hasStaffPermission("SETTINGS", "legalTaxProfile");
  const canUpdateTaxProfile =
    isAgencyOwner ||
    (hasStaffPermission("SETTINGS", "update") && hasStaffPermission("SETTINGS", "legalTaxProfile"));
  const canViewTeam = isAgencyOwner || hasStaffPermission("TEAM", "view");
  const canViewIntegrations =
    isAgencyOwner || (isAgencyStaff && hasStaffPermission("INTEGRATIONS", "view"));
  const canManageIntegrations =
    isAgencyOwner || (isAgencyStaff && hasStaffPermission("INTEGRATIONS", "update"));
  const canDisconnectIntegrations =
    isAgencyOwner || (isAgencyStaff && hasStaffPermission("INTEGRATIONS", "delete"));

  const { isFeatureAllowed, overview, isReadOnly: isCentralReadOnly, readOnlyReason, refreshSubscription } = useSubscription();
  const [activeTab, setActiveTab] = React.useState<"communication" | "tax" | "branding" | "team" | "integrations">(
    canViewGeneralSettings
      ? "communication"
      : canViewTeam
        ? "team"
        : "integrations"
  );

  // Sync tab with URL search parameter if present and permitted
  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam === "integrations" && canViewIntegrations) {
        setActiveTab("integrations");
      } else if (tabParam === "team" && canViewTeam) {
        setActiveTab("team");
      } else if (tabParam === "tax" && canViewTaxProfile) {
        setActiveTab("tax");
      } else if ((tabParam === "branding" || tabParam === "communication") && canViewGeneralSettings) {
        setActiveTab(tabParam);
      } else if (!canViewGeneralSettings && canViewTeam) {
        setActiveTab("team");
      } else if (!canViewGeneralSettings && !canViewTeam && canViewIntegrations) {
        setActiveTab("integrations");
      }
    }
  }, [canViewGeneralSettings, canViewTaxProfile, canViewTeam, canViewIntegrations]);
  const [settings, setSettings] = React.useState<CommunicationSettings | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [runningSweep, setRunningSweep] = React.useState(false);

  // Logo & Branding state
  const [logoAllowed, setLogoAllowed] = React.useState(true);
  const [agencyLogoUrl, setAgencyLogoUrl] = React.useState<string | null>(null);
  const [selectedLogoFile, setSelectedLogoFile] = React.useState<File | null>(null);
  const [selectedLogoPreview, setSelectedLogoPreview] = React.useState<string | null>(null);
  const [savingLogo, setSavingLogo] = React.useState(false);
  const [confirmRemoveLogoOpen, setConfirmRemoveLogoOpen] = React.useState(false);
  const [showReadOnlyDialog, setShowReadOnlyDialog] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Sync logo entitlement and URL from central subscription context
  React.useEffect(() => {
    const isLogoEntitled = isFeatureAllowed("CUSTOM_AGENCY_LOGO");
    setLogoAllowed(isLogoEntitled);

    if (overview?.logo?.customLogoUrl) {
      setAgencyLogoUrl(overview.logo.customLogoUrl);
    } else if (overview?.agency?.logo) {
      setAgencyLogoUrl(overview.agency.logo);
    } else {
      setAgencyLogoUrl(null);
    }
  }, [isFeatureAllowed, overview]);

  // Tax Profile state
  const [taxRates, setTaxRates] = React.useState<TaxRateItem[]>([]);
  const [loadingTax, setLoadingTax] = React.useState(false);
  const [savingTax, setSavingTax] = React.useState(false);
  const [isGstRegistered, setIsGstRegistered] = React.useState(false);
  const [gstin, setGstin] = React.useState("");
  const [legalBusinessName, setLegalBusinessName] = React.useState("");
  const [registeredAddress, setRegisteredAddress] = React.useState("");
  const [state, setState] = React.useState("");
  const [stateCode, setStateCode] = React.useState("");
  const [defaultTaxMode, setDefaultTaxMode] = React.useState<TaxMode>(TaxMode.EXCLUSIVE);
  const [defaultGstRate, setDefaultGstRate] = React.useState<number>(0);
  const [defaultGstTreatment, setDefaultGstTreatment] = React.useState<GstTreatment>(GstTreatment.INTRA_STATE);

  // Form states
  const [emailEnabled, setEmailEnabled] = React.useState(true);
  const [whatsappEnabled, setWhatsappEnabled] = React.useState(true);
  const [defaultSenderName, setDefaultSenderName] = React.useState("");
  const [defaultSenderEmail, setDefaultSenderEmail] = React.useState("");
  const [autoQuotationSent, setAutoQuotationSent] = React.useState(true);
  const [autoBookingConfirmed, setAutoBookingConfirmed] = React.useState(true);
  const [autoPaymentReminders, setAutoPaymentReminders] = React.useState(true);
  const [autoTravelReminders, setAutoTravelReminders] = React.useState(true);
  const [autoFeedbackRequests, setAutoFeedbackRequests] = React.useState(true);
  const [paymentReminderDays, setPaymentReminderDays] = React.useState<number | string>(3);
  const [travelReminderDays, setTravelReminderDays] = React.useState<number | string>(3);

  // Recent logs
  const [recentLogs, setRecentLogs] = React.useState<CommunicationLogItem[]>([]);
  const [loadingLogs, setLoadingLogs] = React.useState(false);

  const fetchSettings = React.useCallback(async (isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      const data = await communicationClient.getSettings();
      setSettings(data);
      setEmailEnabled(data.emailEnabled);
      setWhatsappEnabled(data.whatsappEnabled);
      setDefaultSenderName(data.defaultSenderName || "");
      setDefaultSenderEmail(data.defaultSenderEmail || "");
      setAutoQuotationSent(data.autoQuotationSent);
      setAutoBookingConfirmed(data.autoBookingConfirmed);
      setAutoPaymentReminders(data.autoPaymentReminders);
      setAutoTravelReminders(data.autoTravelReminders);
      setAutoFeedbackRequests(data.autoFeedbackRequests);
      setPaymentReminderDays(data.paymentReminderDays || 3);
      setTravelReminderDays(data.travelReminderDays || 3);
    } catch (err: any) {
      toast.error("Failed to load communication settings", {
        description: err?.message || "Please refresh to try again.",
      });
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      toast.error("File exceeds 2MB limit. Please choose a smaller image.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    const allowedTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      toast.error("Unsupported format. Please select a PNG, JPEG, or WEBP image.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (selectedLogoPreview) {
      URL.revokeObjectURL(selectedLogoPreview);
    }

    setSelectedLogoFile(file);
    setSelectedLogoPreview(URL.createObjectURL(file));
  };

  const handleCancelSelectedFile = () => {
    if (selectedLogoPreview) {
      URL.revokeObjectURL(selectedLogoPreview);
    }
    setSelectedLogoFile(null);
    setSelectedLogoPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleUploadLogo = async () => {
    if (isCentralReadOnly) {
      setShowReadOnlyDialog(true);
      return;
    }
    if (!logoAllowed) {
      toast.error("Logo upload is currently unavailable.");
      return;
    }
    if (!selectedLogoFile) {
      toast.error("Please select a logo image file to upload.");
      return;
    }

    setSavingLogo(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedLogoFile);

      const res = await fetch("/api/agency/logo", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to upload agency logo.");
      }

      setAgencyLogoUrl(json.data.logo);
      handleCancelSelectedFile();
      await refreshSubscription();
      toast.success("Custom agency logo uploaded successfully!");
    } catch (err: any) {
      toast.error(err.message || "Failed to upload agency logo.");
    } finally {
      setSavingLogo(false);
    }
  };

  const handleConfirmRemoveLogo = async () => {
    if (isCentralReadOnly) {
      setShowReadOnlyDialog(true);
      return;
    }
    if (!logoAllowed) {
      toast.error("Logo upload is currently unavailable.");
      return;
    }

    setSavingLogo(true);
    try {
      const res = await fetch("/api/agency/logo", {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to remove agency logo.");
      }

      setAgencyLogoUrl(null);
      setConfirmRemoveLogoOpen(false);
      handleCancelSelectedFile();
      await refreshSubscription();
      toast.success("Custom agency logo removed.");
    } catch (err: any) {
      toast.error(err.message || "Failed to remove agency logo.");
    } finally {
      setSavingLogo(false);
    }
  };

  const fetchLogs = React.useCallback(async (isSilent = false) => {
    try {
      if (!isSilent) setLoadingLogs(true);
      const res = await communicationClient.listLogs({ limit: 10 });
      setRecentLogs(res.data);
    } catch {
      // safe fallback
    } finally {
      if (!isSilent) setLoadingLogs(false);
    }
  }, []);

  const fetchTaxData = React.useCallback(async (isSilent = false) => {
    try {
      setLoadingTax(true);
      const [profileData, ratesData] = await Promise.all([
        taxClient.getTaxProfile(),
        taxClient.listTaxRates(),
      ]);
      setTaxRates(ratesData);
      setIsGstRegistered(profileData.isGstRegistered);
      setGstin(profileData.gstin || "");
      setLegalBusinessName(profileData.legalBusinessName || "");
      setRegisteredAddress(profileData.registeredAddress || "");
      setState(profileData.state || "");
      setStateCode(profileData.stateCode || "");
      setDefaultTaxMode(profileData.defaultTaxMode || TaxMode.EXCLUSIVE);
      setDefaultGstRate(profileData.defaultGstRate || 0);
      setDefaultGstTreatment(profileData.defaultGstTreatment || GstTreatment.INTRA_STATE);
    } catch (err: any) {
      toast.error("Failed to load tax profile", {
        description: err?.message || "Please refresh to try again.",
      });
    } finally {
      setLoadingTax(false);
    }
  }, []);

  React.useEffect(() => {
    if (canViewGeneralSettings) {
      fetchSettings();
      fetchLogs();
    } else {
      setLoading(false);
    }
    if (canViewTaxProfile) {
      fetchTaxData();
    }
  }, [canViewGeneralSettings, canViewTaxProfile, fetchSettings, fetchLogs, fetchTaxData]);

  const handleSaveTaxProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingTax(true);
      const updated = await taxClient.updateTaxProfile({
        isGstRegistered,
        gstin: isGstRegistered ? gstin.trim() : null,
        legalBusinessName: isGstRegistered ? legalBusinessName.trim() : null,
        registeredAddress: registeredAddress.trim() || null,
        state: state.trim() || null,
        stateCode: stateCode.trim() || null,
        defaultTaxMode,
        defaultGstRate: Number(defaultGstRate) || 0,
        defaultGstTreatment: defaultGstTreatment,
      });
      setIsGstRegistered(updated.isGstRegistered);
      setGstin(updated.gstin || "");
      setLegalBusinessName(updated.legalBusinessName || "");
      setRegisteredAddress(updated.registeredAddress || "");
      setState(updated.state || "");
      setStateCode(updated.stateCode || "");
      setDefaultTaxMode(updated.defaultTaxMode);
      setDefaultGstRate(updated.defaultGstRate);
      setDefaultGstTreatment(updated.defaultGstTreatment);
      toast.success("Tax profile saved successfully", {
        description: "Commercial tax defaults for new quotations have been updated.",
      });
    } catch (err: any) {
      toast.error("Failed to save tax profile", {
        description: err?.message || "An error occurred while saving.",
      });
    } finally {
      setSavingTax(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const updated = await communicationClient.updateSettings({
        emailEnabled,
        whatsappEnabled,
        defaultSenderName: defaultSenderName.trim() || null,
        defaultSenderEmail: defaultSenderEmail.trim() || null,
        autoQuotationSent,
        autoBookingConfirmed,
        autoPaymentReminders,
        autoTravelReminders,
        autoFeedbackRequests,
        paymentReminderDays: Number(paymentReminderDays) || 3,
        travelReminderDays: Number(travelReminderDays) || 3,
      });
      setSettings(updated);
      toast.success("Settings saved successfully", {
        description: "Communication channels and automation rules have been updated.",
      });
    } catch (err: any) {
      toast.error("Failed to save settings", {
        description: err?.message || "An error occurred while saving.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRunSweep = async () => {
    try {
      setRunningSweep(true);
      const res = await communicationClient.runAutomation("all");
      toast.success("Automation sweep completed", {
        description: `Dispatched ${res.summary.totalDispatched} notifications (${res.summary.paymentRemindersSent} payments, ${res.summary.travelRemindersSent} departures, ${res.summary.feedbackRequestsSent} feedbacks).`,
      });
      fetchLogs(true);
    } catch (err: any) {
      toast.error("Automation sweep failed", {
        description: err?.message || "Failed to trigger reminder scan.",
      });
    } finally {
      setRunningSweep(false);
    }
  };

  const handleResend = async (id: string) => {
    try {
      toast.info("Retrying communication dispatch...");
      await communicationClient.resend(id);
      toast.success("Communication resent successfully");
      fetchLogs(true);
    } catch (err: any) {
      toast.error("Failed to resend communication", {
        description: err?.message || "Error resending.",
      });
    }
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-50/50 pb-12">
      <div className="max-w-[1550px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6">
        <PageHeader
          title="Settings & Integrations"
          description="Manage communication channels, automated customer alerts, and email branding."
          breadcrumbs={[{ label: "Settings" }]}
          primaryAction={
            canViewGeneralSettings && canUpdateSettings
              ? {
                  label: runningSweep ? "Running Sweep..." : "Run Automation Sweep",
                  onClick: handleRunSweep,
                  icon: Zap,
                }
              : undefined
          }
        />

        <div className="max-w-6xl w-full mx-auto space-y-6">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto no-scrollbar scrollbar-none flex-nowrap pb-px">
          {canViewGeneralSettings && (
            <button
              onClick={() => setActiveTab("communication")}
              className={`px-3 sm:px-4 py-2 sm:py-2.5 font-bold text-xs flex items-center gap-2 border-b-2 transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === "communication"
                  ? "border-indigo-600 text-indigo-600 bg-indigo-50/30 rounded-t-lg"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              <MessageSquare className="h-4 w-4 shrink-0" />
              WhatsApp & Email Automation
            </button>
          )}
          {canViewTaxProfile && (
            <button
              onClick={() => setActiveTab("tax")}
              className={`px-3 sm:px-4 py-2 sm:py-2.5 font-bold text-xs flex items-center gap-2 border-b-2 transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === "tax"
                  ? "border-indigo-600 text-indigo-600 bg-indigo-50/30 rounded-t-lg"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              <Receipt className="h-4 w-4 shrink-0" />
              Agency Tax & GST Profile
            </button>
          )}
          {canViewGeneralSettings && (
            <button
              onClick={() => setActiveTab("branding")}
              className={`px-3 sm:px-4 py-2 sm:py-2.5 font-bold text-xs flex items-center gap-2 border-b-2 transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === "branding"
                  ? "border-indigo-600 text-indigo-600 bg-indigo-50/30 rounded-t-lg"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              <ImageIcon className="h-4 w-4 shrink-0" />
              Agency Branding & Logo
            </button>
          )}
          {canViewTeam && (
            <button
              onClick={() => setActiveTab("team")}
              className={`px-3 sm:px-4 py-2 sm:py-2.5 font-bold text-xs flex items-center gap-2 border-b-2 transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === "team"
                  ? "border-indigo-600 text-indigo-600 bg-indigo-50/30 rounded-t-lg"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              Team & Staff Roles
            </button>
          )}
          {canViewIntegrations && (
            <button
              onClick={() => setActiveTab("integrations")}
              className={`px-3 sm:px-4 py-2 sm:py-2.5 font-bold text-xs flex items-center gap-2 border-b-2 transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === "integrations"
                  ? "border-indigo-600 text-indigo-600 bg-indigo-50/30 rounded-t-lg"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Integrations
            </button>
          )}
        </div>

        {activeTab === "integrations" ? (
          canViewIntegrations ? (
            <MetaLeadAdsCard
              isReadOnly={isCentralReadOnly}
              canManage={canManageIntegrations}
              canDisconnect={canDisconnectIntegrations}
            />
          ) : (
            <OwnerRestrictedCard
              featureName="Meta Lead Ads Integration"
              badgeText="Access Restricted"
              description="You do not have permission to view Facebook & Instagram Lead Ads integration settings. Please contact your Agency Owner to request access."
            />
          )
        ) : activeTab === "communication" ? (
          loading && !settings ? (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 flex flex-col items-center justify-center space-y-3">
              <RotateCw className="h-8 w-8 text-indigo-600 animate-spin" />
              <p className="text-xs font-semibold text-slate-500">Loading communication configuration...</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Left 2 Cols: Form */}
              <div className="lg:col-span-2 space-y-6">
                <form onSubmit={handleSaveSettings} className="space-y-6">
                  {/* Communication Channels Box */}
                  <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 shadow-2xs space-y-5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0">
                          <Sliders className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">Communication Channels</h3>
                          <p className="text-xs text-slate-500">Enable or disable outbound notification delivery</p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4">
                      {/* WhatsApp Toggle */}
                      <div
                        onClick={() => setWhatsappEnabled(!whatsappEnabled)}
                        className={`p-3 sm:p-4 rounded-xl border transition-all cursor-pointer flex items-start gap-3 ${
                          whatsappEnabled
                            ? "bg-emerald-50/40 border-emerald-200 shadow-2xs"
                            : "bg-slate-50 border-slate-200 opacity-60"
                        }`}
                      >
                        <div
                          className={`h-8 w-8 sm:h-9 sm:w-9 rounded-lg flex items-center justify-center font-bold shrink-0 mt-0.5 ${
                            whatsappEnabled ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-500"
                          }`}
                        >
                          <MessageSquare className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-slate-900">WhatsApp Delivery</span>
                            <span
                              className={`text-[9px] sm:text-[10px] font-extrabold uppercase px-1.5 sm:px-2 py-0.5 rounded-md shrink-0 ${
                                whatsappEnabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
                              }`}
                            >
                              {whatsappEnabled ? "ACTIVE" : "DISABLED"}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                            Sends structured WhatsApp template updates and instant itinerary links.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Sender Profile */}
                    <div className="pt-2 grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Default Sender Name</label>
                        <Input
                          value={defaultSenderName}
                          onChange={(e) => setDefaultSenderName(e.target.value)}
                          placeholder="e.g. Acme Holidays & Travel"
                          className="bg-white text-xs h-9"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Default Sender Email</label>
                        <Input
                          type="email"
                          value={defaultSenderEmail}
                          onChange={(e) => setDefaultSenderEmail(e.target.value)}
                          placeholder="e.g. reservations@acmeholidays.com"
                          className="bg-white text-xs h-9"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Automation Rules Box */}
                  <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 shadow-2xs space-y-5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center font-bold shrink-0">
                          <Sparkles className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">Event Automation Rules</h3>
                          <p className="text-xs text-slate-500">
                            Automated customer triggers fired on booking events & schedule
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {/* Proposal Sent */}
                      <label className="flex items-center justify-between p-3 rounded-xl border border-slate-100 hover:bg-slate-50/80 transition-all cursor-pointer">
                        <div>
                          <p className="text-xs font-bold text-slate-900">Auto Quotation Proposal Dispatch</p>
                          <p className="text-[11px] text-slate-500">
                            Instantly send customer interactive link when proposal is published
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={autoQuotationSent}
                          onChange={(e) => setAutoQuotationSent(e.target.checked)}
                          className="h-4 w-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500 shrink-0 ml-2"
                        />
                      </label>

                      {/* Booking Confirmed */}
                      <label className="flex items-center justify-between p-3 rounded-xl border border-slate-100 hover:bg-slate-50/80 transition-all cursor-pointer">
                        <div>
                          <p className="text-xs font-bold text-slate-900">Auto Booking Confirmation</p>
                          <p className="text-[11px] text-slate-500">
                            Send confirmed voucher summary upon converting quotation or booking
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={autoBookingConfirmed}
                          onChange={(e) => setAutoBookingConfirmed(e.target.checked)}
                          className="h-4 w-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500 shrink-0 ml-2"
                        />
                      </label>

                      {/* Payment Reminders */}
                      <div className="p-3 rounded-xl border border-slate-100 space-y-2">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-xs font-bold text-slate-900">Auto Payment Due Reminders</p>
                            <p className="text-[11px] text-slate-500">
                              Scan milestone schedules and notify customer before due date
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={autoPaymentReminders}
                            onChange={(e) => setAutoPaymentReminders(e.target.checked)}
                            className="h-4 w-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500 shrink-0 ml-2"
                          />
                        </div>
                        {autoPaymentReminders && (
                          <div className="pt-2 flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs text-slate-600">
                            <span>Remind customer</span>
                            <Input
                              type="number"
                              min={1}
                              max={30}
                              value={paymentReminderDays}
                              onChange={(e) => setPaymentReminderDays(e.target.value)}
                              className="w-14 sm:w-16 h-7 text-xs bg-white inline-block text-center font-bold"
                            />
                            <span>days before milestone due date.</span>
                          </div>
                        )}
                      </div>

                      {/* Travel Reminders */}
                      <div className="p-3 rounded-xl border border-slate-100 space-y-2">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-xs font-bold text-slate-900">Auto Upcoming Departure Reminders</p>
                            <p className="text-[11px] text-slate-500">
                              Notify travelers with 24/7 support contacts before journey start
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={autoTravelReminders}
                            onChange={(e) => setAutoTravelReminders(e.target.checked)}
                            className="h-4 w-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500 shrink-0 ml-2"
                          />
                        </div>
                        {autoTravelReminders && (
                          <div className="pt-2 flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs text-slate-600">
                            <span>Send departure alert</span>
                            <Input
                              type="number"
                              min={1}
                              max={30}
                              value={travelReminderDays}
                              onChange={(e) => setTravelReminderDays(e.target.value)}
                              className="w-14 sm:w-16 h-7 text-xs bg-white inline-block text-center font-bold"
                            />
                            <span>days before tour start date.</span>
                          </div>
                        )}
                      </div>

                      {/* Feedback Requests */}
                      <label className="flex items-center justify-between p-3 rounded-xl border border-slate-100 hover:bg-slate-50/80 transition-all cursor-pointer">
                        <div>
                          <p className="text-xs font-bold text-slate-900">Auto Post-Tour Review Request</p>
                          <p className="text-[11px] text-slate-500">
                            Automatically request feedback 2 days after trip completion
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={autoFeedbackRequests}
                          onChange={(e) => setAutoFeedbackRequests(e.target.checked)}
                          className="h-4 w-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500 shrink-0 ml-2"
                        />
                      </label>
                    </div>
                  </div>

                  {canUpdateSettings && (
                    <div className="flex justify-end pt-2">
                      <Button
                        type="submit"
                        disabled={saving}
                        className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs h-10 px-6 rounded-xl cursor-pointer shadow-2xs gap-1.5"
                      >
                        <Check className="h-4 w-4" />
                        {saving ? "Saving Changes..." : "Save Communication Settings"}
                      </Button>
                    </div>
                  )}
                </form>
              </div>

              {/* Right 1 Col: Audit & Live Status */}
              <div className="space-y-6">
                {/* Provider Health Box */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs space-y-4">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <h4 className="text-xs font-bold text-slate-900 uppercase">Provider Status</h4>
                  </div>
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-slate-900">Email Gateway</p>
                        <p className="text-[11px] text-slate-500">{settings?.emailProvider || "MOCK"} Provider</p>
                      </div>
                      <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                        Operational
                      </Badge>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-slate-900">WhatsApp Gateway</p>
                        <p className="text-[11px] text-slate-500">{settings?.whatsappProvider || "MOCK"} Provider</p>
                      </div>
                      <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                        Operational
                      </Badge>
                    </div>
                  </div>
                </div>

                {/* Recent Dispatches */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-900 uppercase">Recent Dispatches</h4>
                    <button
                      onClick={() => fetchLogs()}
                      className="text-indigo-600 hover:text-indigo-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCw className={`h-3 w-3 ${loadingLogs ? "animate-spin" : ""}`} />
                      Refresh
                    </button>
                  </div>

                  {recentLogs.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-4">No notifications dispatched yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {recentLogs.slice(0, 5).map((log) => (
                        <div
                          key={log.id}
                          className="p-2.5 rounded-xl border border-slate-100 hover:bg-slate-50 transition-all text-xs flex items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-800">{log.customerName || "Customer"}</span>
                              <Badge
                                variant="outline"
                                className={`text-[9px] px-1.5 py-0 ${
                                  log.channel === "WHATSAPP"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-blue-50 text-blue-700 border-blue-200"
                                }`}
                              >
                                {log.channel === "WHATSAPP" ? "WhatsApp" : log.channel === "EMAIL" ? "Email" : log.channel}
                              </Badge>
                            </div>
                            <p className="text-[11px] text-slate-500 line-clamp-1">{log.title}</p>
                            <span className="text-[10px] text-slate-400">
                              {new Date(log.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <Badge
                              variant="outline"
                              className={`text-[9px] px-1.5 py-0 ${
                                log.status === "DELIVERED" || log.status === "SENT"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : log.status === "FAILED"
                                  ? "bg-rose-50 text-rose-700 border-rose-200"
                                  : "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                            >
                              {log.status === "DELIVERED" ? "Delivered" : log.status === "SENT" ? "Sent" : log.status === "FAILED" ? "Failed" : log.status === "PENDING" ? "Pending" : log.status}
                            </Badge>
                            {log.status === "FAILED" && (
                              <button
                                onClick={() => handleResend(log.id)}
                                className="text-[10px] text-indigo-600 hover:underline font-bold cursor-pointer"
                              >
                                Retry
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            </div>
          </div>
        )
      ) : activeTab === "tax" ? (
          /* ─── AGENCY TAX & GST SETTINGS TAB ─── */
          loadingTax ? (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 flex flex-col items-center justify-center space-y-3">
              <RotateCw className="h-8 w-8 text-indigo-600 animate-spin" />
              <p className="text-xs font-semibold text-slate-500">Loading agency tax profile & catalog presets...</p>
            </div>
          ) : (
            <>
            <form onSubmit={handleSaveTaxProfile} className="space-y-6">
              {/* Informational Scope Callout */}
              <div className="bg-indigo-50/70 border border-indigo-100 rounded-2xl p-3.5 sm:p-5 flex items-start gap-3 sm:gap-3.5">
                <div className="h-8 w-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                  <Receipt className="h-4.5 w-4.5" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-indigo-950">Quotation Defaults Architecture</h4>
                  <p className="text-xs text-indigo-800/80 leading-relaxed">
                    Configuring your agency tax profile establishes the starting commercial presets for <span className="font-semibold text-indigo-950">new quotations and package options</span>. Changing these defaults will <span className="font-semibold text-indigo-950">never modify or recalculate historical records</span> (past quotations, accepted bookings, or invoices remain frozen).
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Card 1: GST Registration Profile */}
                <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 shadow-2xs space-y-5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0">
                        <Building2 className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">GST Registration Profile</h3>
                        <p className="text-xs text-slate-500">Official business identity & tax registration</p>
                      </div>
                    </div>
                  </div>

                  {/* Registered Toggle Card */}
                  <div
                    onClick={() => setIsGstRegistered(!isGstRegistered)}
                    className={`p-3 sm:p-4 rounded-xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                      isGstRegistered
                        ? "bg-emerald-50/40 border-emerald-200 shadow-2xs"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="text-xs font-bold text-slate-900">GST Registered Business</span>
                        <Badge
                          variant="outline"
                          className={`text-[9px] sm:text-[10px] font-extrabold uppercase px-1.5 sm:px-2 py-0.5 shrink-0 ${
                            isGstRegistered
                              ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                              : "bg-slate-200 text-slate-600 border-slate-300"
                          }`}
                        >
                          {isGstRegistered ? "REGISTERED" : "UNREGISTERED"}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                        Enable if your agency has an active GSTIN to include on commercial proposals and invoices.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={isGstRegistered}
                      onChange={(e) => setIsGstRegistered(e.target.checked)}
                      onClick={(e) => e.stopPropagation()}
                      className="h-5 w-5 rounded text-emerald-600 border-slate-300 focus:ring-emerald-500 cursor-pointer shrink-0 mt-0.5"
                    />
                  </div>

                  {/* Conditional GST Fields */}
                  {isGstRegistered ? (
                    <div className="space-y-4 pt-1">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                          GSTIN <span className="text-rose-500">*</span>
                        </label>
                        <Input
                          value={gstin}
                          onChange={(e) => setGstin(e.target.value.toUpperCase())}
                          placeholder="e.g. 27AAAAA0000A1Z5"
                          maxLength={15}
                          className="bg-white text-xs h-9 font-mono tracking-wider"
                        />
                        <p className="text-[10px] text-slate-400">15-digit Goods and Services Tax Identification Number.</p>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Legal Business Name</label>
                        <Input
                          value={legalBusinessName}
                          onChange={(e) => setLegalBusinessName(e.target.value)}
                          placeholder="e.g. Acme Holidays & Tour Operators Pvt Ltd"
                          className="bg-white text-xs h-9"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">Registered Business Address</label>
                        <Input
                          value={registeredAddress}
                          onChange={(e) => setRegisteredAddress(e.target.value)}
                          placeholder="e.g. Suite 402, Tourism Plaza, MG Road"
                          className="bg-white text-xs h-9"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700">State / Province</label>
                          <Input
                            value={state}
                            onChange={(e) => setState(e.target.value)}
                            placeholder="e.g. Maharashtra"
                            className="bg-white text-xs h-9"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700">State Code</label>
                          <Input
                            value={stateCode}
                            onChange={(e) => setStateCode(e.target.value)}
                            placeholder="e.g. 27"
                            maxLength={5}
                            className="bg-white text-xs h-9"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-100 text-xs text-slate-500 space-y-1">
                      <p className="font-semibold text-slate-700">Non-GST / Exempt Operator</p>
                      <p className="text-[11px] leading-relaxed">
                        Unregistered tour operators can still select standard commercial rate presets and modes for proposal pricing.
                      </p>
                    </div>
                  )}
                </div>

                {/* Card 2: Commercial Quotation Defaults */}
                <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 shadow-2xs space-y-5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0">
                        <Percent className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">Commercial Pricing Defaults</h3>
                        <p className="text-xs text-slate-500">Preset tax rate, mode, and commercial GST treatment</p>
                      </div>
                    </div>
                  </div>

                  {/* Default Tax Rate Selector */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 flex flex-wrap items-center justify-between gap-1">
                      <span>Default Tax Rate (Catalog Presets)</span>
                      <span className="text-[10px] font-semibold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded shrink-0">
                        Selected: {defaultGstRate}%
                      </span>
                    </label>
                    <Select
                      value={String(defaultGstRate)}
                      onValueChange={(val) => {
                        if (val !== undefined && val !== null) {
                          setDefaultGstRate(Number(val));
                        }
                      }}
                      disabled={savingTax}
                    >
                      <SelectTrigger className="w-full h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {taxRates.map((rateItem) => (
                          <SelectItem key={rateItem.id} value={String(rateItem.rate)} className="text-xs">
                            {rateItem.name} — ({rateItem.rate === 0 ? "0% No Tax / Exempt" : `${rateItem.rate}% Standard Rate`})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-slate-400">
                      Applied at the quotation/package total level (no item-level rate splits).
                    </p>
                  </div>

                  {/* Default Tax Mode Selector */}
                  <div className="space-y-2 pt-1">
                    <label className="text-xs font-bold text-slate-700">Default Tax Mode</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Exclusive Mode Card */}
                      <div
                        onClick={() => setDefaultTaxMode(TaxMode.EXCLUSIVE)}
                        className={`p-3 rounded-xl border transition-all cursor-pointer space-y-1 ${
                          defaultTaxMode === TaxMode.EXCLUSIVE
                            ? "bg-indigo-50/50 border-indigo-300 ring-1 ring-indigo-200 shadow-2xs"
                            : "bg-slate-50/60 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900">Tax Exclusive</span>
                          <span className={`h-2 w-2 rounded-full ${defaultTaxMode === TaxMode.EXCLUSIVE ? "bg-indigo-600" : "bg-slate-300"}`} />
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Tax is calculated and added on top of the selling amount:
                        </p>
                        <p className="text-[10px] font-mono text-indigo-700 bg-indigo-100/50 px-1.5 py-0.5 rounded inline-block">
                          Final = Base + Tax
                        </p>
                      </div>

                      {/* Inclusive Mode Card */}
                      <div
                        onClick={() => setDefaultTaxMode(TaxMode.INCLUSIVE)}
                        className={`p-3 rounded-xl border transition-all cursor-pointer space-y-1 ${
                          defaultTaxMode === TaxMode.INCLUSIVE
                            ? "bg-indigo-50/50 border-indigo-300 ring-1 ring-indigo-200 shadow-2xs"
                            : "bg-slate-50/60 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900">Tax Inclusive</span>
                          <span className={`h-2 w-2 rounded-full ${defaultTaxMode === TaxMode.INCLUSIVE ? "bg-indigo-600" : "bg-slate-300"}`} />
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Quoted customer price already contains tax:
                        </p>
                        <p className="text-[10px] font-mono text-indigo-700 bg-indigo-100/50 px-1.5 py-0.5 rounded inline-block">
                          Final = Gross Price
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Default GST Treatment Selector */}
                  <div className="space-y-2 pt-1">
                    <label className="text-xs font-bold text-slate-700">Default Commercial GST Treatment</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div
                        onClick={() => setDefaultGstTreatment(GstTreatment.INTRA_STATE)}
                        className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                          defaultGstTreatment === GstTreatment.INTRA_STATE
                            ? "bg-indigo-50/60 border-indigo-300 font-bold text-indigo-900 ring-1 ring-indigo-200"
                            : "bg-slate-50/60 border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <p className="text-xs">Intra-State</p>
                        <p className="text-[10px] font-normal text-slate-500">CGST + SGST (50/50)</p>
                      </div>

                      <div
                        onClick={() => setDefaultGstTreatment(GstTreatment.INTER_STATE)}
                        className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                          defaultGstTreatment === GstTreatment.INTER_STATE
                            ? "bg-indigo-50/60 border-indigo-300 font-bold text-indigo-900 ring-1 ring-indigo-200"
                            : "bg-slate-50/60 border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <p className="text-xs">Inter-State</p>
                        <p className="text-[10px] font-normal text-slate-500">IGST (100%)</p>
                      </div>

                      <div
                        onClick={() => setDefaultGstTreatment(GstTreatment.NON_GST_EXEMPT)}
                        className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                          defaultGstTreatment === GstTreatment.NON_GST_EXEMPT
                            ? "bg-indigo-50/60 border-indigo-300 font-bold text-indigo-900 ring-1 ring-indigo-200"
                            : "bg-slate-50/60 border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <p className="text-xs">Non-GST Exempt</p>
                        <p className="text-[10px] font-normal text-slate-500">₹0 Tax</p>
                      </div>
                    </div>
                  </div>

                  {/* Commercial Note */}
                  <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/70 flex items-start gap-2 text-[11px] text-amber-900 leading-relaxed">
                    <HelpCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      Commercial GST treatment is a manually chosen commercial preference. Your Travel Desk does not perform automated place-of-supply legal determination.
                    </span>
                  </div>
                </div>
              </div>

              {/* Submit / Save Bar */}
              {canUpdateTaxProfile && (
                <div className="flex justify-end pt-2">
                  <Button
                    type="submit"
                    disabled={savingTax}
                    className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs h-10 px-6 rounded-xl cursor-pointer shadow-2xs gap-1.5"
                  >
                    <Check className="h-4 w-4" />
                    {savingTax ? "Saving Tax Profile..." : "Save Agency Tax Profile"}
                  </Button>
                </div>
              )}
            </form>
            <div className="mt-6">
              <InvoiceSettingsCard isOwner={isAgencyOwner} isReadOnly={isCentralReadOnly} />
            </div>
          </>
          )
        ) : activeTab === "branding" ? (
          /* ─── AGENCY BRANDING & LOGO TAB ─── */
          <div className="space-y-6">
            <div className="bg-white p-4 sm:p-6 md:p-8 rounded-3xl border border-slate-200/90 shadow-2xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-4 gap-2">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0">
                    <ImageIcon className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900">Custom Agency Logo</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Displayed on quotation PDFs, booking vouchers, and public customer share links.
                    </p>
                  </div>
                </div>
                {logoAllowed ? (
                  <span className="self-start sm:self-auto text-[9px] sm:text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full shrink-0">
                    Feature Enabled
                  </span>
                ) : (
                  <span className="self-start sm:self-auto text-[9px] sm:text-[10px] font-black uppercase tracking-wider bg-slate-200 text-slate-700 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full flex items-center gap-1 shrink-0">
                    <Lock className="h-2.5 w-2.5 sm:h-3 sm:w-3" /> Restricted
                  </span>
                )}
              </div>

              {/* Hidden File Input */}
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                disabled={!logoAllowed || !canUpdateSettings || savingLogo}
              />

              {/* Existing Logo Display */}
              {agencyLogoUrl && !selectedLogoFile && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={agencyLogoUrl}
                    alt="Agency Logo"
                    className="max-h-16 sm:max-h-20 max-w-44 sm:max-w-48 object-contain bg-white p-2 rounded-xl border border-slate-200 shadow-2xs"
                  />
                  <div className="space-y-1.5 text-center sm:text-left flex-1 min-w-0 w-full">
                    <span className="text-xs font-bold text-slate-900 block">Current Active Logo</span>
                    <p className="text-[10px] sm:text-[11px] font-mono text-slate-400 break-all select-all line-clamp-2 max-w-full">
                      {agencyLogoUrl}
                    </p>
                    {logoAllowed && (canUpdateSettings || canDeleteSettings) && (
                      <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                        {canUpdateSettings && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={savingLogo}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 h-8 px-3 rounded-xl border-indigo-200 cursor-pointer"
                          >
                            <Upload className="h-3.5 w-3.5 mr-1" /> Change Logo
                          </Button>
                        )}
                        {canDeleteSettings && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setConfirmRemoveLogoOpen(true)}
                            disabled={savingLogo}
                            className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 h-8 px-3 rounded-xl border-rose-200 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-1" /> Remove Logo
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Staged File Preview Card */}
              {selectedLogoFile && selectedLogoPreview && canUpdateSettings && (
                <div className="bg-indigo-50/40 border border-indigo-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={selectedLogoPreview}
                    alt="New Logo Preview"
                    className="max-h-16 sm:max-h-20 max-w-44 sm:max-w-48 object-contain bg-white p-2 rounded-xl border border-indigo-200 shadow-2xs"
                  />
                  <div className="space-y-1.5 text-center sm:text-left flex-1 min-w-0 w-full">
                    <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                      <span className="text-xs font-bold text-indigo-950 block">Ready to Upload</span>
                      <span className="text-[10px] font-mono bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded">
                        {(selectedLogoFile.size / 1024).toFixed(1)} KB
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 font-medium truncate">
                      {selectedLogoFile.name}
                    </p>
                    <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleUploadLogo}
                        disabled={savingLogo}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold h-8 px-4 rounded-xl cursor-pointer"
                      >
                        {savingLogo ? "Uploading..." : "Confirm & Save Logo"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleCancelSelectedFile}
                        disabled={savingLogo}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-800 h-8 rounded-xl border-slate-200 cursor-pointer"
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* Upload Dropzone (when no file selected and no existing logo, or when changing) */}
              {!agencyLogoUrl && !selectedLogoFile && (
                <div
                  onClick={() => {
                    if (!logoAllowed || !canUpdateSettings) {
                      toast.error(
                        !canUpdateSettings
                          ? "You do not have permission to upload the agency logo."
                          : "Logo upload is currently unavailable."
                      );
                      return;
                    }
                    fileInputRef.current?.click();
                  }}
                  className={`p-8 text-center rounded-2xl border-2 border-dashed transition-all space-y-3 ${
                    logoAllowed && canUpdateSettings
                      ? "bg-slate-50/70 border-slate-200 hover:bg-indigo-50/30 hover:border-indigo-300 cursor-pointer"
                      : "bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed"
                  }`}
                >
                  <div className="h-12 w-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto shadow-2xs">
                    <Upload className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      {!canUpdateSettings
                        ? "Edit Permission Required to Upload Logo"
                        : logoAllowed
                        ? "Click to select a logo image"
                        : "Logo Upload Unavailable"}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Supports PNG, JPEG, or WEBP up to 2MB.
                    </p>
                  </div>
                  {logoAllowed && canUpdateSettings && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-xs font-bold text-indigo-600 border-indigo-200 hover:bg-indigo-50 h-8 px-4 rounded-xl"
                    >
                      Browse Files
                    </Button>
                  )}
                </div>
              )}

              {/* Guidance Info */}
              <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl text-[11px] text-slate-600 space-y-1">
                <p className="font-bold text-slate-800">Recommended Specifications:</p>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-500">
                  <li>Transparent PNG or high-contrast JPG/WEBP formatted in horizontal aspect ratio (e.g. 3:1 or 4:1).</li>
                  <li>Maximum file size: 2MB. Files are securely hosted in agency-scoped storage.</li>
                </ul>
              </div>
            </div>
          </div>
        ) : (
          /* ─── AGENCY TEAM & STAFF MANAGEMENT TAB ─── */
          canViewTeam ? (
            <TeamManagementPanel />
          ) : (
            <OwnerRestrictedCard
              featureName="Team Management"
              badgeText="Access Restricted"
              description="Inviting team members, modifying staff roles, and configuring staff permissions are restricted to authorized users. Please contact your Agency Owner to request access."
            />
          )
        )}
      </div>
      </div>

      {/* Confirm Remove Logo Modal */}
      <ConfirmDialog
        open={confirmRemoveLogoOpen}
        onOpenChange={setConfirmRemoveLogoOpen}
        title="Remove Custom Agency Logo"
        description="Are you sure you want to remove your custom agency logo? Your customer quotations, booking vouchers, and share links will revert to the standard Your Travel Desk agency header."
        confirmText="Remove Logo"
        variant="destructive"
        loading={savingLogo}
        onConfirm={handleConfirmRemoveLogo}
      />

      {/* Read-Only Mode Dialog */}
      <ReadOnlyModeDialog
        open={showReadOnlyDialog}
        onOpenChange={setShowReadOnlyDialog}
        reason={readOnlyReason}
        actionName="Modifying agency branding and logo"
      />
    </div>
  );
}

