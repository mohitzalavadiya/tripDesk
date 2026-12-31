"use client";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  deriveMetaPageConnectionState,
  getMetaPageConnectionStateMeta,
  type MetaPageConnectionState,
} from "@/lib/meta/meta-connection-state";
import {
  classifyMetaImportStatus,
  formatMetaImportPlatformLabel,
  getMetaImportDisplayTitle,
  getMetaImportStatusMeta,
  type MetaLeadImportStatus,
} from "@/lib/meta/meta-import-status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Megaphone,
  RefreshCw,
  Unlink,
} from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

interface LeadFormSummary {
  id: string;
  formId: string;
  formName: string;
  metaStatus: string | null;
  locale: string | null;
  isEnabled: boolean;
  lastLeadAt: string | null;
  lastSyncedAt: string | null;
}

interface ConnectedPageSummary {
  id: string;
  pageId: string;
  pageName: string;
  instagramBusinessId: string | null;
  instagramUsername: string | null;
  isSubscribed: boolean;
  subscribedFields: string[];
  isActive: boolean;
  hasPageToken?: boolean;
  connectionState?: MetaPageConnectionState;
  lastSyncAt: string | null;
  lastError: string | null;
  leadForms: LeadFormSummary[];
}

interface IntegrationSummary {
  id: string;
  metaUserId: string;
  metaUserName: string | null;
  status: "CONNECTED" | "EXPIRED" | "REVOKED" | "DISCONNECTED" | "ERROR";
  scopes: string[];
  tokenExpiresAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

interface MetaOperationalStats {
  lastWebhookReceivedAt: string | null;
  lastSuccessfulImportAt: string | null;
  lastWorkerSyncAt?: string | null;
  pendingEventsCount: number;
  failedEventsCount: number;
}

interface MetaRecentImport {
  id: string;
  platform: string;
  campaignName: string | null;
  adName: string | null;
  customerId?: string | null;
  enquiryId: string | null;
  importStatus?: MetaLeadImportStatus;
  importedAt: string;
}

interface MetaFailedEvent {
  id: string;
  leadgenId: string;
  pageId: string;
  formId: string | null;
  attemptCount: number;
  lastError: string | null;
  receivedAt: string;
  updatedAt: string;
}

interface MetaStatusPayload {
  connected: boolean;
  integration: IntegrationSummary | null;
  pages: ConnectedPageSummary[];
  stats?: MetaOperationalStats;
  recentImports?: MetaRecentImport[];
  failedEvents?: MetaFailedEvent[];
}

interface MetaLeadAdsCardProps {
  isReadOnly?: boolean;
  canManage?: boolean;
  canDisconnect?: boolean;
}

export function MetaLeadAdsCard({
  isReadOnly = false,
  canManage = true,
  canDisconnect = true,
}: MetaLeadAdsCardProps) {
  const [status, setStatus] = React.useState<MetaStatusPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [disconnectOpen, setDisconnectOpen] = React.useState(false);
  const [disconnecting, setDisconnecting] = React.useState(false);

  const loadStatus = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/meta/status", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || "Unable to load Meta integration status.");
      }
      setStatus(json.data as MetaStatusPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Meta integration status.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/integrations/meta/status", { cache: "no-store" });
        const json = await res.json();
        if (!active) return;
        if (!res.ok || !json.success) {
          throw new Error(json?.error?.message || "Unable to load Meta integration status.");
        }
        setStatus(json.data as MetaStatusPayload);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Unable to load Meta integration status.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const metaResult = params.get("meta");
    const reason = params.get("reason");
    if (metaResult === "connected") {
      toast.success("Meta account connected successfully. Select your Pages to enable Lead Ads.");
    } else if (metaResult === "error") {
      const messages: Record<string, string> = {
        cancelled: "Meta connection was cancelled.",
        oauth_denied: "Meta authorization was denied.",
        owner_required: "Only authorized users can connect a Meta account.",
        permission_required: "You do not have permission to connect a Meta account.",
        state_invalid: "Connection session expired or failed security verification. Please try again.",
        state_replayed: "This connection link was already used. Please start a new Meta connection.",
        token_exchange_failed: "Could not complete Meta token exchange. Please try again.",
      };
      toast.error(messages[reason || ""] || "Failed to connect Meta account. Please try again.");
    }
  }, []);

  const handleTogglePage = async (page: ConnectedPageSummary) => {
    if (isReadOnly || busyId) return;
    setBusyId(`page:${page.id}`);
    try {
      const res = await fetch("/api/integrations/meta/pages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageRecordId: page.id, isActive: !page.isActive }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || "Failed to update Page selection.");
      }
      setStatus(json.data as MetaStatusPayload);
      toast.success(!page.isActive ? `Connected Page: ${page.pageName}` : `Disconnected Page: ${page.pageName}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update Page selection.");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleForm = async (form: LeadFormSummary) => {
    if (isReadOnly || busyId) return;
    setBusyId(`form:${form.id}`);
    try {
      const res = await fetch(`/api/integrations/meta/forms/${encodeURIComponent(form.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: !form.isEnabled }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || "Failed to update Lead Form status.");
      }
      setStatus(json.data as MetaStatusPayload);
      toast.success(!form.isEnabled ? `Enabled form: ${form.formName}` : `Disabled form: ${form.formName}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update Lead Form status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async () => {
    if (isReadOnly || disconnecting) return;
    setDisconnecting(true);
    try {
      const res = await fetch("/api/integrations/meta/disconnect", { method: "POST" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || "Failed to disconnect Meta account.");
      }
      setDisconnectOpen(false);
      toast.success("Meta account disconnected. Existing CRM enquiries and customers are preserved.");
      await loadStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to disconnect Meta account.");
    } finally {
      setDisconnecting(false);
    }
  };

  const integration = status?.integration;
  const isConnected = Boolean(status?.connected && integration);
  const needsReconnect = Boolean(
    integration && (integration.status === "EXPIRED" || integration.status === "REVOKED" || integration.status === "ERROR")
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
            <Megaphone className="h-5 w-5 text-blue-600" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900">
                Facebook &amp; Instagram Lead Ads
              </h3>
              {loading ? (
                <Badge variant="outline" className="text-[10px]">Checking...</Badge>
              ) : isConnected ? (
                <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  Connected
                </Badge>
              ) : needsReconnect ? (
                <Badge className="bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                  <AlertTriangle className="h-3 w-3 mr-1" />
                  Reconnect Required
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px] text-slate-500">
                  Not Connected
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect your agency&apos;s Meta account to manage Facebook Pages and Lead Forms for automatic CRM imports.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadStatus}
            disabled={loading}
            className="text-xs h-8"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {integration && !isReadOnly && canDisconnect && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDisconnectOpen(true)}
              disabled={disconnecting}
              className="text-xs h-8 text-rose-600 border-rose-200 hover:bg-rose-50"
            >
              <Unlink className="h-3.5 w-3.5 mr-1.5" />
              Disconnect
            </Button>
          )}
          {!isReadOnly && canManage && (
            <a
              href="/api/integrations/meta/oauth/start"
              className="inline-flex items-center justify-center rounded-md text-xs font-medium h-8 px-3 bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
              {integration ? "Reconnect Meta Account" : "Connect Meta Account"}
            </a>
          )}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-800 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Integration Status Summary */}
      {integration && (
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Connected Account
            </span>
            <span className="font-semibold text-slate-900 block mt-0.5 truncate">
              {integration.metaUserName || "Meta Account"}
            </span>
            <span className="text-[11px] text-slate-500 font-mono">
              ID: {integration.metaUserId}
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Last Worker Sync
            </span>
            <span className="font-semibold text-slate-900 block mt-0.5">
              {status?.stats?.lastWorkerSyncAt || integration.lastCheckedAt
                ? new Date(
                    status?.stats?.lastWorkerSyncAt || integration.lastCheckedAt || ""
                  ).toLocaleString("en-IN")
                : "—"}
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Token Expiry
            </span>
            <span className="font-semibold text-slate-900 block mt-0.5">
              {integration.tokenExpiresAt
                ? new Date(integration.tokenExpiresAt).toLocaleDateString("en-IN")
                : "Managed by Meta"}
            </span>
          </div>
          {integration.lastError && (
            <div className="sm:col-span-3 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              {integration.lastError}
            </div>
          )}
        </div>
      )}

      {/* Operational Ingestion Visibility */}
      {status?.stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Pending Events
            </span>
            <span className="font-bold text-slate-900 text-sm block mt-0.5">
              {status.stats.pendingEventsCount}
            </span>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Failed Events
            </span>
            <span
              className={`font-bold text-sm block mt-0.5 ${
                status.stats.failedEventsCount > 0 ? "text-rose-600" : "text-slate-900"
              }`}
            >
              {status.stats.failedEventsCount}
            </span>
          </div>
          <div
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
            title="Latest confirmed Meta webhook delivery received for this agency (excludes reconciliation syncs and unowned dummy test callbacks)"
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Last Webhook
            </span>
            <span className="font-semibold text-slate-800 text-[11px] block mt-0.5 truncate">
              {status.stats.lastWebhookReceivedAt
                ? new Date(status.stats.lastWebhookReceivedAt).toLocaleString("en-IN", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })
                : "None yet"}
            </span>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Last Import
            </span>
            <span className="font-semibold text-slate-800 text-[11px] block mt-0.5 truncate">
              {status.stats.lastSuccessfulImportAt
                ? new Date(status.stats.lastSuccessfulImportAt).toLocaleString("en-IN", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })
                : "None yet"}
            </span>
          </div>
        </div>
      )}

      {/* Recent Imports (non-PII attribution & CRM linkage status only) */}
      {status?.recentImports && status.recentImports.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Recent Imports ({status.recentImports.length})
            </span>
            <span className="text-[10px] text-slate-400">No personal lead data shown</span>
          </div>
          <div className="divide-y divide-slate-200/70">
            {status.recentImports.map((item) => {
              const importStatus = item.importStatus ?? classifyMetaImportStatus(item);
              const statusMeta = getMetaImportStatusMeta(importStatus);
              const statusBadgeClass =
                statusMeta.tone === "emerald"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : statusMeta.tone === "blue"
                    ? "border-blue-200 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-slate-100 text-slate-600";

              return (
                <div
                  key={item.id}
                  className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge variant="outline" className="text-[10px] shrink-0">
                      {formatMetaImportPlatformLabel(item.platform)}
                    </Badge>
                    <Badge variant="outline" className={`text-[10px] shrink-0 ${statusBadgeClass}`}>
                      {statusMeta.label}
                    </Badge>
                    <span className="font-medium text-slate-800 truncate">
                      {getMetaImportDisplayTitle(item)}
                    </span>
                  </div>
                  <span className="text-slate-400 shrink-0">
                    {new Date(item.importedAt).toLocaleString("en-IN", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Failed Events (sanitized diagnostics only; no raw payloads or personal lead data) */}
      {status?.failedEvents && status.failedEvents.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
              Recent Failed Events ({status.failedEvents.length})
            </span>
            <span className="text-[10px] text-rose-500">Sanitized diagnostics</span>
          </div>
          <div className="divide-y divide-rose-200/70">
            {status.failedEvents.map((ev) => (
              <div key={ev.id} className="py-2 space-y-1 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] text-slate-700">
                    Lead #{ev.leadgenId}
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px] border-rose-200 text-rose-700">
                      {ev.attemptCount} {ev.attemptCount === 1 ? "attempt" : "attempts"}
                    </Badge>
                    <span className="text-slate-400 text-[10px]">
                      {new Date(ev.updatedAt).toLocaleString("en-IN", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </span>
                  </div>
                </div>
                <p className="text-rose-800 leading-snug">
                  {ev.lastError || "Lead processing failed permanently."}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pages & Lead Forms */}
      {loading && !status ? (
        <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <span>Loading Meta Pages and Lead Forms...</span>
        </div>
      ) : !integration ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/40 p-6 text-center space-y-2">
          <p className="text-xs font-semibold text-slate-700">
            No Meta account is currently connected to this agency.
          </p>
          <p className="text-[11px] text-slate-500 max-w-md mx-auto">
            Click <strong>Connect Meta Account</strong> to authorize only the Lead Ads permissions required to list your Facebook Pages and Instant Forms, subscribe to webhooks, and import leads into your CRM.
          </p>
        </div>
      ) : status.pages.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/40 p-6 text-center text-xs text-slate-500">
          No Facebook Pages were returned for this Meta account. Ensure your Meta account manages at least one Page and has Leads Access enabled in Meta Business Settings.
        </div>
      ) : (
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Available Facebook Pages ({status.pages.length})
          </h4>
          {status.pages.map((page) => {
            const pageBusy = busyId === `page:${page.id}`;
            const connectionState =
              page.connectionState ??
              deriveMetaPageConnectionState({
                isActive: page.isActive,
                hasPageToken: page.hasPageToken,
                isSubscribed: page.isSubscribed,
                subscribedFields: page.subscribedFields,
                lastError: page.lastError,
              });
            const stateMeta = getMetaPageConnectionStateMeta(connectionState);
            const statusBadgeClass =
              stateMeta.statusTone === "emerald"
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : stateMeta.statusTone === "rose"
                  ? "bg-rose-50 text-rose-700 border border-rose-200"
                  : stateMeta.statusTone === "amber"
                    ? "bg-amber-50 text-amber-700 border border-amber-200"
                    : "text-slate-500";
            const webhookBadgeClass =
              stateMeta.webhookTone === "blue"
                ? "bg-blue-50 text-blue-700 border border-blue-200"
                : "bg-amber-50 text-amber-700 border border-amber-200";
            return (
              <div
                key={page.id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 truncate">
                        {page.pageName}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {page.pageId}
                      </span>
                      <Badge
                        variant={stateMeta.statusTone === "slate" ? "outline" : "default"}
                        className={`text-[10px] ${statusBadgeClass}`}
                      >
                        {stateMeta.statusLabel}
                      </Badge>
                      {stateMeta.webhookLabel && (
                        <Badge className={`text-[10px] ${webhookBadgeClass}`}>
                          {stateMeta.webhookLabel}
                        </Badge>
                      )}
                    </div>
                    {page.instagramUsername && (
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Instagram: @{page.instagramUsername}
                      </p>
                    )}
                    {page.lastError ? (
                      <p className="text-[11px] text-amber-700 mt-1">{page.lastError}</p>
                    ) : stateMeta.actionHint ? (
                      <p className="text-[11px] text-amber-700 mt-1">{stateMeta.actionHint}</p>
                    ) : null}
                  </div>

                  {!isReadOnly && canManage && (
                    <Button
                      type="button"
                      size="sm"
                      variant={page.isActive ? "outline" : "default"}
                      disabled={pageBusy || Boolean(busyId)}
                      onClick={() => handleTogglePage(page)}
                      className="text-xs h-7 shrink-0"
                    >
                      {pageBusy && <Loader2 className="h-3 w-3 animate-spin mr-1.5" />}
                      {page.isActive ? "Deselect Page" : "Select Page"}
                    </Button>
                  )}
                </div>

                {/* Lead Forms for selected Page */}
                {page.isActive && (
                  <div className="border-t border-slate-100 pt-2.5 space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                      Lead Forms ({page.leadForms.length})
                    </span>
                    {page.leadForms.length === 0 ? (
                      <p className="text-[11px] text-slate-500">
                        No Instant Forms found for this Page yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 rounded-lg border border-slate-100 bg-slate-50/40">
                        {page.leadForms.map((form) => {
                          const formBusy = busyId === `form:${form.id}`;
                          return (
                            <div
                              key={form.id}
                              className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-semibold text-slate-800 block truncate">
                                  {form.formName}
                                </span>
                                <span className="text-[10px] font-mono text-slate-500">
                                  {form.formId}
                                  {form.metaStatus ? ` • ${form.metaStatus}` : ""}
                                </span>
                              </div>
                              {!isReadOnly && canManage && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={form.isEnabled ? "default" : "outline"}
                                  disabled={formBusy || Boolean(busyId)}
                                  onClick={() => handleToggleForm(form)}
                                  className={`text-[11px] h-7 shrink-0 ${
                                    form.isEnabled ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""
                                  }`}
                                >
                                  {formBusy && <Loader2 className="h-3 w-3 animate-spin mr-1" />}
                                  {form.isEnabled ? "Enabled" : "Enable"}
                                </Button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        title="Disconnect Meta Account?"
        description="This will deactivate your connected Facebook Pages, clear stored Meta credentials, and attempt to revoke authorization. All existing CRM customers, enquiries, and historical imports will be preserved."
        confirmText="Disconnect Meta"
        variant="destructive"
        loading={disconnecting}
        onConfirm={handleDisconnect}
      />
    </div>
  );
}
