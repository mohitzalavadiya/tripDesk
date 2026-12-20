"use client";

import { useAuth } from "@/context/auth-context";
import { OwnerRestrictedCard } from "@/components/shared/owner-restricted-card";

import {
BookingStatusBadge,
PaymentStatusBadge,
} from "@/components/booking/booking-status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { TableSkeleton } from "@/components/shared/loading-skeletons";
import { QuotaExceededDialog } from "@/components/shared/quota-exceeded-dialog";
import { ReadOnlyBanner } from "@/components/shared/read-only-banner";
import { ReadOnlyModeDialog } from "@/components/shared/read-only-mode-dialog";
import { Button } from "@/components/ui/button";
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
Select,
SelectContent,
SelectItem,
SelectTrigger,
SelectValue,
} from "@/components/ui/select";
import {
Table,
TableBody,
TableCell,
TableHead,
TableHeader,
TableRow,
} from "@/components/ui/table";
import { useSubscription } from "@/context/subscription-context";
import { bookingClient,BookingWithRelations } from "@/lib/api-client";
import { formatCurrency } from "@/lib/costing-engine";
import { getErrorMessage } from "@/lib/utils";
import { BookingPaymentStatus,BookingStatus } from "@prisma/client";
import {
CalendarCheck,
ChevronLeft,
ChevronRight,
Compass,
Eye,
Layers,
MoreVertical,
Plus,
Search,
Trash2,
X
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

const PAYMENT_FILTER_LABELS: Record<string, string> = {
  all: "All",
  [BookingPaymentStatus.UNPAID]: "Unpaid",
  [BookingPaymentStatus.PARTIALLY_PAID]: "Partially Paid",
  [BookingPaymentStatus.PAID]: "Fully Paid",
};

export default function BookingsDashboardPage() {
  const { isAgencyStaff: __isStaffGuard, hasStaffPermission: __hasStaffPermGuard } = useAuth();
  if (__isStaffGuard && !__hasStaffPermGuard("BOOKINGS", "view")) {
    return (
      <div className="max-w-7xl mx-auto p-4 sm:p-6">
        <OwnerRestrictedCard
          featureName="Bookings Workspace"
          badgeText="Access Restricted"
          description="You do not have permission to view this section. Please contact your Agency Owner to request access."
        />
      </div>
    );
  }

  return <BookingsDashboardPageContent />;
}

function BookingsDashboardPageContent() {
  const router = useRouter();
  const { isAgencyStaff, hasStaffPermission } = useAuth();
  const canDeleteBooking = !isAgencyStaff || hasStaffPermission("BOOKINGS", "delete");
  const { canCreate, overview, isReadOnly: subReadOnly, readOnlyReason } = useSubscription();

  // Data states
  const [bookings, setBookings] = React.useState<BookingWithRelations[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [isReadOnly, setIsReadOnly] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [showQuotaDialog, setShowQuotaDialog] = React.useState(false);
  const [showReadOnlyDialog, setShowReadOnlyDialog] = React.useState(false);

  const effectiveReadOnly = isReadOnly || subReadOnly;

  const handleNewBooking = () => {
    if (effectiveReadOnly) {
      setShowReadOnlyDialog(true);
      return;
    }
    const decision = canCreate("BOOKINGS");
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
    router.push("/bookings/new");
  };

  // Search & Filter states
  const [search, setSearch] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [paymentFilter, setPaymentFilter] = React.useState<string>("all");
  const [page, setPage] = React.useState(1);
  const [pagination, setPagination] = React.useState({
    total: 0,
    page: 1,
    limit: 20,
    totalPages: 1,
  });

  // Debounce search (300ms)
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Restore filters from URL if present
  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const urlStatus = params.get("status");
      const urlPayment = params.get("paymentStatus");
      if (urlStatus) setStatusFilter(urlStatus);
      if (urlPayment) setPaymentFilter(urlPayment);
    }
  }, []);

  // Fetch real bookings from database API
  const fetchBookings = React.useCallback(async (isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      setError(null);

      const res = await bookingClient.getBookings({
        search: debouncedSearch || undefined,
        status: statusFilter !== "all" ? (statusFilter as BookingStatus) : undefined,
        paymentStatus: paymentFilter !== "all" ? (paymentFilter as BookingPaymentStatus) : undefined,
        page,
        limit: 20,
        sortBy: "createdAt",
        sortOrder: "desc",
      });

      if (res.success && res.data) {
        setBookings(res.data);
        setPagination(res.meta);
      }
    } catch (err: any) {
      if (err?.code === "READ_ONLY_ACCESS" || err?.statusCode === 403) {
        setIsReadOnly(true);
      }
      setError(getErrorMessage(err, "Unable to load bookings. Please try again."));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, paymentFilter, page]);

  React.useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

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
    setPaymentFilter("all");
    setPage(1);
  };

  const isFilterActive = search.trim() !== "" || statusFilter !== "all" || paymentFilter !== "all";

  // Soft Archive Booking
  const handleDelete = (id: string, number: string) => {
    if (isReadOnly) {
      toast.error("Subscription expired. Modifications are restricted to read-only mode.");
      return;
    }

    setConfirmAction({
      title: "Archive booking?",
      description: `Archive booking ${number}? Historical payment audit trails and linked trip details will remain safe.`,
      confirmText: "Archive Booking",
      variant: "destructive",
      action: async () => {
        try {
          setActionLoading(true);
          setDeletingId(id);
          await bookingClient.deleteBooking(id);
          toast.success(`Booking ${number} archived successfully.`);
          setConfirmAction(null);
          await fetchBookings(true);
        } catch (err: any) {
          toast.error(getErrorMessage(err, "We couldn't archive the booking. Please try again."));
        } finally {
          setActionLoading(false);
          setDeletingId(null);
        }
      },
    });
  };

  const formatDateDisplay = (date: Date | string | null | undefined) => {
    if (!date) return "TBD";
    return new Date(date).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-gradient-to-b from-slate-50 to-slate-100/50 pb-4 md:pb-6">
      <div className="max-w-[1550px] mx-auto px-3 sm:px-5 lg:px-6 pt-3 sm:pt-4 space-y-3">
        {/* Read-Only Banner */}
        {isReadOnly && <ReadOnlyBanner moduleName="Bookings & Reservations" />}

        {/* Compact Header */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 bg-white border border-slate-200/80 rounded-xl px-4 py-2.5 sm:px-5 sm:py-3 shadow-xs relative overflow-hidden">
          <div className="absolute top-0 right-0 w-80 h-full bg-gradient-to-l from-indigo-50/70 via-indigo-50/20 to-transparent pointer-events-none" />

          {/* Left Title & Telemetry */}
          <div className="space-y-1.5 z-10 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold tracking-wide uppercase bg-emerald-50 text-emerald-700 border border-emerald-100 shrink-0 whitespace-nowrap">
                <CalendarCheck className="h-3 w-3 text-emerald-500" />
                Bookings
              </span>
              <span className="text-slate-300">•</span>
              <span className="text-xs font-semibold text-slate-500 shrink-0 whitespace-nowrap">
                {pagination.total} managed
              </span>
              <span className="text-slate-300 hidden sm:inline">•</span>
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                {[
                  { label: "All", value: "all" },
                  { label: "Draft", value: BookingStatus.DRAFT },
                  { label: "Confirmed", value: BookingStatus.CONFIRMED },
                  { label: "On Trip", value: BookingStatus.ONGOING },
                  { label: "Completed", value: BookingStatus.COMPLETED },
                  { label: "Cancelled", value: BookingStatus.CANCELLED },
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
                Bookings & Operations
              </h1>
              <span className="text-xs font-medium text-slate-500 hidden md:inline-block">
                Confirmed itineraries, travel schedules, and payment ledgers
              </span>
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-2 z-10 w-full sm:w-auto self-start lg:self-center">
            <Button
              onClick={handleNewBooking}
              disabled={isReadOnly}
              className="w-full sm:w-auto justify-center bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8.5 px-3.5 rounded-lg shadow-xs gap-1.5 cursor-pointer transition-all disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              New Booking
            </Button>
          </div>
        </div>

        {/* Master Card (Filter Bar + Table) */}
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
          {/* Search Toolbar */}
          <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3.5 bg-white">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-2xl">
                <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search by booking number, trip title, customer name, phone..."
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

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-500 uppercase shrink-0">Payment:</span>
                  <Select
                    value={paymentFilter}
                    onValueChange={(val) => {
                      if (val) {
                        setPaymentFilter(val);
                        setPage(1);
                      }
                    }}
                  >
                    <SelectTrigger className="h-9.5 text-xs rounded-xl bg-slate-50/70 border-slate-200 hover:border-slate-300 text-slate-800 font-medium focus-visible:ring-2 focus-visible:ring-indigo-500/20 focus-visible:border-indigo-500 transition-all select-none w-[130px] sm:w-[140px]">
                      <SelectValue placeholder="All">
                        {(val) => PAYMENT_FILTER_LABELS[val] ?? "All"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent className="rounded-2xl bg-white/95 backdrop-blur-md p-1.5 text-slate-800 shadow-xl border border-slate-200/90 z-50">
                      <SelectItem value="all">All</SelectItem>
                      <SelectItem value={BookingPaymentStatus.UNPAID}>Unpaid</SelectItem>
                      <SelectItem value={BookingPaymentStatus.PARTIALLY_PAID}>Partially Paid</SelectItem>
                      <SelectItem value={BookingPaymentStatus.PAID}>Fully Paid</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </div>

          {/* Loading State */}
          {loading && bookings.length === 0 && (
            <div className="p-4">
              <TableSkeleton rows={6} />
            </div>
          )}

          {/* Error State */}
          {!loading && error && bookings.length === 0 && (
            <div className="p-8">
              <ErrorState
                title="Unable to load bookings"
                description={error}
                onRetry={() => fetchBookings()}
              />
            </div>
          )}

          {/* Table Content */}
          {(!loading || bookings.length > 0) && !error && bookings.length === 0 ? (
            <div className="p-12 text-center">
              <EmptyState
                icon={CalendarCheck}
                title={isFilterActive ? "No matching bookings found" : "No bookings confirmed yet"}
                description={
                  isFilterActive
                    ? "Try adjusting your search or status filter."
                    : "Convert accepted client quotations or create a new booking to start managing operations and payments."
                }
                actionText={isFilterActive ? "Clear Filter" : "Create New Booking"}
                onAction={isFilterActive ? handleClearFilters : () => router.push("/bookings/new")}
              />
            </div>
          ) : (!loading || bookings.length > 0) && !error && (
            <div className="overflow-hidden">
              <div className="hidden lg:block overflow-x-auto max-h-[calc(100vh-420px)] min-h-[300px] overflow-y-auto custom-scrollbar overscroll-contain">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-sm shadow-2xs">
                    <TableRow className="hover:bg-transparent bg-slate-50/90 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 font-semibold select-none">
                      <TableHead className="py-3 px-4 font-bold text-slate-600 w-[240px]">Booking</TableHead>
                      <TableHead className="py-3 px-4 font-bold text-slate-600">Customer & Contact</TableHead>
                      <TableHead className="py-3 px-4 font-bold text-slate-600">Travel Schedule</TableHead>
                      <TableHead className="py-3 px-4 font-bold text-slate-600">Status</TableHead>
                      <TableHead className="py-3 px-4 font-bold text-slate-600">Financial Ledger</TableHead>
                      <TableHead className="py-3 px-4 w-[110px] text-right font-bold text-slate-600">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bookings.map((b) => (
                      <TableRow
                        key={b.id}
                        onClick={() => router.push(`/bookings/${b.id}`)}
                        className="hover:bg-slate-50/70 cursor-pointer transition-colors group border-b border-slate-100/80"
                      >
                        <TableCell className="py-3.5 px-4 font-medium text-slate-900">
                          <div className="flex items-center gap-3">
                            <div className="h-8 w-8 rounded-full bg-emerald-50 text-emerald-700 font-bold text-xs flex items-center justify-center border border-emerald-100 shrink-0">
                              <CalendarCheck className="h-4 w-4" />
                            </div>
                            <div className="flex flex-col min-w-0">
                              <span className="font-bold text-slate-900 text-xs truncate group-hover:text-indigo-600 transition-colors">
                                {b.bookingNumber}
                              </span>
                              <span className="text-[11px] text-slate-500 truncate">
                                {b.trip?.title || "Direct Itinerary"}
                              </span>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="py-3.5 px-4">
                          <div className="flex flex-col text-xs">
                            <span className="font-semibold text-slate-800">{b.customer?.name}</span>
                            <span className="text-[11px] text-slate-500">
                              {b.customer?.phone} {b.customer?.email ? `• ${b.customer.email}` : ""}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="py-3.5 px-4 text-xs text-slate-600">
                          <div className="flex flex-col">
                            <span className="font-medium text-slate-800">
                              {formatDateDisplay(b.travelStartDate)} → {formatDateDisplay(b.travelEndDate)}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              Booked on {formatDateDisplay(b.bookingDate)}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="py-3.5 px-4">
                          <div className="flex flex-col gap-1">
                            <BookingStatusBadge status={b.status} />
                            <PaymentStatusBadge status={b.paymentStatus} />
                          </div>
                        </TableCell>

                        <TableCell className="py-3.5 px-4">
                          <div className="flex flex-col text-xs">
                            <span className="font-extrabold text-slate-900 text-sm">
                              {formatCurrency(Number(b.totalAmount))}
                            </span>
                            <div className="flex items-center gap-2 text-[10px]">
                              <span className="text-emerald-700 font-bold">
                                Paid: {formatCurrency(Number(b.paidAmount))}
                              </span>
                              <span className="text-slate-300">•</span>
                              <span className="text-rose-700 font-bold">
                                Due: {formatCurrency(Number(b.balanceAmount))}
                              </span>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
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
                                  Booking Actions
                                </DropdownMenuLabel>
                                <DropdownMenuItem
                                  onClick={() => router.push(`/bookings/${b.id}`)}
                                  className="text-xs cursor-pointer rounded-md"
                                >
                                  <Eye className="mr-2 h-3.5 w-3.5 text-slate-400" />
                                  View Booking Workspace
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => router.push(`/operations/${b.tripId}`)}
                                  className="text-xs cursor-pointer rounded-md text-indigo-600 font-medium"
                                >
                                  <Compass className="mr-2 h-3.5 w-3.5 text-indigo-500" />
                                  Operations Workspace
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => router.push(`/trips/${b.tripId}`)}
                                  className="text-xs cursor-pointer rounded-md"
                                >
                                  <Layers className="mr-2 h-3.5 w-3.5 text-slate-400" />
                                  Open Trip Workspace
                                </DropdownMenuItem>
                                {canDeleteBooking && (
                                  <DropdownMenuItem
                                    onClick={() => handleDelete(b.id, b.bookingNumber)}
                                    disabled={isReadOnly || deletingId === b.id}
                                    className="text-xs text-rose-600 hover:bg-rose-50 cursor-pointer rounded-md disabled:opacity-50"
                                  >
                                    <Trash2 className="mr-2 h-3.5 w-3.5 text-rose-500" />
                                    {deletingId === b.id ? "Archiving..." : "Archive Booking"}
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuGroup>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Card View */}
              <div className="block lg:hidden divide-y divide-slate-100">
                {bookings.map((b) => (
                  <div
                    key={b.id}
                    onClick={() => router.push(`/bookings/${b.id}`)}
                    className="p-4 space-y-2.5 hover:bg-slate-50/50 cursor-pointer active:bg-slate-100 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-slate-900 text-xs">{b.bookingNumber}</h4>
                        <p className="text-[11px] text-slate-500">{b.trip?.title} • {b.customer?.name}</p>
                      </div>
                      <div className="flex flex-col gap-1 items-end">
                        <BookingStatusBadge status={b.status} />
                        <PaymentStatusBadge status={b.paymentStatus} />
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs font-bold text-slate-900 pt-1">
                      <span>{formatCurrency(Number(b.totalAmount))}</span>
                      <span className="text-[11px] font-semibold text-rose-600">
                        Due: {formatCurrency(Number(b.balanceAmount))}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Master Footer with Pagination */}
          <div className="px-5 py-3.5 bg-slate-50/60 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 font-medium">
            <span>
              Showing <strong className="text-slate-800">{bookings.length}</strong> of{" "}
              <strong className="text-slate-800">{pagination.total}</strong> bookings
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
      </div>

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
        actionName="Creating new bookings"
      />

      {/* Quota Exceeded Dialog */}
      <QuotaExceededDialog
        open={showQuotaDialog}
        onOpenChange={setShowQuotaDialog}
        resourceName="Bookings"
        currentUsage={overview?.usage?.BOOKINGS?.currentUsage}
        limit={overview?.usage?.BOOKINGS?.limit}
        planName={overview?.subscription?.plan?.name}
      />
    </div>
  );
}
