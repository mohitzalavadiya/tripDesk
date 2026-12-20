"use client";

import { useAuth } from "@/context/auth-context";
import { OwnerRestrictedCard } from "@/components/shared/owner-restricted-card";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { TableSkeleton } from "@/components/shared/loading-skeletons";
import { QuotaExceededDialog } from "@/components/shared/quota-exceeded-dialog";
import { ReadOnlyBanner } from "@/components/shared/read-only-banner";
import { ReadOnlyModeDialog } from "@/components/shared/read-only-mode-dialog";
import { Button } from "@/components/ui/button";
import {
Dialog,
DialogClose,
DialogContent,
DialogDescription,
DialogFooter,
DialogHeader,
DialogTitle,
} from "@/components/ui/dialog";
import {
DropdownMenu,
DropdownMenuContent,
DropdownMenuGroup,
DropdownMenuItem,
DropdownMenuLabel,
DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
Table,
TableBody,
TableCell,
TableHead,
TableHeader,
TableRow,
} from "@/components/ui/table";
import { useSubscription } from "@/context/subscription-context";
import { quotationClient,QuotationWithRelations } from "@/lib/api-client";
import { formatCurrency } from "@/lib/costing-engine";
import { getErrorMessage } from "@/lib/utils";
import { QuotationStatus } from "@prisma/client";
import {
CheckCircle2,
ChevronLeft,
ChevronRight,
Clock,
Download,
Edit,
ExternalLink,
Eye,
FileText,
MoreVertical,
Plus,
Search,
Send,
Share2,
Trash2,
X
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

export function QuotationStatusBadge({ status }: { status: QuotationStatus | string }) {
  switch (status) {
    case QuotationStatus.ACCEPTED:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="h-3 w-3" /> Accepted
        </span>
      );
    case QuotationStatus.SENT:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
          <Send className="h-3 w-3" /> Sent
        </span>
      );
    case QuotationStatus.VIEWED:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
          <Eye className="h-3 w-3" /> Viewed
        </span>
      );
    case QuotationStatus.REJECTED:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          <X className="h-3 w-3" /> Rejected
        </span>
      );
    case QuotationStatus.EXPIRED:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
          <Clock className="h-3 w-3" /> Expired
        </span>
      );
    case QuotationStatus.CANCELLED:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
          Cancelled
        </span>
      );
    case QuotationStatus.DRAFT:
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
          Draft
        </span>
      );
  }
}

export default function QuotationsPage() {
  const { isAgencyStaff: __isStaffGuard, hasStaffPermission: __hasStaffPermGuard } = useAuth();
  if (__isStaffGuard && !__hasStaffPermGuard("QUOTATIONS", "view")) {
    return (
      <div className="max-w-7xl mx-auto p-4 sm:p-6">
        <OwnerRestrictedCard
          featureName="Quotations & Proposals"
          badgeText="Access Restricted"
          description="You do not have permission to view this section. Please contact your Agency Owner to request access."
        />
      </div>
    );
  }

  return <QuotationsPageContent />;
}

