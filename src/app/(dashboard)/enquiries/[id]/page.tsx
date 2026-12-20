"use client";

import { useAuth } from "@/context/auth-context";
import { OwnerRestrictedCard } from "@/components/shared/owner-restricted-card";

import { AssignLeadModal } from "@/components/enquiries/assign-lead-modal";
import { PriorityBadge,StatusBadge } from "@/components/enquiries/status-badge";
import { QuickLogModal } from "@/components/enquiries/quick-log-modal";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DestinationMultiSelect } from "@/components/shared/destination-multi-select";
import { ReadOnlyBanner } from "@/components/shared/read-only-banner";
import { classifyEnquiryUrgency, stripIdempotencyMarker } from "@/lib/utils/crm-urgency";
import {
  formatDestinationSummaryFromIds,
  matchDestinationIdsFromText,
} from "@/lib/utils/destination-matching";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
Dialog,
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
import { Textarea } from "@/components/ui/textarea";
import {
CrmTimelineEvent,
destinationClient,
enquiryClient,
EnquiryWithRelations,
} from "@/lib/api-client";
import { formatCurrency } from "@/lib/costing-engine";
import { formatEnumLabel } from "@/lib/utils/enum-formatters";
import { STANDARD_LOST_REASONS } from "@/lib/validation/enquiry-schema";
import {
Destination,
EnquiryPriority,
EnquirySource,
EnquiryStatus,
FollowUpStatus,
FollowUpType,
} from "@prisma/client";
import {
AlertCircle,
AlertTriangle,
ArrowLeft,
Calendar,
CalendarDays,
Check,
CheckCircle2,
Clock,
Compass,
ExternalLink,
FileText,
Loader2,
Mail,
MessageSquare,
MoreVertical,
Pencil,
Phone,
Plus,
Trash2,
TrendingUp,
  User,
  UserCheck,
  UserX,
  Users,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams,useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

export default function EnquiryDetailPage() {
  const { isAgencyStaff: __isStaffGuard, hasStaffPermission: __hasStaffPermGuard } = useAuth();
  if (__isStaffGuard && !__hasStaffPermGuard("ENQUIRY_DETAIL", "view")) {
    return (
      <div className="max-w-7xl mx-auto p-4 sm:p-6">
        <OwnerRestrictedCard
          featureName="Enquiry Details"
          badgeText="Access Restricted"
          description="You do not have permission to view this section. Please contact your Agency Owner to request access."
        />
      </div>
    );
  }

  return <EnquiryDetailPageContent />;
}

function EnquiryDetailPageContent() {
  const { isAgencyStaff, hasStaffPermission } = useAuth();
  const canEditEnquiry = !isAgencyStaff || hasStaffPermission("ENQUIRY_DETAIL", "update");
  const canDeleteEnquiry = !isAgencyStaff || hasStaffPermission("ENQUIRY_DETAIL", "delete");
  const canReassignLead = !isAgencyStaff || hasStaffPermission("ENQUIRIES", "reassign");
  const canLogInteraction = !isAgencyStaff || hasStaffPermission("FOLLOW_UPS", "logInteraction");
  const canCreateFollowUp = !isAgencyStaff || hasStaffPermission("FOLLOW_UPS", "create");

  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  // Data states
  const [enquiry, setEnquiry] = React.useState<EnquiryWithRelations | null>(null);
  const [timeline, setTimeline] = React.useState<CrmTimelineEvent[]>([]);
  const [isRepeatCustomer, setIsRepeatCustomer] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatusCode, setErrorStatusCode] = React.useState<number | null>(null);
  const [isReadOnly, setIsReadOnly] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<"overview" | "timeline" | "followups">("overview");

  // Edit Enquiry Modal State
  const [destinations, setDestinations] = React.useState<Destination[]>([]);
  const [isEditOpen, setIsEditOpen] = React.useState(false);
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [editDestinationIds, setEditDestinationIds] = React.useState<string[]>([]);
  const [editForm, setEditForm] = React.useState({
    title: "",
    destination: "",
    origin: "",
    startDate: "",
    endDate: "",
    adults: 2,
    children: 0,
    infants: 0,
    budget: "",
    budgetType: "total" as "total" | "per_person",
    hotelCategory: "Not decided",
    mealPlan: "Not decided",
    vehiclePreference: "Not decided",
    source: EnquirySource.WHATSAPP as EnquirySource,
    priority: EnquiryPriority.MEDIUM as EnquiryPriority,
    specialRequirements: "",
    notes: "",
  });

  // Quick-Log Modal State
  const [isQuickLogOpen, setIsQuickLogOpen] = React.useState(false);
  const [quickLogFollowUpId, setQuickLogFollowUpId] = React.useState<string | null>(null);

  // Assign / Handoff Modal State
  const [isAssignOpen, setIsAssignOpen] = React.useState(false);

  // Follow-up Schedule Modal State
  const [isFollowUpOpen, setIsFollowUpOpen] = React.useState(false);
  const [followUpDate, setFollowUpDate] = React.useState("");
  const [followUpTime, setFollowUpTime] = React.useState("10:00");
  const [followUpType, setFollowUpType] = React.useState<FollowUpType>(FollowUpType.CALL);
  const [followUpPriority, setFollowUpPriority] = React.useState<EnquiryPriority>(EnquiryPriority.MEDIUM);
  const [followUpNotes, setFollowUpNotes] = React.useState("");
  const [savingFollowUp, setSavingFollowUp] = React.useState(false);

  // Mark as Lost Modal State
  const [lostModalOpen, setLostModalOpen] = React.useState(false);
  const [lostReason, setLostReason] = React.useState<string>("PRICE_TOO_HIGH");
  const [lostExplanation, setLostExplanation] = React.useState("");
  const [savingLost, setSavingLost] = React.useState(false);

  // Convert to Trip Modal State
  const [isConvertOpen, setIsConvertOpen] = React.useState(false);
  const [tripTitle, setTripTitle] = React.useState("");
  const [convertDestinationIds, setConvertDestinationIds] = React.useState<string[]>([]);
  const [tripNotes, setTripNotes] = React.useState("");
  const [converting, setConverting] = React.useState(false);

  // Archive Enquiry Modal State
  const [isArchiveOpen, setIsArchiveOpen] = React.useState(false);
  const [archiving, setArchiving] = React.useState(false);

  // Cancel Enquiry Confirmation State
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = React.useState(false);
  const [cancellingEnquiry, setCancellingEnquiry] = React.useState(false);

  // Internal Notes Editing
  const [internalNotes, setInternalNotes] = React.useState("");
  const [savingNotes, setSavingNotes] = React.useState(false);

  // Fetch real enquiry details and CRM timeline
  const fetchEnquiry = React.useCallback(async (isSilent = false) => {
    const silent = isSilent || Boolean(enquiry);
    try {
      if (!silent) setLoading(true);
      setError(null);
      setErrorStatusCode(null);

      const [enquiryRes, timelineRes] = await Promise.all([
        enquiryClient.getEnquiry(id),
        enquiryClient.getTimeline(id),
      ]);

      if (enquiryRes.success && enquiryRes.data) {
        setEnquiry(enquiryRes.data);
        setTripTitle(enquiryRes.data.title || `${enquiryRes.data.destination} Trip`);
        setInternalNotes(enquiryRes.data.internalNotes || "");
        if (enquiryRes.data.isRepeatCustomer !== undefined) {
          setIsRepeatCustomer(Boolean(enquiryRes.data.isRepeatCustomer));
        }
      }

      if (timelineRes.success && timelineRes.data) {
        setTimeline(timelineRes.data);
      }
    } catch (err: any) {
      if (err?.code === "READ_ONLY_ACCESS" || err?.statusCode === 403) {
        setIsReadOnly(true);
      }
      setErrorStatusCode(typeof err?.statusCode === "number" ? err.statusCode : null);
      setError(err?.message || "Failed to load enquiry record.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id]);

  React.useEffect(() => {
    if (id) fetchEnquiry();
  }, [id, fetchEnquiry]);

  React.useEffect(() => {
    destinationClient
      .getDestinations({ limit: 200, status: "ACTIVE" })
      .then((res) => {
        if (res.success && res.data) {
          setDestinations(res.data);
        }
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    if (enquiry && destinations.length > 0) {
      setConvertDestinationIds(matchDestinationIdsFromText(enquiry.destination, destinations));
    }
  }, [enquiry, destinations]);

  // Handle Quick Log Completion & Timeline Refresh
  const handleQuickLogSuccess = async () => {
    await fetchEnquiry();
  };

  // Update Status / Stage
  const handleStageChange = async (status: EnquiryStatus) => {
    if (isReadOnly) {
      toast.error("Subscription expired. Read-only mode is active.");
      return;
    }

    if (status === EnquiryStatus.CONVERTED) {
      toast.error("Leads cannot be manually converted. An enquiry is automatically converted when a linked booking is confirmed.");
      return;
    }

    if (status === EnquiryStatus.LOST) {
      setLostModalOpen(true);
      return;
    }

    try {
      await enquiryClient.transitionStage(id, { status });
      toast.success(`Enquiry stage updated to ${status}.`);
      await fetchEnquiry();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update stage.");
    }
  };

  const handleConfirmCancelEnquiry = async () => {
    if (cancellingEnquiry || isReadOnly || !canEditEnquiry) return;
    try {
      setCancellingEnquiry(true);
      await enquiryClient.transitionStage(id, { status: EnquiryStatus.CANCELLED });
      toast.success(`Enquiry stage updated to ${EnquiryStatus.CANCELLED}.`);
      setIsCancelConfirmOpen(false);
      await fetchEnquiry();
    } catch (err: any) {
      toast.error(err?.message || "Failed to cancel enquiry.");
    } finally {
      setCancellingEnquiry(false);
    }
  };

  // Submit Mark as Lost
  const handleLostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lostReason) {
      toast.error("Please select a structured lost reason.");
      return;
    }

    try {
      setSavingLost(true);
      const res = await enquiryClient.markLost(id, {
        lostReason,
        lostExplanation: lostExplanation.trim() || undefined,
      });

      if (res.success) {
        toast.success("Lead marked as LOST.");
        setLostModalOpen(false);
        await fetchEnquiry();
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to record lost reason.");
    } finally {
      setSavingLost(false);
    }
  };

  // Update Priority
  const handlePriorityChange = async (priority: EnquiryPriority) => {
    if (isReadOnly) {
      toast.error("Subscription expired. Read-only mode is active.");
      return;
    }

    try {
      await enquiryClient.updateEnquiry(id, { priority });
      toast.success(`Priority updated to ${priority}.`);
      await fetchEnquiry();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update priority.");
    }
  };

  // Save Internal Notes
  const handleSaveInternalNotes = async () => {
    if (isReadOnly) {
      toast.error("Subscription expired. Read-only mode is active.");
      return;
    }

    try {
      setSavingNotes(true);
      await enquiryClient.updateEnquiry(id, { internalNotes });
      toast.success("Internal agency notes updated.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to save internal notes.");
    } finally {
      setSavingNotes(false);
    }
  };

  // Convert to Trip
  const handleConvertTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) {
      toast.error("Subscription expired. Read-only mode is active.");
      return;
    }

    try {
      setConverting(true);
      const res = await enquiryClient.convertEnquiry(id, {
        title: tripTitle.trim() || undefined,
        notes: tripNotes.trim() || undefined,
        ...(convertDestinationIds.length > 0
          ? { destinationIds: convertDestinationIds }
          : {}),
      });

      if (res.success && res.data) {
        toast.success("Enquiry successfully converted to Trip workspace!");
        setIsConvertOpen(false);
        router.push(`/trips/${res.data.tripId}`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to convert enquiry.");
    } finally {
      setConverting(false);
    }
  };

  // Schedule Follow-Up
  const handleScheduleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followUpDate) {
      toast.error("Please choose a date for the follow-up.");
      return;
    }

    try {
      setSavingFollowUp(true);
      const scheduledAt = new Date(`${followUpDate}T${followUpTime || "10:00"}:00`);

      const res = await enquiryClient.createFollowUp(id, {
        type: followUpType,
        priority: followUpPriority,
        scheduledAt,
        notes: followUpNotes.trim() || undefined,
      });

      if (res.success) {
        toast.success("Follow-up scheduled successfully!");
        setIsFollowUpOpen(false);
        setFollowUpNotes("");
        await fetchEnquiry();
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to schedule follow-up.");
    } finally {
      setSavingFollowUp(false);
    }
  };

  const openEditModal = () => {
    if (!enquiry || !canEditEnquiry) return;
    const matchedIds = matchDestinationIdsFromText(enquiry.destination, destinations);
    setEditDestinationIds(matchedIds);
    setEditForm({
      title: enquiry.title || "",
      destination: enquiry.destination || "",
      origin: enquiry.origin || "",
      startDate: enquiry.startDate ? new Date(enquiry.startDate).toISOString().split("T")[0] : "",
      endDate: enquiry.endDate ? new Date(enquiry.endDate).toISOString().split("T")[0] : "",
      adults: enquiry.adults ?? 2,
      children: enquiry.children ?? 0,
      infants: enquiry.infants ?? 0,
      budget: enquiry.budget != null ? String(Number(enquiry.budget)) : "",
      budgetType: enquiry.budgetType === "per_person" ? "per_person" : "total",
      hotelCategory: enquiry.hotelCategory || "Not decided",
      mealPlan: enquiry.mealPlan || "Not decided",
      vehiclePreference: enquiry.vehiclePreference || "Not decided",
      source: enquiry.source || EnquirySource.WHATSAPP,
      priority: enquiry.priority || EnquiryPriority.MEDIUM,
      specialRequirements: enquiry.specialRequirements || "",
      notes: enquiry.notes || "",
    });
    setIsEditOpen(true);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditEnquiry) return;
    const resolvedDestination =
      editDestinationIds.length > 0
        ? formatDestinationSummaryFromIds(editDestinationIds, destinations)
        : editForm.destination.trim();
    if (!resolvedDestination) {
      toast.error("Please select at least one destination.");
      return;
    }
    if (editForm.adults < 1) {
      toast.error("At least 1 adult is required.");
      return;
    }
    if (editForm.startDate && editForm.endDate) {
      if (new Date(editForm.endDate) < new Date(editForm.startDate)) {
        toast.error("End date cannot be before start date.");
        return;
      }
    }
    const parsedBudget = editForm.budget.trim() === "" ? null : Number(editForm.budget);
    if (parsedBudget !== null && (isNaN(parsedBudget) || parsedBudget < 0)) {
      toast.error("Budget must be a valid non-negative number.");
      return;
    }

    try {
      setSavingEdit(true);
      await enquiryClient.updateEnquiry(id, {
        title: editForm.title.trim() || `${resolvedDestination} Trip`,
        destination: resolvedDestination,
        ...(editDestinationIds.length > 0 ? { destinationIds: editDestinationIds } : {}),
        origin: editForm.origin.trim() || null,
        startDate: editForm.startDate ? new Date(editForm.startDate) : null,
        endDate: editForm.endDate ? new Date(editForm.endDate) : null,
        adults: Number(editForm.adults),
        children: Number(editForm.children) || 0,
        infants: Number(editForm.infants) || 0,
        budget: parsedBudget,
        budgetType: editForm.budgetType,
        hotelCategory: editForm.hotelCategory === "Not decided" ? null : editForm.hotelCategory,
        mealPlan: editForm.mealPlan === "Not decided" ? null : editForm.mealPlan,
        vehiclePreference: editForm.vehiclePreference === "Not decided" ? null : editForm.vehiclePreference,
        source: editForm.source,
        priority: editForm.priority,
        specialRequirements: editForm.specialRequirements.trim() || null,
        notes: editForm.notes.trim() || null,
      });
      toast.success("Enquiry details updated.");
      setIsEditOpen(false);
      await fetchEnquiry();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update enquiry details.");
    } finally {
      setSavingEdit(false);
    }
  };

  // Delete Follow-Up
  const handleDeleteFollowUp = async (followUpId: string) => {
    if (isReadOnly) {
      toast.error("Subscription expired. Read-only mode is active.");
      return;
    }

    try {
      await enquiryClient.deleteFollowUp(id, followUpId);
      toast.success("Follow-up removed.");
      await fetchEnquiry();
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove follow-up.");
    }
  };

  // Soft Archive Enquiry
  const handleArchiveEnquiry = async () => {
    if (isReadOnly) {
      toast.error("Subscription expired. Read-only mode is active.");
      return;
    }

    if (!enquiry) return;

    try {
      setArchiving(true);
      await enquiryClient.archiveEnquiry(id);
      toast.success(`Enquiry ${enquiry.enquiryNumber} archived.`);
      setIsArchiveOpen(false);
      router.push("/enquiries");
    } catch (err: any) {
      toast.error(err?.message || "Failed to archive enquiry.");
    } finally {
      setArchiving(false);
    }
  };

  const formatDateDisplay = (date: Date | string | null | undefined) => {
    if (!date) return "TBD";
    const d = new Date(date);
    if (isNaN(d.getTime())) return "TBD";
    return d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const formatDateTimeDisplay = (date: Date | string | null | undefined) => {
    if (!date) return "TBD";
    const d = new Date(date);
    if (isNaN(d.getTime())) return "TBD";
    return d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-8 bg-slate-50/50">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600 mb-3" />
        <h3 className="text-xs font-bold text-slate-700">Loading enquiry workspace...</h3>
      </div>
    );
  }

  if (error || !enquiry) {
    const isForbidden = errorStatusCode === 403;
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-8 bg-slate-50/50">
        <AlertTriangle className={`h-12 w-12 mb-3 ${isForbidden ? "text-amber-500" : "text-slate-400"}`} />
        <h3 className="text-lg font-bold text-slate-800">
          {isForbidden ? "Access Restricted" : "Enquiry Record Not Found"}
        </h3>
        <p className="text-xs text-slate-500 max-w-md mt-1">
          {error || "The requested enquiry does not exist or has been archived."}
        </p>
        <Link href="/enquiries" className="mt-4">
          <Button variant="outline" size="sm" className="bg-white border-slate-200 cursor-pointer">
            Back to Enquiries
          </Button>
        </Link>
      </div>
    );
  }

  const totalPax = enquiry.adults + enquiry.children + enquiry.infants;

  const PIPELINE_STAGES: { key: EnquiryStatus; label: string }[] = [
    { key: "NEW", label: "New Lead" },
    { key: "CONTACTED", label: "Contacted" },
    { key: "QUALIFIED", label: "Qualified" },
    { key: "FOLLOW_UP", label: "Follow Up" },
    { key: "QUOTATION_SENT", label: "Quotation Sent" },
    { key: "NEGOTIATION", label: "Negotiation" },
    { key: "CONVERTED", label: "Won / Converted" },
  ];

  const currentStageIndex = PIPELINE_STAGES.findIndex((s) => s.key === enquiry.status);

  return (
    <div className="min-h-screen w-full min-w-0 overflow-x-hidden bg-gradient-to-b from-slate-50 to-slate-100/50 pb-12">
      <div className="max-w-[1550px] w-full min-w-0 mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-4 space-y-3">
        {isReadOnly && <ReadOnlyBanner moduleName="Enquiry Workspace" />}

        {/* Compact Workspace Header */}
        <div className="bg-white border border-slate-200/80 rounded-xl px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-xs space-y-2">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <Link
                href="/enquiries"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors shrink-0 mt-0.5 sm:mt-0"
                title="Back to Enquiries"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </Link>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <h1 className="text-base sm:text-xl font-black tracking-tight text-slate-900 break-words">
                    {enquiry.title || `${enquiry.destination} Trip`}
                  </h1>
                  <span className="text-[11px] font-mono font-semibold text-slate-500">
                    {enquiry.enquiryNumber}
                  </span>
                  <span className="text-slate-300">•</span>
                  <span className="text-xs font-semibold text-slate-600">
                    {enquiry.customer?.id ? (
                      <Link
                        href={`/customers/${enquiry.customer.id}`}
                        className="text-indigo-600 hover:text-indigo-800 hover:underline font-semibold"
                        title="View Customer 360 Workspace"
                      >
                        {enquiry.customer.name}
                      </Link>
                    ) : (
                      enquiry.customer?.name
                    )}
                  </span>
                  <StatusBadge status={enquiry.status} className="shrink-0" />
                  <PriorityBadge priority={enquiry.priority} className="shrink-0" />
                </div>
              </div>
            </div>

            {/* Primary Compact Action Buttons */}
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {enquiry.customer?.phone && (
                <a
                  href={`https://wa.me/${enquiry.customer.phone.replace(/[^0-9]/g, "")}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition-colors shadow-2xs"
                  title="Open WhatsApp Chat"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                  <span>WhatsApp</span>
                </a>
              )}

              {canLogInteraction && (
                <Button
                  size="sm"
                  onClick={() => {
                    setQuickLogFollowUpId(null);
                    setIsQuickLogOpen(true);
                  }}
                  disabled={isReadOnly}
                  className="bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs h-8 px-2.5 rounded-lg shadow-xs gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>Log Interaction</span>
                </Button>
              )}

              {canEditEnquiry && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={openEditModal}
                  disabled={isReadOnly}
                  className="bg-white hover:bg-slate-50 text-slate-700 border-slate-200 h-8 px-2.5 font-semibold text-xs rounded-lg shadow-2xs gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Pencil className="h-3 w-3 text-slate-500" />
                  <span>Edit</span>
                </Button>
              )}

              {enquiry.convertedTripId ? (
                <Button
                  size="sm"
                  onClick={() => router.push(`/trips/${enquiry.convertedTripId}`)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs h-8 px-2.5 rounded-lg shadow-xs gap-1 cursor-pointer"
                >
                  <Compass className="h-3.5 w-3.5" />
                  Open Trip
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => setIsConvertOpen(true)}
                  disabled={isReadOnly || enquiry.status === "LOST" || enquiry.status === "CANCELLED" || enquiry.status === "CONVERTED"}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8 px-2.5 rounded-lg shadow-xs gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Compass className="h-3.5 w-3.5" />
                  Convert to Trip
                </Button>
              )}

              {(canReassignLead || canCreateFollowUp || canEditEnquiry || canDeleteEnquiry) && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="outline"
                        size="sm"
                        className="bg-white hover:bg-slate-50 border-slate-200 h-8 w-8 p-0 rounded-lg shadow-2xs cursor-pointer"
                        title="More actions"
                      >
                        <MoreVertical className="h-3.5 w-3.5 text-slate-500" />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end" className="w-48 bg-white border border-slate-200 rounded-xl p-1 text-xs">
                    <DropdownMenuGroup>
                      {canReassignLead && (
                        <DropdownMenuItem
                          onClick={() => setIsAssignOpen(true)}
                          disabled={isReadOnly}
                          className="text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                        >
                          <UserCheck className="h-3.5 w-3.5 mr-2 text-indigo-600" />
                          {enquiry.assignedTo ? "Reassign Lead" : "Assign Owner"}
                        </DropdownMenuItem>
                      )}
                      {canCreateFollowUp && (
                        <DropdownMenuItem
                          onClick={() => {
                            setFollowUpDate(new Date().toISOString().split("T")[0]);
                            setIsFollowUpOpen(true);
                          }}
                          disabled={isReadOnly}
                          className="text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5 mr-2 text-slate-500" />
                          Schedule Follow-up
                        </DropdownMenuItem>
                      )}
                      {enquiry.status !== "LOST" && enquiry.status !== "CONVERTED" && enquiry.status !== "CANCELLED" && (
                        <DropdownMenuItem
                          onClick={() => setLostModalOpen(true)}
                          disabled={isReadOnly}
                          className="text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5 mr-2 text-rose-500" />
                          Mark as Lost
                        </DropdownMenuItem>
                      )}
                      {canEditEnquiry && enquiry.status !== "CONVERTED" && enquiry.status !== "CANCELLED" && (
                        <DropdownMenuItem
                          onClick={() => setIsCancelConfirmOpen(true)}
                          disabled={isReadOnly || cancellingEnquiry}
                          className="text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <AlertCircle className="h-3.5 w-3.5 mr-2 text-slate-500" />
                          Mark as Cancelled
                        </DropdownMenuItem>
                      )}
                      {canDeleteEnquiry && (
                        <DropdownMenuItem
                          onClick={() => setIsArchiveOpen(true)}
                          disabled={isReadOnly}
                          className="text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5 mr-2 text-rose-500" />
                          Archive Enquiry
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>

          {/* Metadata + Workflow Trail */}
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-1.5 pt-1 border-t border-slate-100 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="flex items-center gap-1 font-medium">
                <Compass className="h-3 w-3 text-indigo-500 shrink-0" />
                <strong>{enquiry.destination}</strong>
              </span>
              <span className="text-slate-300">•</span>
              <span className="flex items-center gap-1">
                <Calendar className="h-3 w-3 text-slate-400 shrink-0" />
                <strong>{formatDateDisplay(enquiry.startDate)} → {formatDateDisplay(enquiry.endDate)}</strong>
              </span>
              <span className="text-slate-300 hidden sm:inline">•</span>
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                Captured {formatDateDisplay(enquiry.createdAt)}
              </span>
              <span className="text-slate-300 hidden sm:inline">•</span>
              <button
                type="button"
                onClick={() => {
                  if (canReassignLead) setIsAssignOpen(true);
                }}
                disabled={isReadOnly || !canReassignLead}
                className="inline-flex items-center gap-1 transition-all cursor-pointer font-medium disabled:cursor-default"
                title={canReassignLead ? "Click to assign or reassign lead" : "Lead reassignment requires permission"}
              >
                {enquiry.assignedTo ? (
                  <span className={`inline-flex items-center gap-1 text-indigo-800 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded-md text-[11px] font-semibold ${canReassignLead && !isReadOnly ? "hover:bg-indigo-100" : ""}`}>
                    <UserCheck className="h-3 w-3 text-indigo-600" />
                    {enquiry.assignedTo}
                  </span>
                ) : (
                  <span className={`inline-flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md text-[11px] font-bold ${canReassignLead && !isReadOnly ? "hover:bg-amber-100" : ""}`}>
                    <UserX className="h-3 w-3 text-amber-600" />
                    {canReassignLead ? "Unassigned" : "Unassigned"}
                  </span>
                )}
              </button>
            </div>

            {/* Compact Sales Progression Trail */}
            <div className="flex items-center gap-1 flex-wrap text-[11px]">
              <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold border border-slate-200/80">
                <CheckCircle2 className="h-2.5 w-2.5 text-slate-500" />
                <span>Lead</span>
              </div>
              <span className="text-slate-300">→</span>
              {enquiry.convertedTrip ? (
                <Link
                  href={`/trips/${enquiry.convertedTrip.id}`}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold border border-indigo-200 transition-colors"
                  title="Open Trip Itinerary Workspace"
                >
                  <Compass className="h-2.5 w-2.5 text-indigo-600" />
                  <span>{enquiry.convertedTrip.tripNumber || "Trip"}</span>
                  <span className="text-[9px] uppercase px-1 rounded bg-indigo-100 text-indigo-800">
                    {enquiry.convertedTrip.status}
                  </span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsConvertOpen(true)}
                  disabled={isReadOnly || ["LOST", "CANCELLED", "CONVERTED"].includes(enquiry.status)}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 font-semibold border border-amber-200/80 transition-colors cursor-pointer disabled:cursor-default disabled:opacity-60"
                  title="Convert lead to trip workspace"
                >
                  <Plus className="h-2.5 w-2.5 text-amber-600" />
                  <span>Trip: None</span>
                </button>
              )}
              <span className="text-slate-300">→</span>
              {enquiry.convertedQuotation ? (
                <Link
                  href={`/quotations/${enquiry.convertedQuotation.id}`}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold border border-emerald-200 transition-colors"
                  title="Open Quotation Proposal"
                >
                  <FileText className="h-2.5 w-2.5 text-emerald-600" />
                  <span>{enquiry.convertedQuotation.quotationNumber}</span>
                  <span className="text-[9px] uppercase px-1 rounded bg-emerald-100 text-emerald-800">
                    {enquiry.convertedQuotation.status}
                  </span>
                </Link>
              ) : enquiry.convertedTripId ? (
                <Link
                  href={`/trips/${enquiry.convertedTripId}/quotation`}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 font-medium border border-slate-200 transition-colors"
                  title="Build quotation proposal in trip workspace"
                >
                  <Plus className="h-2.5 w-2.5 text-slate-400" />
                  <span>Quote: Pending</span>
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-50 text-slate-400 font-medium border border-slate-200">
                  <span>Quote: Pending</span>
                </span>
              )}
              <span className="text-slate-300">→</span>
              {(() => {
                const confirmedBooking = enquiry.convertedTrip?.bookings?.[0];
                if (confirmedBooking) {
                  return (
                    <Link
                      href={`/bookings/${confirmedBooking.id}`}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-bold border border-emerald-300 hover:bg-emerald-200 transition-colors"
                      title="Open Confirmed Booking Workspace"
                    >
                      <CheckCircle2 className="h-2.5 w-2.5 text-emerald-700" />
                      <span>#{confirmedBooking.bookingNumber}</span>
                      <span className="text-[9px] uppercase px-1 rounded bg-emerald-200 text-emerald-900">
                        {confirmedBooking.status}
                      </span>
                    </Link>
                  );
                }
                if (enquiry.status === "CONVERTED") {
                  return (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 font-bold border border-emerald-200">
                      <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600" />
                      <span>Converted</span>
                    </span>
                  );
                }
                return (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-50 text-slate-400 font-medium border border-slate-200">
                    <span>Booking: Awaiting</span>
                  </span>
                );
              })()}
            </div>
          </div>

          {/* Next Action / Follow-up Urgency Strip */}
          {(() => {
            const urgencyResult = classifyEnquiryUrgency(enquiry);
            const primaryAction = urgencyResult.primaryNextAction;
            const isTerminal = ["CONVERTED", "LOST", "CANCELLED"].includes(enquiry.status);

            if (primaryAction) {
              const isOverdue = urgencyResult.urgency === "OVERDUE";
              const isToday = urgencyResult.urgency === "DUE_TODAY";
              return (
                <div className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] ${
                  isOverdue
                    ? "bg-rose-50/70 border-rose-200/80 text-rose-900"
                    : isToday
                    ? "bg-amber-50/70 border-amber-200/80 text-amber-900"
                    : "bg-indigo-50/60 border-indigo-100 text-indigo-900"
                }`}>
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {primaryAction.type === "CALL" ? (
                      <Phone className={`h-3.5 w-3.5 shrink-0 ${isOverdue ? "text-rose-600" : isToday ? "text-amber-600" : "text-indigo-600"}`} />
                    ) : primaryAction.type === "WHATSAPP" ? (
                      <MessageSquare className={`h-3.5 w-3.5 shrink-0 ${isOverdue ? "text-rose-600" : isToday ? "text-amber-600" : "text-indigo-600"}`} />
                    ) : primaryAction.type === "EMAIL" ? (
                      <Mail className={`h-3.5 w-3.5 shrink-0 ${isOverdue ? "text-rose-600" : isToday ? "text-amber-600" : "text-indigo-600"}`} />
                    ) : (
                      <Clock className={`h-3.5 w-3.5 shrink-0 ${isOverdue ? "text-rose-600" : isToday ? "text-amber-600" : "text-indigo-600"}`} />
                    )}
                    <div className="truncate">
                      <span className="font-bold">Next: </span>
                      <span className="font-semibold">
                        {primaryAction.type} •{" "}
                        {new Date(primaryAction.scheduledAt).toLocaleDateString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          month: "short",
                          day: "numeric",
                        })}{" "}
                        at{" "}
                        {new Date(primaryAction.scheduledAt).toLocaleTimeString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      {isOverdue && (
                        <span className="ml-1.5 inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-200/70 text-rose-800">
                          Overdue {urgencyResult.daysDiff}d
                        </span>
                      )}
                      {isToday && (
                        <span className="ml-1.5 inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-200/70 text-amber-800">
                          Due Today
                        </span>
                      )}
                      {primaryAction.notes && (
                        <span className="ml-1.5 text-[11px] text-slate-500 italic hidden md:inline">
                          ({stripIdempotencyMarker(primaryAction.notes)})
                        </span>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isReadOnly}
                    onClick={() => {
                      setQuickLogFollowUpId(primaryAction.id);
                      setIsQuickLogOpen(true);
                    }}
                    className={`h-6.5 px-2 text-[11px] font-semibold rounded-md cursor-pointer transition-colors shadow-2xs ${
                      isOverdue
                        ? "bg-rose-100 hover:bg-rose-200 text-rose-800 border-rose-300"
                        : isToday
                        ? "bg-amber-100 hover:bg-amber-200 text-amber-800 border-amber-300"
                        : "bg-white hover:bg-indigo-100 text-indigo-800 border-indigo-200"
                    }`}
                  >
                    <CheckCircle2 className="h-3 w-3 mr-1" />
                    Log & Complete
                  </Button>
                </div>
              );
            }

            if (!isTerminal) {
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50/60 text-amber-900 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <span>
                      <strong className="font-bold">No Follow-up Scheduled:</strong> Schedule an interaction to keep this lead active.
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isReadOnly}
                      onClick={() => {
                        setQuickLogFollowUpId(null);
                        setIsQuickLogOpen(true);
                      }}
                      className="h-6.5 px-2 text-[11px] font-semibold bg-white text-teal-800 border-teal-300 hover:bg-teal-50 rounded-md cursor-pointer transition-colors shadow-2xs"
                    >
                      <Phone className="h-3 w-3 mr-1 text-teal-600" />
                      Quick Log
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isReadOnly}
                      onClick={() => {
                        setFollowUpDate(new Date().toISOString().split("T")[0]);
                        setIsFollowUpOpen(true);
                      }}
                      className="h-6.5 px-2 text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-md cursor-pointer transition-colors shadow-2xs"
                    >
                      <Plus className="h-3 w-3 mr-1" />
                      Schedule
                    </Button>
                  </div>
                </div>
              );
            }

            return null;
          })()}
        </div>

        {/* PIPELINE STAGE PROGRESSION BAR */}
        <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2.5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-indigo-600" />
              Lead Pipeline Stage Progression
            </span>
            {enquiry.status === "LOST" && (
              <Badge className="bg-rose-100 text-rose-800 border-rose-200">
                Closed as Lost ({enquiry.lostReason || "No reason"})
              </Badge>
            )}
            {enquiry.status === "CANCELLED" && (
              <Badge className="bg-slate-200 text-slate-800 border-slate-300">
                Cancelled
              </Badge>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {PIPELINE_STAGES.map((st, idx) => {
              const isCurrent = enquiry.status === st.key;
              const isPastStage =
                currentStageIndex > idx &&
                enquiry.status !== "LOST" &&
                enquiry.status !== "CANCELLED";

              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => handleStageChange(st.key)}
                  disabled={!canEditEnquiry || isReadOnly || enquiry.status === "CONVERTED"}
                  className={`p-2 rounded-xl text-xs font-semibold text-center border transition-all flex flex-col items-center justify-center gap-1 ${
                    isCurrent
                      ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                      : isPastStage
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <div className="flex items-center gap-1">
                    {isPastStage && <Check className="h-3 w-3 text-emerald-600" />}
                    <span>{st.label}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* TAB CONTROLS */}
        <div className="flex items-center gap-1.5 sm:gap-2 border-b border-slate-200 pb-2 overflow-x-auto no-scrollbar scrollbar-none flex-nowrap -mx-3 px-3 sm:mx-0 sm:px-0">
          <Button
            variant={activeTab === "overview" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("overview")}
            className={`text-xs font-semibold shrink-0 cursor-pointer ${
              activeTab === "overview" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span className="hidden sm:inline">Lead Specification & Requirements</span>
            <span className="sm:hidden">Requirements</span>
          </Button>

          <Button
            variant={activeTab === "timeline" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("timeline")}
            className={`text-xs font-semibold gap-1.5 shrink-0 cursor-pointer ${
              activeTab === "timeline" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">CRM Activity Timeline ({timeline.length})</span>
            <span className="sm:hidden">Timeline ({timeline.length})</span>
          </Button>

          <Button
            variant={activeTab === "followups" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("followups")}
            className={`text-xs font-semibold gap-1.5 shrink-0 cursor-pointer ${
              activeTab === "followups" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Follow-up Tasks ({enquiry.followUps?.length || 0})</span>
            <span className="sm:hidden">Follow-ups ({enquiry.followUps?.length || 0})</span>
          </Button>
        </div>

        {/* Main Content Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 Cols */}
          <div className="lg:col-span-2 space-y-6">
            {activeTab === "overview" && (
              <>
                {/* Connected Sales Workspaces & Lead Progression Card */}
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                      <Compass className="h-4 w-4 text-indigo-600 shrink-0" />
                      <span>Connected Workspaces & Sales Progression</span>
                    </h3>
                    <span className="text-[11px] text-slate-500 font-medium">
                      Enquiry → Trip → Quotation → Won Booking
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Linked Trip Workspace */}
                    <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/60 space-y-3 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400">
                            Trip Itinerary Workspace
                          </span>
                          {enquiry.convertedTrip ? (
                            <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200 text-[10px] font-bold">
                              {enquiry.convertedTrip.status}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] text-slate-500">
                              Not Started
                            </Badge>
                          )}
                        </div>

                        {enquiry.convertedTrip ? (
                          <div className="space-y-1">
                            <h4 className="text-xs font-bold text-slate-900 line-clamp-1">
                              {enquiry.convertedTrip.title}
                            </h4>
                            <p className="text-[11px] text-slate-500 font-mono">
                              Trip #{enquiry.convertedTrip.tripNumber}
                            </p>
                            <p className="text-[11px] text-slate-600 flex items-center gap-1">
                              <Calendar className="h-3 w-3 text-slate-400" />
                              <span>
                                {formatDateDisplay(enquiry.convertedTrip.startDate)} → {formatDateDisplay(enquiry.convertedTrip.endDate)}
                              </span>
                            </p>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 leading-relaxed">
                            Convert this qualified lead to initialize an itinerary builder, assign hotels & vehicles, and generate pricing proposals.
                          </p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 flex items-center gap-2">
                        {enquiry.convertedTripId ? (
                          <>
                            <Button
                              size="sm"
                              onClick={() => router.push(`/trips/${enquiry.convertedTripId}`)}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8 px-3 rounded-lg cursor-pointer flex-1 gap-1"
                            >
                              <Compass className="h-3.5 w-3.5" />
                              <span>Open Trip Workspace</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => router.push(`/trips/${enquiry.convertedTripId}/quotation`)}
                              className="border-slate-200 text-slate-700 hover:bg-slate-100 text-xs h-8 px-2.5 rounded-lg cursor-pointer"
                              title="View Trip Quotations"
                            >
                              <FileText className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            onClick={() => setIsConvertOpen(true)}
                            disabled={isReadOnly || enquiry.status === "LOST" || enquiry.status === "CANCELLED" || enquiry.status === "CONVERTED"}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8 px-3 rounded-lg cursor-pointer flex-1 gap-1 disabled:opacity-50"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Create Trip Workspace</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Linked Quotation Proposal */}
                    <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/60 space-y-3 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400">
                            Client Quotation Proposal
                          </span>
                          {enquiry.convertedQuotation ? (
                            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] font-bold">
                              {enquiry.convertedQuotation.status}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] text-slate-500">
                              {enquiry.convertedTripId ? "Awaiting Proposal" : "Pending Trip Creation"}
                            </Badge>
                          )}
                        </div>

                        {enquiry.convertedQuotation ? (
                          <div className="space-y-1">
                            <h4 className="text-xs font-bold text-slate-900">
                              Quotation #{enquiry.convertedQuotation.quotationNumber} (v{enquiry.convertedQuotation.version})
                            </h4>
                            <p className="text-sm font-black text-emerald-700 font-mono">
                              {formatCurrency(Number(enquiry.convertedQuotation.finalAmount))}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Official client proposal ready for sharing or revisions.
                            </p>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 leading-relaxed">
                            {enquiry.convertedTripId
                              ? "Trip created! Generate costing and customized tiered quotations for this client inside the trip workspace."
                              : "Once an itinerary is created, you can generate multi-tier quotations (Deluxe, Premium, Ultra Deluxe) with payment milestones."}
                          </p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 flex items-center gap-2">
                        {enquiry.convertedQuotationId ? (
                          <Button
                            size="sm"
                            onClick={() => router.push(`/quotations/${enquiry.convertedQuotationId}`)}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs h-8 px-3 rounded-lg cursor-pointer flex-1 gap-1"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>Open Quotation Proposal</span>
                          </Button>
                        ) : enquiry.convertedTripId ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => router.push(`/trips/${enquiry.convertedTripId}/quotation`)}
                            className="border-slate-200 text-slate-700 hover:bg-slate-100 text-xs h-8 px-3 rounded-lg cursor-pointer flex-1 gap-1"
                          >
                            <Plus className="h-3.5 w-3.5 text-indigo-600" />
                            <span>Generate Proposal in Trip</span>
                          </Button>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">
                            Requires Trip Workspace
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Travel Specification Card */}
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs space-y-4">
                  <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-3 flex items-center gap-2">
                    <Compass className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span>Travel Specification & Passenger Matrix</span>
                  </h3>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4 text-xs">
                    <div className="p-2.5 sm:p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Total Passengers</span>
                      <strong className="text-xs sm:text-sm text-slate-900 block font-black">
                        {totalPax} ({enquiry.adults}A, {enquiry.children}C, {enquiry.infants}I)
                      </strong>
                    </div>

                    <div className="p-2.5 sm:p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Target Budget</span>
                      <strong className="text-xs sm:text-sm text-emerald-700 block font-black truncate" title={enquiry.budget ? `${formatCurrency(Number(enquiry.budget))}${enquiry.budgetType ? ` (${formatEnumLabel(enquiry.budgetType)})` : ""}` : "Flexible"}>
                        {enquiry.budget
                          ? `${formatCurrency(Number(enquiry.budget))}${enquiry.budgetType ? ` (${formatEnumLabel(enquiry.budgetType)})` : ""}`
                          : "Flexible"}
                      </strong>
                    </div>

                    <div className="p-2.5 sm:p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Hotel Category</span>
                      <strong className="text-xs text-slate-800 block font-bold truncate">
                        {enquiry.hotelCategory || "Not decided"}
                      </strong>
                    </div>

                    <div className="p-2.5 sm:p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Meal Plan</span>
                      <strong className="text-xs text-slate-800 block font-bold truncate">
                        {enquiry.mealPlan || "Not decided"}
                      </strong>
                    </div>
                  </div>

                  {/* Vehicle & Requirements */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-1">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700">Vehicle / Transport Preference</label>
                      <p className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-slate-700">
                        {enquiry.vehiclePreference || "Standard transport"}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-slate-700">Lead Ingestion Source</label>
                      <p className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-slate-700 font-semibold">
                        {formatEnumLabel(enquiry.source)}
                      </p>
                    </div>
                  </div>

                  {enquiry.notes && (
                    <div className="space-y-1 text-xs pt-1">
                      <label className="font-bold text-slate-700">Customer Brief / Enquiry Notes</label>
                      <p className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {enquiry.notes}
                      </p>
                    </div>
                  )}

                  {enquiry.specialRequirements && (
                    <div className="space-y-1 text-xs pt-1">
                      <label className="font-bold text-slate-700">Special Inclusions / Custom Requests</label>
                      <p className="p-3 bg-amber-50/60 rounded-xl border border-amber-200/80 text-amber-900 leading-relaxed whitespace-pre-wrap">
                        {enquiry.specialRequirements}
                      </p>
                    </div>
                  )}
                </div>

                {/* Internal Agency Notes */}
                <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <h3 className="font-bold text-slate-900 text-sm">Internal Staff Notes</h3>
                    {canEditEnquiry && (
                      <Button
                        size="sm"
                        onClick={handleSaveInternalNotes}
                        disabled={savingNotes || isReadOnly}
                        className="h-7 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg cursor-pointer"
                      >
                        {savingNotes ? "Saving..." : "Save Notes"}
                      </Button>
                    )}
                  </div>

                  <Textarea
                    value={internalNotes}
                    onChange={(e) => setInternalNotes(e.target.value)}
                    placeholder="Private remarks, negotiations, supplier quotes, or operational reminders..."
                    rows={3}
                    className="bg-slate-50/50 border-slate-200 text-xs"
                  />
                </div>
              </>
            )}

            {activeTab === "timeline" && (
              /* CRM Activity Timeline */
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs space-y-4">
                <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
                  <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                    <Clock className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span>Chronological CRM Activity History</span>
                  </h3>
                  <span className="text-xs text-slate-500">{timeline.length} recorded events</span>
                </div>

                {timeline.length === 0 ? (
                  <div className="py-12 text-center text-slate-500 text-xs">
                    No CRM activity records logged yet.
                  </div>
                ) : (
                  <div className="relative pl-5 sm:pl-6 space-y-5 sm:space-y-6 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                    {timeline.map((ev) => (
                      <div key={ev.id} className="relative group">
                        <div className="absolute -left-[23px] sm:-left-[27px] top-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-indigo-600 shadow-sm" />
                        <div className="bg-slate-50/70 p-3 sm:p-3.5 rounded-xl border border-slate-200/80 text-xs space-y-1">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-900">{ev.title}</span>
                              {ev.actorName && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">
                                  <Users className="h-2.5 w-2.5 text-indigo-500" />
                                  <span>by {ev.actorName} {ev.actorRole ? `(${ev.actorRole === "AGENCY_OWNER" ? "Owner" : "Staff"})` : ""}</span>
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-slate-500">
                              {new Date(ev.timestamp).toLocaleDateString("en-IN", {
                                day: "numeric",
                                month: "short",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                          <p className="text-slate-600 leading-relaxed">{ev.description}</p>
                          {ev.changes && ev.changes.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-slate-200/60 space-y-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Modifications:</span>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px]">
                                {ev.changes.map((c, idx) => (
                                  <div key={idx} className="bg-white/80 p-1.5 rounded-lg border border-slate-200/70">
                                    <span className="font-semibold text-slate-700">{c.label || c.field}: </span>
                                    <span className="line-through text-slate-400 mr-1">{String(c.oldValue ?? "empty")}</span>
                                    <span className="text-slate-400">→</span>
                                    <span className="text-teal-700 font-semibold ml-1">{String(c.newValue ?? "empty")}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {ev.referenceUrl && (
                            <Link
                              href={ev.referenceUrl}
                              className="text-[11px] text-indigo-600 hover:text-indigo-800 font-semibold inline-flex items-center gap-1 mt-1"
                            >
                              <span>View Linked Record</span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === "followups" && (
              /* Follow-up Tasks List */
              <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
                <div className="p-3.5 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                      <Clock className="h-4 w-4 text-amber-500 shrink-0" />
                      <span>CRM Follow-Up Tasks ({enquiry.followUps?.length || 0})</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Scheduled calls, WhatsApp follow-ups, and client checkpoints.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
                    <Button
                      size="sm"
                      onClick={() => {
                        setQuickLogFollowUpId(null);
                        setIsQuickLogOpen(true);
                      }}
                      disabled={isReadOnly}
                      className="bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold h-8 px-3 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <Phone className="h-3.5 w-3.5 mr-1" /> Log Interaction
                    </Button>

                    <Button
                      size="sm"
                      onClick={() => {
                        setFollowUpDate(new Date().toISOString().split("T")[0]);
                        setIsFollowUpOpen(true);
                      }}
                      disabled={isReadOnly}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold h-8 px-3 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" /> Add Task
                    </Button>
                  </div>
                </div>

                {enquiry.followUps?.length === 0 ? (
                  <div className="p-8 sm:p-10 text-center space-y-2">
                    <Clock className="h-8 w-8 text-slate-300 mx-auto" />
                    <p className="text-xs text-slate-500 font-medium">No follow-up activities logged yet.</p>
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <Button
                        size="sm"
                        onClick={() => {
                          setQuickLogFollowUpId(null);
                          setIsQuickLogOpen(true);
                        }}
                        className="bg-teal-600 hover:bg-teal-700 text-white text-xs h-8 cursor-pointer"
                      >
                        <Phone className="h-3.5 w-3.5 mr-1" /> Log First Call
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setFollowUpDate(new Date().toISOString().split("T")[0]);
                          setIsFollowUpOpen(true);
                        }}
                        className="text-xs h-8 cursor-pointer"
                      >
                        Schedule Task
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 sm:p-5 space-y-3 sm:space-y-4">
                    {enquiry.followUps.map((f) => {
                      const isCompleted = f.status === FollowUpStatus.COMPLETED;
                      const isPast = new Date(f.scheduledAt) < new Date() && !isCompleted;

                      return (
                        <div
                          key={f.id}
                          className={`p-3 sm:p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 text-xs ${
                            isCompleted
                              ? "bg-slate-50/60 border-slate-200 text-slate-600"
                              : isPast
                              ? "bg-rose-50/50 border-rose-200/80 text-rose-900"
                              : "bg-white border-slate-200 text-slate-800 shadow-2xs"
                          }`}
                        >
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                              <Badge
                                variant="outline"
                                className={`text-[10px] font-bold uppercase shrink-0 ${
                                  isCompleted
                                    ? "bg-slate-100 text-slate-600"
                                    : isPast
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-indigo-50 text-indigo-700"
                                }`}
                              >
                                {f.type}
                              </Badge>
                              <span className="font-semibold text-slate-700 text-xs shrink-0">
                                {formatDateTimeDisplay(f.scheduledAt)}
                              </span>
                              {isCompleted && (
                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100 shrink-0">
                                  Completed
                                </span>
                              )}
                              {isPast && (
                                <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-100 animate-pulse shrink-0">
                                  Overdue
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap pt-0.5">
                              {stripIdempotencyMarker(f.notes) || "No notes logged for this interaction."}
                            </p>
                            {f.outcome && (
                              <div className="mt-1 text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100 w-fit">
                                <strong>Outcome:</strong> {f.outcome}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/60 w-full sm:w-auto justify-end">
                            {!isCompleted && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setQuickLogFollowUpId(f.id);
                                  setIsQuickLogOpen(true);
                                }}
                                disabled={isReadOnly}
                                className="h-7 px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 border-emerald-200 rounded-lg cursor-pointer"
                              >
                                <CheckCircle2 className="h-3 w-3 mr-1" /> Mark Done
                              </Button>
                            )}
                            <button
                              onClick={() => handleDeleteFollowUp(f.id)}
                              disabled={isReadOnly}
                              title="Remove"
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Col: Operations Status & Customer Contact Card */}
          <div className="lg:col-span-1 space-y-6">
            {/* Status & Priority Control Card */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs space-y-4">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
                Lead Pipeline Control
              </h3>

              <div className="space-y-1.5 text-xs">
                <label className="font-bold text-slate-700">Enquiry Status</label>
                <Select
                  value={enquiry.status}
                  disabled={!canEditEnquiry || isReadOnly || enquiry.status === "CONVERTED"}
                  onValueChange={(val) => val && handleStageChange(val as EnquiryStatus)}
                >
                  <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-white border-slate-200">
                    <SelectItem value={EnquiryStatus.NEW}>New Lead</SelectItem>
                    <SelectItem value={EnquiryStatus.CONTACTED}>Contacted</SelectItem>
                    <SelectItem value={EnquiryStatus.QUALIFIED}>Qualified</SelectItem>
                    <SelectItem value={EnquiryStatus.QUOTATION_SENT}>Quotation Sent</SelectItem>
                    <SelectItem value={EnquiryStatus.FOLLOW_UP}>Follow-up</SelectItem>
                    <SelectItem value={EnquiryStatus.NEGOTIATION}>Negotiation</SelectItem>
                    {enquiry.status === EnquiryStatus.CONVERTED && (
                      <SelectItem value={EnquiryStatus.CONVERTED} disabled>Converted (Confirmed Booking)</SelectItem>
                    )}
                    <SelectItem value={EnquiryStatus.LOST}>Lost</SelectItem>
                    <SelectItem value={EnquiryStatus.CANCELLED}>Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 text-xs">
                <label className="font-bold text-slate-700">Priority Level</label>
                <Select
                  value={enquiry.priority}
                  disabled={!canEditEnquiry || isReadOnly}
                  onValueChange={(val) => val && handlePriorityChange(val as EnquiryPriority)}
                >
                  <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-white border-slate-200">
                    <SelectItem value={EnquiryPriority.LOW}>Low</SelectItem>
                    <SelectItem value={EnquiryPriority.MEDIUM}>Medium</SelectItem>
                    <SelectItem value={EnquiryPriority.HIGH}>High</SelectItem>
                    <SelectItem value={EnquiryPriority.URGENT}>Urgent</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Lead Owner & Assignment Card */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Lead Ownership</span>
                </h3>
                {canReassignLead && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isReadOnly}
                    onClick={() => setIsAssignOpen(true)}
                    className="h-6 px-2 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded-md cursor-pointer disabled:opacity-50"
                  >
                    {enquiry.assignedTo ? "Reassign" : "Assign"}
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <div className={`h-8 w-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                  enquiry.assignedTo ? "bg-indigo-600 text-white shadow-2xs" : "bg-amber-100 text-amber-700"
                }`}>
                  {enquiry.assignedTo ? (
                    enquiry.assignedTo.slice(0, 2).toUpperCase()
                  ) : (
                    <UserX className="h-3.5 w-3.5 text-amber-600" />
                  )}
                </div>
                <div className="flex flex-col min-w-0 flex-1 text-xs">
                  <span className="font-bold text-slate-900 truncate">
                    {enquiry.assignedTo || "Unassigned"}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {enquiry.assignedTo ? "Assigned Sales Consultant" : "In unassigned agency pool"}
                  </span>
                </div>
              </div>
            </div>

            {/* Customer Contact Card */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs space-y-3.5">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2 flex items-center gap-2">
                <User className="h-4 w-4 text-indigo-600" />
                <span>Customer Profile</span>
              </h3>

              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400">Customer Name</span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <strong className="text-slate-900 block font-bold text-sm">{enquiry.customer?.name}</strong>
                    {isRepeatCustomer ? (
                      <Badge className="bg-purple-100 text-purple-800 border-purple-200 text-[10px] font-bold uppercase">
                        Repeat Customer
                      </Badge>
                    ) : (
                      <Badge className="bg-slate-100 text-slate-700 border-slate-200 text-[10px] font-bold uppercase">
                        New Customer
                      </Badge>
                    )}
                  </div>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400">Phone Contact</span>
                  <div className="flex items-center justify-between gap-1 mt-0.5">
                    <p className="text-slate-700 flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-slate-400" />
                      <a href={`tel:${enquiry.customer?.phone}`} className="hover:underline text-indigo-600 font-semibold">
                        {enquiry.customer?.phone}
                      </a>
                    </p>
                    {enquiry.customer?.phone && (
                      <a
                        href={`https://wa.me/${enquiry.customer.phone.replace(/[^0-9]/g, "")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition-colors"
                        title="Chat on WhatsApp"
                      >
                        <MessageSquare className="h-3 w-3 text-emerald-600" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                  </div>
                </div>

                {enquiry.customer?.email && (
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">Email Address</span>
                    <p className="text-slate-700 flex items-center gap-1.5 mt-0.5">
                      <Mail className="h-3.5 w-3.5 text-slate-400" />
                      <a href={`mailto:${enquiry.customer?.email}`} className="hover:underline text-indigo-600">
                        {enquiry.customer?.email}
                      </a>
                    </p>
                  </div>
                )}

                {enquiry.customer?.address && (
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">Address / City</span>
                    <p className="text-slate-600 mt-0.5">{enquiry.customer?.address}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ─── SCHEDULE FOLLOW-UP MODAL ─── */}
        <Dialog open={isFollowUpOpen} onOpenChange={setIsFollowUpOpen}>
          <DialogContent className="bg-white border border-slate-200 rounded-2xl max-w-md p-6 shadow-xl">
            <form onSubmit={handleScheduleFollowUp}>
              <DialogHeader>
                <DialogTitle className="text-slate-900 font-bold text-base flex items-center gap-2">
                  <Clock className="h-4 w-4 text-amber-600" />
                  <span>Schedule Follow-Up Task</span>
                </DialogTitle>
                <DialogDescription className="text-slate-500 text-xs mt-1">
                  Plan a call, email, or WhatsApp touchpoint for {enquiry.customer?.name}.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3.5 mt-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Interaction Type</label>
                    <Select value={followUpType} onValueChange={(val: any) => setFollowUpType(val)}>
                      <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-white border-slate-200">
                        <SelectItem value="CALL">Phone Call</SelectItem>
                        <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                        <SelectItem value="EMAIL">Email</SelectItem>
                        <SelectItem value="MEETING">Meeting</SelectItem>
                        <SelectItem value="OTHER">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Priority</label>
                    <Select value={followUpPriority} onValueChange={(val: any) => setFollowUpPriority(val)}>
                      <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-white border-slate-200">
                        <SelectItem value="URGENT">Urgent</SelectItem>
                        <SelectItem value="HIGH">High</SelectItem>
                        <SelectItem value="MEDIUM">Medium</SelectItem>
                        <SelectItem value="LOW">Low</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Target Date *</label>
                    <Input
                      type="date"
                      value={followUpDate}
                      onChange={(e) => setFollowUpDate(e.target.value)}
                      className="h-9 text-xs bg-slate-50 border-slate-200"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Target Time</label>
                    <Input
                      type="time"
                      value={followUpTime}
                      onChange={(e) => setFollowUpTime(e.target.value)}
                      className="h-9 text-xs bg-slate-50 border-slate-200"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Agenda / Discussion Points</label>
                  <Textarea
                    value={followUpNotes}
                    onChange={(e) => setFollowUpNotes(e.target.value)}
                    placeholder="Key questions, quotes to present, or callback discussion items..."
                    rows={3}
                    className="bg-slate-50 border-slate-200 text-xs"
                  />
                </div>
              </div>

              <DialogFooter className="mt-6 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsFollowUpOpen(false)}
                  className="bg-white border-slate-200 text-xs h-8 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingFollowUp}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8 cursor-pointer"
                >
                  {savingFollowUp ? "Saving..." : "Schedule Task"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* ─── EDIT ENQUIRY MODAL ─── */}
        <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
          <DialogContent className="bg-white border border-slate-200 rounded-2xl max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 shadow-xl">
            <DialogHeader>
              <DialogTitle className="text-slate-900 font-bold text-base flex items-center gap-2">
                <Pencil className="h-4 w-4 text-indigo-600" />
                <span>Edit Enquiry Details</span>
              </DialogTitle>
              <DialogDescription className="text-slate-500 text-xs mt-1">
                Update travel specifications, dates, passengers, budget, and preferences for {enquiry.enquiryNumber}.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleEditSubmit} className="space-y-4 mt-2 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1 sm:col-span-2">
                  <label className="font-bold text-slate-700">Trip Name</label>
                  <Input
                    value={editForm.title}
                    onChange={(e) => setEditForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="e.g. Kerala Honeymoon Package"
                    className="h-9 text-xs bg-slate-50 border-slate-200"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Destination *</label>
                  <DestinationMultiSelect
                    value={editDestinationIds}
                    onChange={(ids) => {
                      setEditDestinationIds(ids);
                      const summary = formatDestinationSummaryFromIds(ids, destinations);
                      setEditForm((p) => ({
                        ...p,
                        destination: summary || (ids.length === 0 ? "" : p.destination),
                      }));
                    }}
                    destinations={destinations}
                    placeholder="Select destinations..."
                  />
                  {editDestinationIds.length === 0 && editForm.destination && (
                    <p className="text-[11px] text-amber-600 font-medium">
                      Existing text destination: {editForm.destination}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Origin City</label>
                  <Input
                    value={editForm.origin}
                    onChange={(e) => setEditForm((p) => ({ ...p, origin: e.target.value }))}
                    placeholder="e.g. Mumbai"
                    className="h-9 text-xs bg-slate-50 border-slate-200"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Start Date</label>
                  <Input
                    type="date"
                    value={editForm.startDate}
                    onChange={(e) => setEditForm((p) => ({ ...p, startDate: e.target.value }))}
                    className="h-9 text-xs bg-slate-50 border-slate-200"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">End Date</label>
                  <Input
                    type="date"
                    value={editForm.endDate}
                    onChange={(e) => setEditForm((p) => ({ ...p, endDate: e.target.value }))}
                    className="h-9 text-xs bg-slate-50 border-slate-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Adults *</label>
                  <Input
                    type="number"
                    min={1}
                    value={editForm.adults}
                    onChange={(e) => setEditForm((p) => ({ ...p, adults: parseInt(e.target.value) || 1 }))}
                    className="h-9 text-xs bg-slate-50 border-slate-200"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Children</label>
                  <Input
                    type="number"
                    min={0}
                    value={editForm.children}
                    onChange={(e) => setEditForm((p) => ({ ...p, children: parseInt(e.target.value) || 0 }))}
                    className="h-9 text-xs bg-slate-50 border-slate-200"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Infants</label>
                  <Input
                    type="number"
                    min={0}
                    value={editForm.infants}
                    onChange={(e) => setEditForm((p) => ({ ...p, infants: parseInt(e.target.value) || 0 }))}
                    className="h-9 text-xs bg-slate-50 border-slate-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Budget (₹)</label>
                  <Input
                    type="number"
                    min={0}
                    value={editForm.budget}
                    onChange={(e) => setEditForm((p) => ({ ...p, budget: e.target.value }))}
                    placeholder="Optional"
                    className="h-9 text-xs bg-slate-50 border-slate-200"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Budget Type</label>
                  <Select
                    value={editForm.budgetType}
                    onValueChange={(val) =>
                      val && setEditForm((p) => ({ ...p, budgetType: val as "total" | "per_person" }))
                    }
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white border-slate-200">
                      <SelectItem value="total">Total Package Budget</SelectItem>
                      <SelectItem value="per_person">Per Person Budget</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Hotel Category</label>
                  <Select
                    value={editForm.hotelCategory}
                    onValueChange={(val) => val && setEditForm((p) => ({ ...p, hotelCategory: val }))}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white border-slate-200">
                      <SelectItem value="Budget / 2 Star">Budget / 2 Star</SelectItem>
                      <SelectItem value="3 Star">3 Star</SelectItem>
                      <SelectItem value="4 Star">4 Star</SelectItem>
                      <SelectItem value="5 Star">5 Star</SelectItem>
                      <SelectItem value="Luxury Resort">Luxury Resort</SelectItem>
                      <SelectItem value="Not decided">Not decided</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Meal Plan</label>
                  <Select
                    value={editForm.mealPlan}
                    onValueChange={(val) => val && setEditForm((p) => ({ ...p, mealPlan: val }))}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white border-slate-200">
                      <SelectItem value="EP (Room Only)">EP (Room Only)</SelectItem>
                      <SelectItem value="CP (Breakfast Only)">CP (Breakfast Only)</SelectItem>
                      <SelectItem value="MAP (Breakfast + Dinner)">MAP (Breakfast + Dinner)</SelectItem>
                      <SelectItem value="AP (All Meals)">AP (All Meals)</SelectItem>
                      <SelectItem value="Not decided">Not decided</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Vehicle / Transport</label>
                  <Select
                    value={editForm.vehiclePreference}
                    onValueChange={(val) => val && setEditForm((p) => ({ ...p, vehiclePreference: val }))}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white border-slate-200">
                      <SelectItem value="Sedan (Dzire/Etios)">Sedan (Dzire/Etios)</SelectItem>
                      <SelectItem value="SUV (Innova/Crysta)">SUV (Innova/Crysta)</SelectItem>
                      <SelectItem value="Tempo Traveller">Tempo Traveller</SelectItem>
                      <SelectItem value="Not required / Flights Only">Not required</SelectItem>
                      <SelectItem value="Not decided">Not decided</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Lead Source</label>
                  <Select
                    value={editForm.source}
                    onValueChange={(val) => val && setEditForm((p) => ({ ...p, source: val as EnquirySource }))}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white border-slate-200">
                      <SelectItem value={EnquirySource.WHATSAPP}>WhatsApp</SelectItem>
                      <SelectItem value={EnquirySource.WEBSITE}>Website</SelectItem>
                      <SelectItem value={EnquirySource.INSTAGRAM}>Instagram</SelectItem>
                      <SelectItem value={EnquirySource.FACEBOOK}>Facebook</SelectItem>
                      <SelectItem value={EnquirySource.PHONE}>Phone Call</SelectItem>
                      <SelectItem value={EnquirySource.EMAIL}>Email</SelectItem>
                      <SelectItem value={EnquirySource.REFERRAL}>Referral</SelectItem>
                      <SelectItem value={EnquirySource.WALK_IN}>Walk-in</SelectItem>
                      <SelectItem value={EnquirySource.OTHER}>Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Priority</label>
                  <Select
                    value={editForm.priority}
                    onValueChange={(val) => val && setEditForm((p) => ({ ...p, priority: val as EnquiryPriority }))}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50 border-slate-200">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white border-slate-200">
                      <SelectItem value={EnquiryPriority.LOW}>Low</SelectItem>
                      <SelectItem value={EnquiryPriority.MEDIUM}>Medium</SelectItem>
                      <SelectItem value={EnquiryPriority.HIGH}>High</SelectItem>
                      <SelectItem value={EnquiryPriority.URGENT}>Urgent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">Customer Brief / Enquiry Notes</label>
                <Textarea
                  value={editForm.notes}
                  onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                  rows={2}
                  className="text-xs bg-slate-50 border-slate-200"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">Special Requirements</label>
                <Textarea
                  value={editForm.specialRequirements}
                  onChange={(e) => setEditForm((p) => ({ ...p, specialRequirements: e.target.value }))}
                  rows={2}
                  className="text-xs bg-slate-50 border-slate-200"
                />
              </div>

              <DialogFooter className="pt-2 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsEditOpen(false)}
                  className="text-xs h-8 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingEdit}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8 cursor-pointer"
                >
                  {savingEdit ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save Changes"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* ─── MARK AS LOST MODAL ─── */}
        <Dialog open={lostModalOpen} onOpenChange={setLostModalOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-rose-600" />
                Mark Lead as Lost
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Record a structured reason to maintain accurate sales pipeline metrics.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleLostSubmit} className="space-y-4 py-2">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Lost Reason *</label>
                <Select value={lostReason} onValueChange={(val) => val && setLostReason(val)}>
                  <SelectTrigger className="text-xs border-slate-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STANDARD_LOST_REASONS.map((r) => (
                      <SelectItem key={r} value={r} className="text-xs">
                        {r.replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Additional Details / Explanation (Optional)
                </label>
                <Textarea
                  placeholder="e.g. Chose another tour operator with 10% lower hotel rate..."
                  value={lostExplanation}
                  onChange={(e) => setLostExplanation(e.target.value)}
                  rows={3}
                  className="text-xs border-slate-200"
                />
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setLostModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  variant="destructive"
                  disabled={savingLost}
                  className="font-medium"
                >
                  {savingLost ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirm Lost"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* ─── CONVERT TO TRIP MODAL ─── */}
        <Dialog open={isConvertOpen} onOpenChange={setIsConvertOpen}>
          <DialogContent className="bg-white border border-slate-200 rounded-2xl max-w-md p-6 shadow-xl">
            <form onSubmit={handleConvertTrip}>
              <DialogHeader>
                <DialogTitle className="text-slate-900 font-bold text-base flex items-center gap-2">
                  <Compass className="h-4 w-4 text-indigo-600" />
                  <span>Convert to Active Trip Workspace</span>
                </DialogTitle>
                <DialogDescription className="text-slate-500 text-xs mt-1">
                  Initialize an official itinerary builder and proposal workspace for {enquiry.customer?.name}.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3.5 mt-4 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Trip Name</label>
                  <Input
                    value={tripTitle}
                    onChange={(e) => setTripTitle(e.target.value)}
                    className="h-9 text-xs bg-slate-50 border-slate-200 font-semibold"
                    required
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Connected Destinations</label>
                  <DestinationMultiSelect
                    value={convertDestinationIds}
                    onChange={setConvertDestinationIds}
                    destinations={destinations}
                    placeholder="Select destinations to link with trip..."
                  />
                  {convertDestinationIds.length === 0 && enquiry.destination && (
                    <p className="text-[11px] text-amber-600 font-medium mt-1">
                      Enquiry destination ({enquiry.destination}) does not match an active master destination. Select from dropdown to link to trip.
                    </p>
                  )}
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Conversion Handover Notes</label>
                  <Textarea
                    value={tripNotes}
                    onChange={(e) => setTripNotes(e.target.value)}
                    placeholder="Instructions for itinerary planner, flight constraints, or meal preferences..."
                    rows={3}
                    className="bg-slate-50 border-slate-200 text-xs"
                  />
                </div>
              </div>

              <DialogFooter className="mt-6 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsConvertOpen(false)}
                  className="bg-white border-slate-200 text-xs h-8 cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={converting}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8 cursor-pointer"
                >
                  {converting ? "Creating Workspace..." : "Create Trip Workspace"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* ─── ARCHIVE ENQUIRY MODAL ─── */}
        <Dialog open={isArchiveOpen} onOpenChange={setIsArchiveOpen}>
          <DialogContent className="bg-white border border-slate-200 rounded-2xl max-w-md p-6 shadow-xl">
            <DialogHeader>
              <DialogTitle className="text-slate-900 font-bold text-base flex items-center gap-2">
                <Trash2 className="h-4 w-4 text-rose-600" />
                <span>Archive Travel Enquiry</span>
              </DialogTitle>
              <DialogDescription className="text-slate-500 text-xs mt-1">
                Are you sure you want to archive {enquiry.enquiryNumber}? This will remove it from the active pipeline.
              </DialogDescription>
            </DialogHeader>

            <DialogFooter className="mt-6 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsArchiveOpen(false)}
                className="bg-white border-slate-200 text-xs h-8 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleArchiveEnquiry}
                disabled={archiving}
                className="bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs h-8 cursor-pointer"
              >
                {archiving ? "Archiving..." : "Confirm Archive"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ─── QUICK LOG INTERACTION MODAL ─── */}
        <QuickLogModal
          enquiry={enquiry}
          isOpen={isQuickLogOpen}
          onClose={() => {
            setIsQuickLogOpen(false);
            setQuickLogFollowUpId(null);
          }}
          onSuccess={handleQuickLogSuccess}
          isReadOnly={isReadOnly}
          initialFollowUpId={quickLogFollowUpId}
          customerId={enquiry?.customerId}
        />

        {/* ─── ASSIGN / HANDOFF LEAD MODAL ─── */}
        <AssignLeadModal
          enquiry={enquiry}
          isOpen={isAssignOpen && canReassignLead}
          onClose={() => setIsAssignOpen(false)}
          onSuccess={async () => {
            setIsAssignOpen(false);
            await fetchEnquiry();
          }}
          isReadOnly={isReadOnly}
        />

        {/* ─── CANCEL ENQUIRY CONFIRMATION ─── */}
        <ConfirmDialog
          open={isCancelConfirmOpen}
          onOpenChange={(open) => {
            if (!open && !cancellingEnquiry) setIsCancelConfirmOpen(false);
          }}
          title="Cancel Travel Enquiry?"
          description={`Are you sure you want to mark ${enquiry.enquiryNumber} as Cancelled? You can reopen it later if the traveller re-engages.`}
          confirmText="Confirm Cancellation"
          variant="destructive"
          loading={cancellingEnquiry}
          onConfirm={handleConfirmCancelEnquiry}
        />
      </div>
    </div>
  );
}