function QuotationsPageContent() {
  const router = useRouter();
  const { isAgencyStaff, hasStaffPermission } = useAuth();
  const canCreateQuotation = !isAgencyStaff || hasStaffPermission("QUOTATIONS", "create");
  const canDeleteQuotation = !isAgencyStaff || hasStaffPermission("QUOTATIONS", "delete");
  const { canCreate, overview, isReadOnly: subReadOnly, readOnlyReason } = useSubscription();

  // Data states
  const [quotations, setQuotations] = React.useState<QuotationWithRelations[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [isReadOnly, setIsReadOnly] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [showQuotaDialog, setShowQuotaDialog] = React.useState(false);
  const [showReadOnlyDialog, setShowReadOnlyDialog] = React.useState(false);

  const effectiveReadOnly = isReadOnly || subReadOnly;

  const handleGenerateQuotation = () => {
    if (effectiveReadOnly) {
      setShowReadOnlyDialog(true);
      return;
    }
    const decision = canCreate("QUOTATIONS");
    if (!decision.allowed) {
      if (decision.reason === "READ_ONLY_SUBSCRIPTION") {
        setShowReadOnlyDialog(true);
        return;
      }
      if (decision.reason === "QUOTA_EXCEEDED") {
        setShowQuotaDialog(true);
        return;
      }
    }
    router.push("/trips");
  };

  // Filter & Search states
  const [search, setSearch] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [page, setPage] = React.useState(1);
  const [pagination, setPagination] = React.useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
  });

  // Share Modal State
  const [shareQuote, setShareQuote] = React.useState<QuotationWithRelations | null>(null);
  const [isShareModalOpen, setIsShareModalOpen] = React.useState(false);

  // Debounce search (300ms)
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Restore status filter from URL if present
  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const urlStatus = params.get("status");
      if (urlStatus) setStatusFilter(urlStatus);
    }
  }, []);

  // Fetch real quotations from database API
  const fetchQuotations = React.useCallback(async (isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      setError(null);

      const res = await quotationClient.getQuotations({
        search: debouncedSearch || undefined,
        status: statusFilter !== "all" ? (statusFilter as QuotationStatus) : undefined,
        page,
        limit: 20,
        sortBy: "createdAt",
        sortOrder: "desc",
      });

      if (res.success && res.data) {
        setQuotations(res.data);
        setPagination(res.meta);
      }
    } catch (err: any) {
      if (err?.code === "READ_ONLY_ACCESS" || err?.statusCode === 403) {
        setIsReadOnly(true);
      }
      setError(getErrorMessage(err, "Unable to load quotations. Please try again."));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, page]);

  React.useEffect(() => {
    fetchQuotations();
  }, [fetchQuotations]);

  const [confirmAction, setConfirmAction] = React.useState<{
    title: string;
    description: string;
    confirmText: string;
    variant?: "destructive" | "default" | "warning";
    action: () => Promise<void>;
  } | null>(null);
  const [actionLoading, setActionLoading] = React.useState(false);

  const handleClearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setStatusFilter("all");
    setPage(1);
  };

  const isFilterActive = search.trim() !== "" || statusFilter !== "all";

  // Soft Archive Quotation
  const handleDelete = (id: string, number: string) => {
    if (isReadOnly) {
      toast.error("Subscription expired. Modifications are restricted to read-only mode.");
      return;
    }

    setConfirmAction({
      title: "Archive quotation?",
      description: `Archive quotation ${number}? Historical costing snapshots and client proposals will remain safe.`,
      confirmText: "Archive Quotation",
      variant: "destructive",
      action: async () => {
        try {
          setActionLoading(true);
          setDeletingId(id);
          await quotationClient.deleteQuotation(id);
          toast.success(`Quotation ${number} archived successfully.`);
          setConfirmAction(null);
          await fetchQuotations(true);
        } catch (err: any) {
          toast.error(getErrorMessage(err, "We couldn't archive the quotation. Please try again."));
        } finally {
          setActionLoading(false);
          setDeletingId(null);
        }
      },
    });
  };

  const handleOpenShare = (q: QuotationWithRelations) => {
    setShareQuote(q);
    setIsShareModalOpen(true);
  };

  const copyShareLink = (token: string | null) => {
    if (!token) return;
    const url = `${window.location.origin}/q/${token}`;
    navigator.clipboard.writeText(url);
    toast.success("Public quotation link copied to clipboard!");
  };

  return (
    <div className="min-h-[calc(100vh-64px)] w-full min-w-0 overflow-x-hidden bg-gradient-to-b from-slate-50 to-slate-100/50 pb-4 md:pb-6">
      <div className="max-w-[1550px] w-full min-w-0 mx-auto px-3 sm:px-5 lg:px-6 pt-3 sm:pt-4 space-y-3">
        {/* Read-Only Banner */}
        {isReadOnly && <ReadOnlyBanner moduleName="Quotations & Proposals" />}

        {/* Compact Header */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 bg-white border border-slate-200/80 rounded-xl px-4 py-2.5 sm:px-5 sm:py-3 shadow-xs relative overflow-hidden">
          <div className="absolute top-0 right-0 w-80 h-full bg-gradient-to-l from-indigo-50/70 via-indigo-50/20 to-transparent pointer-events-none" />

          {/* Left Title & Telemetry */}
          <div className="space-y-1.5 z-10 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold tracking-wide uppercase bg-indigo-50 text-indigo-700 border border-indigo-100 shrink-0 whitespace-nowrap">
                <FileText className="h-3 w-3 text-indigo-500 shrink-0" />
                Proposals
              </span>
              <span className="text-slate-300 hidden xs:inline">•</span>
              <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">
                {pagination.total} generated
              </span>
              <span className="text-slate-300 hidden sm:inline">•</span>
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                {[
                  { label: "All", value: "all" },
                  { label: "Draft", value: QuotationStatus.DRAFT },
                  { label: "Sent", value: QuotationStatus.SENT },
                  { label: "Viewed", value: QuotationStatus.VIEWED },
                  { label: "Accepted", value: QuotationStatus.ACCEPTED },
                  { label: "Rejected", value: QuotationStatus.REJECTED },
                ].map((tab) => (
                  <button
                    key={tab.value}
                    onClick={() => {
                      setStatusFilter(tab.value);
                      setPage(1);
                    }}
                    className={`px-2 py-0.5 rounded-md font-semibold text-[11px] transition-colors cursor-pointer ${
                      statusFilter === tab.value
                        ? "bg-indigo-600 text-white shadow-2xs"
                        : "bg-slate-100/80 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-900">
                Quotations & Proposals
              </h1>
              <span className="text-xs font-medium text-slate-500 hidden md:inline-block">
                Generate, snapshot, and share client pricing proposals
              </span>
            </div>
          </div>

          {/* Right Action Controls */}
          {canCreateQuotation && (
            <div className="flex items-center gap-2 z-10 w-full sm:w-auto lg:self-center min-w-0">
              <Button
                onClick={handleGenerateQuotation}
                disabled={isReadOnly}
                className="w-full sm:w-auto justify-center bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8.5 px-3.5 rounded-lg shadow-xs gap-1.5 cursor-pointer transition-all disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                Generate from Trip
              </Button>
            </div>
          )}
        </div>

        {/* Master Card (Filter Bar + Table) */}
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
          {/* Search Toolbar */}
          <div className="p-3.5 sm:p-5 border-b border-slate-100 space-y-3.5 bg-white">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-2xl">
                <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search by quote number, title, customer name, or trip title..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-10 pr-9 h-9.5 text-xs bg-slate-50/70 border-slate-200 hover:border-slate-300 focus-visible:ring-2 focus-visible:ring-indigo-500/20 focus-visible:border-indigo-500 focus-visible:bg-white rounded-xl transition-all"
                />
                {search && (
                  <button
                    onClick={() => setSearch("")}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Loading State */}
          {loading && quotations.length === 0 && (
            <div className="p-4">
              <TableSkeleton rows={6} />
            </div>
          )}

          {/* Error State */}
          {!loading && error && quotations.length === 0 && (
            <div className="p-8">
              <ErrorState
                title="Unable to load quotations"
                description={error}
                onRetry={() => fetchQuotations()}
              />
            </div>
          )}

          {/* Table Content */}
          {(!loading || quotations.length > 0) && !error && quotations.length === 0 ? (
            <div className="p-12 text-center">
              <EmptyState
                icon={FileText}
                title={isFilterActive ? "No matching quotations found" : "No quotations generated yet"}
                description={
                  isFilterActive
                    ? "Try adjusting your search or status filter."
                    : "Select a trip from your workspace to automatically snapshot costing and generate client proposals."
                }
                actionText={isFilterActive ? "Clear Filter" : "Go to Trips"}
                onAction={isFilterActive ? handleClearFilters : () => router.push("/trips")}
              />
            </div>
          ) : (!loading || quotations.length > 0) && !error && (
            <div className="overflow-hidden">
              <div className="hidden lg:block overflow-x-auto max-h-[calc(100vh-420px)] min-h-[300px] overflow-y-auto custom-scrollbar overscroll-contain">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-sm shadow-2xs">
                    <TableRow className="hover:bg-transparent bg-slate-50/90 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 font-semibold select-none">
                      <TableHead className="py-3 px-4 font-bold text-slate-600 w-[260px]">Quotation</TableHead>
                      <TableHead className="py-3 px-4 font-bold text-slate-600">Trip & Customer</TableHead>
                      <TableHead className="py-3 px-4 font-bold text-slate-600">Status</TableHead>
                      <TableHead className="py-3 px-4 font-bold text-slate-600">Line Items</TableHead>
                      <TableHead className="py-3 px-4 font-bold text-slate-600">Proposal Value</TableHead>
                      <TableHead className="py-3 px-4 w-[110px] text-right font-bold text-slate-600">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {quotations.map((q) => (
                      <TableRow
                        key={q.id}
                        onClick={() => router.push(`/trips/${q.tripId}/quotation`)}
                        className="hover:bg-slate-50/70 cursor-pointer transition-colors group border-b border-slate-100/80"
                      >
                        <TableCell className="py-3.5 px-4 font-medium text-slate-900">
                          <div className="flex items-center gap-3">
                            <div className="h-8 w-8 rounded-full bg-indigo-50 text-indigo-700 font-bold text-xs flex items-center justify-center border border-indigo-100 shrink-0">
                              <FileText className="h-4 w-4" />
                            </div>
                            <div className="flex flex-col min-w-0">
                              <span className="font-bold text-slate-900 text-xs truncate group-hover:text-indigo-600 transition-colors">
                                {q.quotationNumber}
                              </span>
                              <span className="text-[11px] text-slate-500 truncate">
                                {q.title || `V${q.version}`}
                              </span>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="py-3.5 px-4">
                          <div className="flex flex-col text-xs">
                            <span className="font-semibold text-slate-800">{q.trip?.title || "Trip Workspace"}</span>
                            <span className="text-[11px] text-slate-500">
                              {q.customer?.name} {q.customer?.phone ? `(${q.customer.phone})` : ""}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="py-3.5 px-4">
                          <QuotationStatusBadge status={q.status} />
                        </TableCell>

                        <TableCell className="py-3.5 px-4 text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">{q.items?.length || 0}</span> items snapshot
                        </TableCell>

                        <TableCell className="py-3.5 px-4">
                          <div className="flex flex-col text-xs">
                            <span className="font-extrabold text-slate-900 text-sm">
                              {formatCurrency(Number(q.finalAmount))}
                            </span>
                            {Number(q.discountAmount) > 0 && (
                              <span className="text-[10px] text-emerald-600 font-medium">
                                Incl. {Number(q.discountPercentage)}% Discount
                              </span>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            {q.shareToken && (
                              <button
                                onClick={() => handleOpenShare(q)}
                                title="Share proposal"
                                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold cursor-pointer"
                              >
                                <Share2 className="h-3.5 w-3.5" />
                              </button>
                            )}

                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    variant="ghost"
                                    className="h-8 w-8 p-0 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                                  >
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                }
                              />
                              <DropdownMenuContent align="end" className="bg-white border border-slate-200 shadow-md rounded-xl p-1 w-44">
                                <DropdownMenuGroup>
                                  <DropdownMenuLabel className="text-[10px] font-bold uppercase text-slate-400 px-2 py-1">
                                    Quotation Actions
                                  </DropdownMenuLabel>
                                  <DropdownMenuItem
                                    onClick={() => router.push(`/trips/${q.tripId}/quotation`)}
                                    className="text-xs cursor-pointer rounded-md"
                                  >
                                    <Edit className="mr-2 h-3.5 w-3.5 text-slate-400" />
                                    Edit in Workspace
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => router.push(`/trips/${q.tripId}/quotation/preview`)}
                                    className="text-xs cursor-pointer rounded-md"
                                  >
                                    <Eye className="mr-2 h-3.5 w-3.5 text-slate-400" />
                                    Preview Proposal
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => window.open(`/api/quotations/${encodeURIComponent(q.id)}/pdf`, "_blank")}
                                    className="text-xs cursor-pointer rounded-md font-medium text-indigo-600"
                                  >
                                    <Download className="mr-2 h-3.5 w-3.5 text-indigo-500" />
                                    Download PDF Proposal
                                  </DropdownMenuItem>
                                  {q.shareToken && (
                                    <DropdownMenuItem
                                      onClick={() => window.open(`/q/${q.shareToken}`, "_blank")}
                                      className="text-xs cursor-pointer rounded-md"
                                    >
                                      <ExternalLink className="mr-2 h-3.5 w-3.5 text-slate-400" />
                                      Open Public Link
                                    </DropdownMenuItem>
                                  )}
                                  {canDeleteQuotation && (
                                    <DropdownMenuItem
                                      onClick={() => handleDelete(q.id, q.quotationNumber)}
                                      disabled={isReadOnly || deletingId === q.id}
                                      className="text-xs text-rose-600 hover:bg-rose-50 cursor-pointer rounded-md disabled:opacity-50"
                                    >
                                      <Trash2 className="mr-2 h-3.5 w-3.5 text-rose-500" />
                                      {deletingId === q.id ? "Archiving..." : "Archive Quotation"}
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuGroup>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Card View */}
              <div className="block lg:hidden divide-y divide-slate-100">
                {quotations.map((q) => (
                  <div
                    key={q.id}
                    onClick={() => router.push(`/trips/${q.tripId}/quotation`)}
                    className="p-4 space-y-2.5 hover:bg-slate-50/50 cursor-pointer active:bg-slate-100 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <h4 className="font-bold text-slate-900 text-xs truncate">{q.quotationNumber}</h4>
                        <p className="text-[11px] text-slate-500 truncate">{q.trip?.title} • {q.customer?.name}</p>
                      </div>
                      <div className="shrink-0">
                        <QuotationStatusBadge status={q.status} />
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs font-bold text-slate-900 pt-1">
                      <span>{formatCurrency(Number(q.finalAmount))}</span>
                      <span className="text-[11px] font-normal text-slate-500">{q.items?.length || 0} items</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Master Footer with Pagination */}
          <div className="px-5 py-3.5 bg-slate-50/60 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 font-medium">
            <span>
              Showing <strong className="text-slate-800">{quotations.length}</strong> of{" "}
              <strong className="text-slate-800">{pagination.total}</strong> proposals
            </span>

            {pagination.totalPages > 1 && (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-2.5 text-xs rounded-lg cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5 mr-1" /> Prev
                </Button>
                <span className="text-xs font-bold text-slate-700 px-1">
                  {page} / {pagination.totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= pagination.totalPages || loading}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  className="h-8 px-2.5 text-xs rounded-lg cursor-pointer"
                >
                  Next <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Share Link Modal */}
        {shareQuote && (
          <Dialog open={isShareModalOpen} onOpenChange={setIsShareModalOpen}>
            <DialogContent className="bg-white border border-slate-200 rounded-2xl max-w-md p-6 shadow-xl">
              <DialogHeader>
                <DialogTitle className="text-slate-900 font-bold text-base flex items-center gap-2">
                  <Share2 className="h-4 w-4 text-indigo-600" />
                  <span>Share Customer Proposal</span>
                </DialogTitle>
                <DialogDescription className="text-slate-500 text-xs mt-1">
                  Send this public interactive proposal link to {shareQuote.customer?.name}.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3.5 mt-4 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Proposal Reference</span>
                  <p className="font-bold text-slate-900">{shareQuote.quotationNumber} — {shareQuote.title}</p>
                  <p className="text-indigo-600 font-extrabold text-sm">{formatCurrency(Number(shareQuote.finalAmount))}</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Public Share URL</label>
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={typeof window !== "undefined" ? `${window.location.origin}/q/${shareQuote.shareToken}` : ""}
                      className="h-9 bg-slate-50 text-xs select-all font-mono"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => copyShareLink(shareQuote.shareToken)}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs px-3 h-9 rounded-lg shrink-0 cursor-pointer"
                    >
                      Copy Link
                    </Button>
                  </div>
                </div>
              </div>

              <DialogFooter className="mt-6 flex justify-end">
                <DialogClose
                  render={
                    <Button type="button" variant="outline" size="sm" className="bg-white border-slate-200 text-xs font-semibold rounded-xl">
                      Close
                    </Button>
                  }
                />
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}

        {/* Confirmation Dialog */}
        <ConfirmDialog
          open={confirmAction !== null}
          onOpenChange={(open) => {
            if (!open && !actionLoading) setConfirmAction(null);
          }}
          title={confirmAction?.title || ""}
          description={confirmAction?.description || ""}
          confirmText={confirmAction?.confirmText || "Confirm"}
          variant={confirmAction?.variant || "destructive"}
          loading={actionLoading}
          onConfirm={async () => {
            if (confirmAction?.action) {
              await confirmAction.action();
            }
          }}
        />
        {/* Read-Only Mode Dialog */}
        <ReadOnlyModeDialog
          open={showReadOnlyDialog}
          onOpenChange={setShowReadOnlyDialog}
          reason={readOnlyReason}
          actionName="Generating new quotations"
        />

        {/* Quota Exceeded Dialog */}
        <QuotaExceededDialog
          open={showQuotaDialog}
          onOpenChange={setShowQuotaDialog}
          resourceName="Quotations"
          currentUsage={overview?.usage?.QUOTATIONS?.currentUsage}
          limit={overview?.usage?.QUOTATIONS?.limit}
          planName={overview?.subscription?.plan?.name}
        />
      </div>
    </div>
  );
}
