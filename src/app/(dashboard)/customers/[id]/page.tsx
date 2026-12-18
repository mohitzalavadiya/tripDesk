"use client";

import { useAuth } from "@/context/auth-context";
import { OwnerRestrictedCard } from "@/components/shared/owner-restricted-card";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ReadOnlyBanner } from "@/components/shared/read-only-banner";
import { Badge } from "@/components/ui/badge";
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
DropdownMenuTrigger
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
import { Textarea } from "@/components/ui/textarea";
import { QuickLogModal } from "@/components/enquiries/quick-log-modal";
import { stripIdempotencyMarker } from "@/lib/utils/crm-urgency";
import { customerClient,CustomerDetails360, enquiryClient, EnquiryWithRelations } from "@/lib/api-client";
import { communicationClient,CommunicationLogItem } from "@/lib/api-client/communication-client";
import { openWhatsAppChat } from "@/lib/communication/whatsapp/click-to-chat";
import { formatCurrency } from "@/lib/costing-engine";
import { getErrorMessage } from "@/lib/utils";
import { formatEmbeddedEnums, formatEnumLabel, GENDER_OPTIONS } from "@/lib/utils/enum-formatters";
import { phoneYup } from "@/lib/validation-schemas";
import { useFormik } from "formik";
import {
AlertTriangle,
ArrowLeft,
CheckCircle2,
Clock,
Compass,
CreditCard,
Edit2,
ExternalLink,
FileText,
Inbox,
IndianRupee,
Loader2,
Mail,
MapPin,
MessageSquare,
MoreVertical,
Phone,
Plus,
RotateCw,
Send,
Trash2,
Users
} from "lucide-react";
import Link from "next/link";
import { useParams,useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import * as Yup from "yup";

const AVATAR_GRADIENTS = [
  "from-indigo-500 to-violet-600",
  "from-blue-500 to-cyan-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
  "from-rose-500 to-pink-600",
  "from-fuchsia-500 to-purple-600",
];

const editCustomerValidationSchema = Yup.object().shape({
  name: Yup.string()
    .trim()
    .required("Customer name is required.")
    .max(120, "Customer name must be at most 120 characters."),
  phone: phoneYup(true, "Phone number"),
  alternatePhone: phoneYup(false, "Alternate phone"),
  email: Yup.string().trim().email("Please provide a valid email address.").max(120, "Email must be at most 120 characters."),
  dateOfBirth: Yup.string(),
  gender: Yup.string().trim().max(30),
  nationality: Yup.string().trim().max(60),
  address: Yup.string().trim().max(255, "Address must be at most 255 characters."),
  city: Yup.string().trim().max(100),
  state: Yup.string().trim().max(100),
  country: Yup.string().trim().max(100),
  postalCode: Yup.string().trim().max(20, "Postal code cannot exceed 20 characters."),
  source: Yup.string().trim().max(60),
  notes: Yup.string().trim().max(5000, "Notes must be at most 5000 characters."),
  internalNotes: Yup.string().trim().max(5000, "Internal notes must be at most 5000 characters."),
});

function getInitials(name: string) {
  if (!name) return "C";
  const parts = name.trim().split(" ");
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getGradient(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % AVATAR_GRADIENTS.length;
  return AVATAR_GRADIENTS[index];
}

export default function CustomerDetailPage() {
  const { isAgencyStaff: __isStaffGuard, hasStaffPermission: __hasStaffPermGuard } = useAuth();
  if (__isStaffGuard && !__hasStaffPermGuard("CUSTOMER_DETAIL", "view")) {
    return (
      <div className="max-w-7xl mx-auto p-4 sm:p-6">
        <OwnerRestrictedCard
          featureName="Customer Details"
          badgeText="Access Restricted"
          description="You do not have permission to view this section. Please contact your Agency Owner to request access."
        />
      </div>
    );
  }

  return <CustomerDetailPageContent />;
}

function CustomerDetailPageContent() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;

  // Data states
  const [customer, setCustomer] = React.useState<CustomerDetails360 | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [isReadOnly, setIsReadOnly] = React.useState(false);
  const [confirmAction, setConfirmAction] = React.useState<{
    title: string;
    description: string;
    confirmText: string;
    variant?: "destructive" | "default" | "warning";
    action: () => Promise<void>;
  } | null>(null);
  const [actionLoading, setActionLoading] = React.useState(false);

  // Active Tab state
  const [activeTab, setActiveTab] = React.useState<
    "overview" | "enquiries" | "trips" | "quotations" | "bookings" | "travelers" | "communications"
  >("overview");

  // Communication states
  const [communications, setCommunications] = React.useState<CommunicationLogItem[]>([]);
  const [loadingComms, setLoadingComms] = React.useState(false);
  const [isMsgModalOpen, setIsMsgModalOpen] = React.useState(false);
  const [msgTitle, setMsgTitle] = React.useState("");
  const [msgBody, setMsgBody] = React.useState("");
  const [sendingMsg, setSendingMsg] = React.useState(false);

  // Edit Customer Modal State & Formik
  const [isEditOpen, setIsEditOpen] = React.useState(false);
  const [editDuplicateMatches, setEditDuplicateMatches] = React.useState<any[]>([]);

  const editFormik = useFormik({
    initialValues: {
      name: customer?.name || "",
      phone: customer?.phone || "",
      alternatePhone: customer?.alternatePhone || "",
      email: customer?.email || "",
      dateOfBirth: customer?.dateOfBirth
        ? new Date(customer.dateOfBirth).toISOString().split("T")[0]
        : "",
      gender: customer?.gender || "",
      nationality: customer?.nationality || "",
      address: customer?.address || "",
      city: customer?.city || "",
      state: customer?.state || "",
      country: customer?.country || "",
      postalCode: customer?.postalCode || "",
      source: customer?.source || "",
      notes: customer?.notes || "",
      internalNotes: customer?.internalNotes || "",
    },
    enableReinitialize: true,
    validationSchema: editCustomerValidationSchema,
    onSubmit: async (values, { setSubmitting }) => {
      if (isReadOnly) {
        toast.error("Subscription expired. Read-only mode is active.");
        return;
      }

      try {
        setSubmitting(true);
        const res = await customerClient.updateCustomer(id, {
          name: values.name.trim(),
          phone: values.phone.trim(),
          alternatePhone: values.alternatePhone.trim() || null,
          email: values.email.trim() || null,
          dateOfBirth: values.dateOfBirth ? new Date(values.dateOfBirth) : null,
          gender: values.gender || null,
          nationality: values.nationality.trim() || null,
          address: values.address.trim() || null,
          city: values.city.trim() || null,
          state: values.state.trim() || null,
          country: values.country.trim() || null,
          postalCode: values.postalCode.trim() || null,
          source: values.source.trim() || null,
          notes: values.notes.trim() || null,
          internalNotes: values.internalNotes.trim() || null,
        });

        if (res.success) {
          toast.success("Customer profile updated successfully!");
          setIsEditOpen(false);
          await loadCustomer(true);
        }
      } catch (err: any) {
        toast.error(err?.message || "Failed to update customer.");
      } finally {
        setSubmitting(false);
      }
    },
  });

  const getEditFieldError = (field: keyof typeof editFormik.values) => {
    return editFormik.touched[field] && editFormik.errors[field] ? editFormik.errors[field] : null;
  };

  React.useEffect(() => {
    if (!isEditOpen) {
      setEditDuplicateMatches([]);
      return;
    }
    const phone = editFormik.values.phone.trim();
    const email = editFormik.values.email.trim();
    if (phone.length < 6 && email.length < 4) {
      setEditDuplicateMatches([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await customerClient.checkDuplicate({
          phone: phone.length >= 6 ? phone : undefined,
          email: email.length >= 4 ? email : undefined,
          excludeCustomerId: id,
        });
        if (res.success && res.data) {
          setEditDuplicateMatches(res.data.duplicates || []);
        }
      } catch {
        // Non-blocking
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [isEditOpen, editFormik.values.phone, editFormik.values.email, id]);

  const loadCommunications = React.useCallback(async () => {
    try {
      setLoadingComms(true);
      const res = await communicationClient.listLogs({ customerId: id, limit: 50 });
      setCommunications(res.data);
    } catch {
      // safe fallback
    } finally {
      setLoadingComms(false);
    }
  }, [id]);

  // Load real customer 360 profile from PostgreSQL API
  const loadCustomer = React.useCallback(async (isSilent = false) => {
    const silent = isSilent || Boolean(customer);
    try {
      if (!silent) setLoading(true);
      setError(null);

      const res = await customerClient.getCustomer(id);
      if (res.success && res.data) {
        setCustomer(res.data);
      }
    } catch (err: any) {
      if (err?.code === "READ_ONLY_ACCESS" || err?.statusCode === 403) {
        setIsReadOnly(true);
      }
      setError(err?.message || "Failed to load customer record.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id]);

  React.useEffect(() => {
    if (id) {
      loadCustomer();
      loadCommunications();
    }
  }, [id, loadCustomer, loadCommunications]);

  // Quick-Log Modal & Target Enquiry Selection States
  const [quickLogEnquiry, setQuickLogEnquiry] = React.useState<EnquiryWithRelations | null>(null);
  const [isQuickLogOpen, setIsQuickLogOpen] = React.useState(false);
  const [isSelectEnquiryOpen, setIsSelectEnquiryOpen] = React.useState(false);
  const [isNoEnquiryAlertOpen, setIsNoEnquiryAlertOpen] = React.useState(false);
  const [loadingQuickLogId, setLoadingQuickLogId] = React.useState<string | null>(null);

  // Active enquiries eligible for Quick Log activity
  const activeEnquiries = React.useMemo(() => {
    if (!customer?.enquiries) return [];
    const nonActive = new Set(["CONVERTED", "LOST", "CANCELLED"]);
    return customer.enquiries.filter((e: any) => !nonActive.has(e.status));
  }, [customer?.enquiries]);

  // Open Quick Log for a specific enquiry record
  const handleQuickLogForEnquiry = async (enq: any) => {
    if (isReadOnly) {
      toast.error("Subscription expired. Read-only mode is active.");
      return;
    }
    try {
      setLoadingQuickLogId(enq.id);
      const res = await enquiryClient.getEnquiry(enq.id);
      if (res.success && res.data) {
        setQuickLogEnquiry(res.data);
        setIsSelectEnquiryOpen(false);
        setIsQuickLogOpen(true);
      } else {
        toast.error(res.error?.message || "Failed to load enquiry details.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to load enquiry details.");
    } finally {
      setLoadingQuickLogId(null);
    }
  };

  // Open Quick Log from general button: handles 0, 1, or multiple active enquiries
  const handleOpenQuickLog = async () => {
    if (isReadOnly) {
      toast.error("Subscription expired. Read-only mode is active.");
      return;
    }
    if (activeEnquiries.length === 0) {
      setIsNoEnquiryAlertOpen(true);
      return;
    }
    if (activeEnquiries.length === 1) {
      await handleQuickLogForEnquiry(activeEnquiries[0]);
      return;
    }
    setIsSelectEnquiryOpen(true);
  };

  const handleQuickLogSuccess = async () => {
    await loadCustomer();
  };

  const handleSendCustomMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgTitle.trim() || !msgBody.trim()) {
      toast.error("Please enter a subject and message body.");
      return;
    }

    const fullMessage = `*${msgTitle.trim()}*\n\n${msgBody.trim()}`;
    const res = openWhatsAppChat(customer?.phone, fullMessage);
    if (!res.success) {
      toast.error(res.error || "Customer does not have a valid WhatsApp phone number.");
      return;
    }

    try {
      setSendingMsg(true);
      await communicationClient.sendManual({
        customerId: id,
        channel: "WHATSAPP",
        title: msgTitle.trim(),
        message: msgBody.trim(),
      });
      toast.success("WhatsApp chat opened with customer", {
        description: "Action recorded in customer communication history.",
      });
      setIsMsgModalOpen(false);
      setMsgTitle("");
      setMsgBody("");
      loadCommunications();
    } catch (err: any) {
      toast.error("Failed to record communication event", {
        description: err?.message || "Please check recipient details and retry.",
      });
    } finally {
      setSendingMsg(false);
    }
  };

  const handleResendMsg = async (commsId: string) => {
    try {
      toast.info("Retrying message dispatch...");
      await communicationClient.resend(commsId);
      toast.success("Message resent successfully");
      loadCommunications();
    } catch (err: any) {
      toast.error("Failed to resend message", {
        description: err?.message || "Error resending.",
      });
    }
  };

  // Handle Archive Customer
  const handleArchive = () => {
    if (isReadOnly) {
      toast.error("Subscription expired. Read-only mode is active.");
      return;
    }

    if (!customer) return;
    setConfirmAction({
      title: "Archive customer?",
      description: `Archive customer "${customer.name}"? All historical trips, quotations, and bookings remain safe in the database.`,
      confirmText: "Archive Customer",
      variant: "destructive",
      action: async () => {
        try {
          setActionLoading(true);
          await customerClient.archiveCustomer(id);
          toast.success(`Customer ${customer.name} archived.`);
          setConfirmAction(null);
          router.push("/customers");
        } catch (err: any) {
          toast.error(getErrorMessage(err, "We couldn't archive the customer. Please try again."));
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const formatDateDisplay = (date: Date | string | null | undefined) => {
    if (!date) return "—";
    const d = new Date(date);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const formatDateTimeDisplay = (date: Date | string | null | undefined) => {
    if (!date) return "—";
    const d = new Date(date);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  if (loading && !customer) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-8 bg-slate-50/50">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600 mb-3" />
        <h3 className="text-xs font-bold text-slate-700">Loading Customer 360 profile...</h3>
      </div>
    );
  }

  if (error || !customer) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-8 bg-slate-50/50">
        <AlertTriangle className="h-12 w-12 text-slate-400 mb-3" />
        <h3 className="text-lg font-bold text-slate-800">Customer Profile Not Found</h3>
        <p className="text-xs text-slate-500 max-w-md mt-1">
          {error || "The requested customer profile does not exist or has been archived."}
        </p>
        <Link href="/customers" className="mt-4">
          <Button variant="outline" size="sm" className="bg-white border-slate-200 cursor-pointer">
            Back to Customers
          </Button>
        </Link>
      </div>
    );
  }

  // Extract all unique travelers across this customer's trips
  const allTravelers = customer.trips.flatMap((t: any) =>
    (t.travelers || []).map((tr: any) => ({
      ...tr,
      tripTitle: t.title,
      tripNumber: t.tripNumber,
    }))
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100/50 pb-16">
      <div className="max-w-[1550px] mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
        {/* Read-Only Banner */}
        {isReadOnly && <ReadOnlyBanner moduleName="Customer Profile" />}

        {/* Top Hero Command Header */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-xs relative overflow-hidden space-y-4 sm:space-y-5">
          <div className="absolute top-0 right-0 w-80 h-full from-indigo-50/70 via-indigo-50/20 to-transparent pointer-events-none" />

          {/* Breadcrumb & Badges */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 z-10">
            <Link
              href="/customers"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide uppercase bg-blue-50 text-blue-700 border border-blue-100">
              <Users className="h-3 w-3 text-blue-500 shrink-0" />
              Customer 360 Profile
            </span>
            <span className="text-slate-300 hidden sm:inline">•</span>
            <span className="text-xs font-mono font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
              {customer.customerNumber || "CUS-LEGACY"}
            </span>
            {customer.archivedAt && (
              <span className="text-[10px] bg-rose-50 text-rose-700 font-bold px-2 py-0.5 rounded border border-rose-200">
                Archived
              </span>
            )}
          </div>

          {/* Main Info Row */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 z-10">
            <div className="flex items-start gap-3 sm:gap-4 min-w-0">
              <div
                className={`h-12 w-12 sm:h-16 sm:w-16 rounded-2xl bg-gradient-to-tr ${getGradient(
                  customer.name
                )} text-white flex items-center justify-center font-black text-lg sm:text-xl shadow-xs shrink-0`}
              >
                {getInitials(customer.name)}
              </div>

              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight truncate">{customer.name}</h1>
                  {customer.isRepeatCustomer ? (
                    <Badge className="bg-purple-100 text-purple-800 border-purple-200 text-[10px] sm:text-[11px] font-bold">
                      Repeat Client
                    </Badge>
                  ) : (
                    <Badge className="bg-slate-100 text-slate-700 border-slate-200 text-[10px] sm:text-[11px] font-medium">
                      New Client
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600">
                  <a
                    href={`tel:${customer.phone}`}
                    className="flex items-center gap-1 hover:text-indigo-600 font-semibold transition-colors"
                  >
                    <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span>{customer.phone}</span>
                  </a>

                  {customer.alternatePhone && (
                    <span className="text-slate-400">({customer.alternatePhone})</span>
                  )}

                  {customer.email && (
                    <>
                      <span className="text-slate-300 hidden sm:inline">•</span>
                      <a
                        href={`mailto:${customer.email}`}
                        className="flex items-center gap-1 hover:text-indigo-600 transition-colors min-w-0 max-w-full sm:max-w-none"
                      >
                        <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{customer.email}</span>
                      </a>
                    </>
                  )}

                  {(customer.city || customer.address) && (
                    <>
                      <span className="text-slate-300 hidden sm:inline">•</span>
                      <span className="flex items-center gap-1 min-w-0 max-w-full sm:max-w-none">
                        <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{customer.city || customer.address}</span>
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsEditOpen(true)}
                disabled={isReadOnly}
                className="flex-1 sm:flex-initial justify-center bg-white hover:bg-slate-50 border-slate-200 text-xs font-semibold h-8.5 px-3 rounded-xl shadow-2xs cursor-pointer gap-1.5 whitespace-nowrap"
              >
                <Edit2 className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                Edit Profile
              </Button>

              <Button
                onClick={handleOpenQuickLog}
                disabled={isReadOnly}
                className="flex-1 sm:flex-initial justify-center bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs h-8.5 px-3 rounded-xl shadow-xs cursor-pointer gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Phone className="h-4 w-4 shrink-0" />
                Log Interaction
              </Button>

              <Button
                onClick={() => router.push(`/trips/new?customerId=${customer.id}`)}
                disabled={isReadOnly}
                className="flex-1 sm:flex-initial justify-center bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-8.5 px-3 rounded-xl shadow-xs cursor-pointer gap-1.5 whitespace-nowrap"
              >
                <Plus className="h-4 w-4 shrink-0" />
                New Trip
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="outline"
                      size="sm"
                      className="bg-white hover:bg-slate-50 border-slate-200 h-8.5 w-8.5 p-0 rounded-xl shadow-2xs cursor-pointer shrink-0"
                    >
                      <MoreVertical className="h-4 w-4 text-slate-500" />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end" className="w-44 bg-white border border-slate-200 rounded-xl p-1 text-xs">
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      onClick={() => router.push(`/enquiries/new?customerId=${customer.id}`)}
                      className="cursor-pointer"
                    >
                      <Inbox className="h-3.5 w-3.5 mr-2 text-indigo-500" />
                      Create Enquiry
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={handleArchive}
                      disabled={isReadOnly}
                      className="text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-2 text-rose-500" />
                      Archive Customer
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {/* Financial & Metric KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          <div className="bg-white p-2.5 sm:p-4 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0">
              <IndianRupee className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[9px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight block leading-tight truncate">Lifetime Spend</span>
              <h4 className="text-xs xs:text-sm sm:text-lg font-black text-slate-900 mt-0.5 truncate">
                {formatCurrency(customer.financials.totalSpent)}
              </h4>
            </div>
          </div>

          <div className="bg-white p-2.5 sm:p-4 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold shrink-0">
              <CreditCard className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[9px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight block leading-tight truncate">Total Paid</span>
              <h4 className="text-xs xs:text-sm sm:text-lg font-black text-emerald-700 mt-0.5 truncate">
                {formatCurrency(customer.financials.totalPaid)}
              </h4>
            </div>
          </div>

          <div className="bg-white p-2.5 sm:p-4 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center font-bold shrink-0">
              <Clock className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[9px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight block leading-tight truncate">Outstanding</span>
              <h4 className="text-xs xs:text-sm sm:text-lg font-black text-amber-700 mt-0.5 truncate">
                {formatCurrency(customer.financials.totalOutstandingBalance)}
              </h4>
            </div>
          </div>

          <div className="bg-white p-2.5 sm:p-4 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center font-bold shrink-0">
              <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[9px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight block leading-tight truncate">Confirmed Bookings</span>
              <h4 className="text-xs xs:text-sm sm:text-lg font-black text-purple-700 mt-0.5 truncate">
                {customer.financials.totalBookings} Confirmed
              </h4>
            </div>
          </div>
        </div>

        {/* Tabbed Navigation Bar */}
        <div className="flex items-center gap-1 sm:gap-1.5 border-b border-slate-200/80 pb-px overflow-x-auto text-[11px] sm:text-xs no-scrollbar">
          {[
            { id: "overview", label: "Overview & Timeline" },
            { id: "enquiries", label: `Enquiries (${customer.enquiries.length})` },
            { id: "trips", label: `Trips (${customer.trips.length})` },
            { id: "quotations", label: `Quotations (${customer.quotations.length})` },
            { id: "bookings", label: `Bookings & Payments (${customer.bookings.length})` },
            { id: "travelers", label: `Travelers (${allTravelers.length})` },
            { id: "communications", label: `Communications (${communications.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3 sm:px-4 py-2 sm:py-2.5 font-bold rounded-t-xl transition-all cursor-pointer whitespace-nowrap border-t border-x shrink-0 ${
                activeTab === tab.id
                  ? "bg-white text-indigo-600 border-slate-200 shadow-2xs"
                  : "bg-slate-50/60 text-slate-500 border-transparent hover:text-slate-900 hover:bg-slate-100/50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab 1: Overview & CRM Activity Timeline */}
        {activeTab === "overview" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Customer Details Box */}
            <div className="lg:col-span-1 space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
                <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
                  Client Profile & Preferences
                </h3>

                <div className="space-y-3 text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">Date of Birth</span>
                    <p className="text-slate-800 font-semibold">{formatDateDisplay(customer.dateOfBirth)}</p>
                  </div>

                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">Gender & Nationality</span>
                    <p className="text-slate-800 font-semibold">
                      {customer.gender ? formatEnumLabel(customer.gender) : "—"} • {customer.nationality || "Indian"}
                    </p>
                  </div>

                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">Address / City</span>
                    <p className="text-slate-800 font-semibold">
                      {customer.address || "—"}
                      {customer.city ? `, ${customer.city}` : ""}
                      {customer.state ? `, ${customer.state}` : ""}
                      {customer.postalCode ? ` - ${customer.postalCode}` : ""}
                    </p>
                  </div>

                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">Acquisition Source</span>
                    <p className="text-slate-800 font-semibold">{customer.source || "Direct"}</p>
                  </div>

                  {customer.notes && (
                    <div className="pt-1">
                      <span className="text-[10px] uppercase font-bold text-slate-400">Client Preferences</span>
                      <p className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 text-slate-700 mt-1 leading-relaxed whitespace-pre-wrap">
                        {customer.notes}
                      </p>
                    </div>
                  )}

                  {customer.internalNotes && (
                    <div className="pt-1">
                      <span className="text-[10px] uppercase font-bold text-slate-400">Internal Agency Remarks</span>
                      <p className="p-2.5 bg-amber-50/50 rounded-xl border border-amber-200/60 text-amber-900 mt-1 leading-relaxed whitespace-pre-wrap">
                        {customer.internalNotes}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Derived CRM Activity Timeline */}
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-3.5 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
                  <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                    <Clock className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span>CRM Activity Timeline ({customer.timeline?.length || 0})</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={handleOpenQuickLog}
                      disabled={isReadOnly}
                      className="w-full sm:w-auto justify-center bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold h-8 px-3 rounded-lg cursor-pointer disabled:opacity-50 gap-1.5"
                    >
                      <Phone className="h-3 w-3 shrink-0" />
                      <span>Log Interaction</span>
                    </Button>
                    <span className="text-xs text-slate-400 font-medium hidden sm:inline">All historical touchpoints</span>
                  </div>
                </div>

                <div className="space-y-4">
                  {customer.timeline?.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-start gap-3.5 p-3 rounded-xl border border-slate-100 bg-slate-50/40 hover:bg-slate-50 transition-colors text-xs"
                    >
                      <div
                        className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 font-bold ${
                          ev.type === "FOLLOW_UP_COMPLETED"
                            ? "bg-emerald-50 text-emerald-600"
                            : ev.type === "ENQUIRY_CONVERTED" || ev.type === "BOOKING_CONFIRMED"
                            ? "bg-teal-50 text-teal-600"
                            : "bg-indigo-50 text-indigo-600"
                        }`}
                      >
                        {ev.type === "FOLLOW_UP_COMPLETED" ? (
                          <Phone className="h-4 w-4" />
                        ) : ev.type === "ENQUIRY_CONVERTED" || ev.type === "BOOKING_CONFIRMED" ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <Clock className="h-4 w-4" />
                        )}
                      </div>

                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-2">
                          <h4 className="font-bold text-slate-900 break-words sm:truncate">{ev.title}</h4>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {formatDateTimeDisplay(ev.timestamp)}
                          </span>
                        </div>
                        <p className="text-slate-600 text-xs break-words">{formatEmbeddedEnums(ev.description)}</p>
                      </div>

                      {ev.referenceUrl && (
                        <Link
                          href={ev.referenceUrl}
                          className="h-7 w-7 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-500 hover:text-indigo-600 shrink-0"
                          title="Open record"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Enquiries */}
        {activeTab === "enquiries" && (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-3.5 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Inbox className="h-4 w-4 text-blue-600 shrink-0" />
                <span>Captured Inquiries ({customer.enquiries.length})</span>
              </h3>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <Button
                  size="sm"
                  onClick={handleOpenQuickLog}
                  disabled={isReadOnly}
                  className="flex-1 sm:flex-initial justify-center bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold h-8 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Phone className="h-3.5 w-3.5 mr-1 shrink-0" /> Quick Log
                </Button>
                <Button
                  size="sm"
                  onClick={() => router.push(`/enquiries/new?customerId=${customer.id}`)}
                  className="flex-1 sm:flex-initial justify-center bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold h-8 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 mr-1 shrink-0" /> New Enquiry
                </Button>
              </div>
            </div>

            {customer.enquiries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No inquiries recorded for this customer yet.
              </div>
            ) : (
              <Table>
                <TableHeader className="bg-slate-50 text-[11px] uppercase font-bold text-slate-500">
                  <TableRow>
                    <TableHead>Enquiry #</TableHead>
                    <TableHead>Destination</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead>Pax & Budget</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Assigned Consultant</TableHead>
                    <TableHead>Next Follow-up</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customer.enquiries.map((enq: any) => (
                    <TableRow
                      key={enq.id}
                      onClick={() => router.push(`/enquiries/${enq.id}`)}
                      className="hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <TableCell className="font-mono font-bold text-slate-800">{enq.enquiryNumber}</TableCell>
                      <TableCell className="font-semibold text-slate-900">{enq.destination}</TableCell>
                      <TableCell className="text-slate-600">
                        {formatDateDisplay(enq.startDate)} → {formatDateDisplay(enq.endDate)}
                      </TableCell>
                      <TableCell>
                        <span className="font-bold text-emerald-700">
                          {enq.budget ? formatCurrency(Number(enq.budget)) : "Flexible"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {enq.status}
                        </Badge>
                      </TableCell>

                      <TableCell>
                        {enq.assignedToUser?.name || enq.assignedTo ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                            <span className="h-4 w-4 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-[9px] font-bold shrink-0">
                              {(enq.assignedToUser?.name || enq.assignedTo).slice(0, 1).toUpperCase()}
                            </span>
                            <span className="truncate max-w-[110px]">{enq.assignedToUser?.name || enq.assignedTo}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200">
                            Unassigned
                          </span>
                        )}
                      </TableCell>

                      <TableCell>
                        {(() => {
                          const pendingFollowUps = enq.followUps?.filter(
                            (f: any) => f.status === "PENDING" && !f.archivedAt
                          ) || [];
                          if (pendingFollowUps.length > 0) {
                            const nextFu = pendingFollowUps[0];
                            const isPast = new Date(nextFu.scheduledAt) < new Date();
                            return (
                              <div className="flex flex-col gap-0.5">
                                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold w-fit ${
                                  isPast
                                    ? "bg-rose-100 text-rose-800 border border-rose-200"
                                    : "bg-sky-50 text-sky-800 border border-sky-200"
                                }`}>
                                  <Clock className="h-2.5 w-2.5" />
                                  {nextFu.type} • {formatDateDisplay(nextFu.scheduledAt)}
                                </span>
                                {nextFu.notes && (
                                  <span className="text-[10px] text-slate-400 italic truncate max-w-[140px]">
                                    {stripIdempotencyMarker(nextFu.notes)}
                                  </span>
                                )}
                              </div>
                            );
                          }
                          if (["CONVERTED", "LOST", "CANCELLED"].includes(enq.status)) {
                            return <span className="text-slate-400 text-[10px] italic">Completed</span>;
                          }
                          return (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              No follow-up set
                            </span>
                          );
                        })()}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2.5">
                          {!["CONVERTED", "LOST", "CANCELLED"].includes(enq.status) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleQuickLogForEnquiry(enq);
                              }}
                              disabled={isReadOnly || loadingQuickLogId === enq.id}
                              className="text-teal-600 hover:text-teal-800 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              {loadingQuickLogId === enq.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Phone className="h-3 w-3" />
                              )}
                              <span>Log</span>
                            </button>
                          )}
                          <Link href={`/enquiries/${enq.id}`} className="text-indigo-600 font-semibold hover:underline">
                            View
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        )}

        {/* Tab 3: Trips */}
        {activeTab === "trips" && (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-3.5 sm:p-5 border-b border-slate-100 flex flex-col xs:flex-row xs:items-center justify-between gap-2.5">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Compass className="h-4 w-4 text-teal-600 shrink-0" />
                <span>Trip Workspaces ({customer.trips.length})</span>
              </h3>
              <Button
                size="sm"
                onClick={() => router.push(`/trips/new?customerId=${customer.id}`)}
                className="w-full xs:w-auto justify-center bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold h-8 rounded-lg cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 mr-1 shrink-0" /> New Trip
              </Button>
            </div>

            {customer.trips.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No trips initialized for this customer yet.
              </div>
            ) : (
              <Table>
                <TableHeader className="bg-slate-50 text-[11px] uppercase font-bold text-slate-500">
                  <TableRow>
                    <TableHead>Trip Number</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead>Travelers</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customer.trips.map((tr: any) => (
                    <TableRow
                      key={tr.id}
                      onClick={() => router.push(`/trips/${tr.id}`)}
                      className="hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <TableCell className="font-mono font-bold text-slate-800">{tr.tripNumber}</TableCell>
                      <TableCell className="font-bold text-slate-900">{tr.title}</TableCell>
                      <TableCell className="text-slate-600">
                        {formatDateDisplay(tr.startDate)} → {formatDateDisplay(tr.endDate)}
                      </TableCell>
                      <TableCell className="text-slate-700 font-semibold">
                        {tr._count?.travelers || tr.travelers?.length || 1} Pax
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {tr.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Link href={`/trips/${tr.id}`} className="text-indigo-600 font-semibold hover:underline">
                          Open Trip
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        )}

        {/* Tab 4: Quotations */}
        {activeTab === "quotations" && (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <FileText className="h-4 w-4 text-indigo-600" />
                <span>Quotations & Proposals ({customer.quotations.length})</span>
              </h3>
            </div>

            {customer.quotations.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No quotation proposals generated for this customer yet.
              </div>
            ) : (
              <Table>
                <TableHeader className="bg-slate-50 text-[11px] uppercase font-bold text-slate-500">
                  <TableRow>
                    <TableHead>Quotation #</TableHead>
                    <TableHead>Trip Reference</TableHead>
                    <TableHead>Final Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Created Date</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customer.quotations.map((q: any) => (
                    <TableRow
                      key={q.id}
                      onClick={() => router.push(`/trips/${q.tripId}/quotation`)}
                      className="hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <TableCell className="font-mono font-bold text-slate-800">
                        {q.quotationNumber} (V{q.version})
                      </TableCell>
                      <TableCell className="font-semibold text-slate-900">{q.trip?.title || q.trip?.tripNumber}</TableCell>
                      <TableCell className="font-extrabold text-emerald-700">
                        {formatCurrency(Number(q.finalAmount))}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {q.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-slate-500">{formatDateDisplay(q.createdAt)}</TableCell>
                      <TableCell className="text-right">
                        <Link href={`/trips/${q.tripId}/quotation`} className="text-indigo-600 font-semibold hover:underline">
                          View Proposal
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        )}

        {/* Tab 5: Bookings & Payments */}
        {activeTab === "bookings" && (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>Bookings & Ledger ({customer.financials.totalBookings} Active / {customer.bookings.length} Total)</span>
              </h3>
            </div>

            {customer.bookings.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No active bookings recorded for this customer yet.
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-100">
                  {customer.bookings.map((bk: any) => (
                    <div
                      key={bk.id}
                      onClick={() => router.push(`/bookings/${bk.id}`)}
                      className="p-4 space-y-2 hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-slate-900">{bk.bookingNumber}</span>
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {bk.status}
                        </Badge>
                      </div>
                      <p className="font-semibold text-slate-800 truncate">{bk.trip?.title || "Trip"}</p>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                        <div>
                          <span className="text-slate-400 block">Total</span>
                          <span className="font-bold text-slate-900">{formatCurrency(Number(bk.totalAmount))}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Paid</span>
                          <span className="font-bold text-emerald-700">{formatCurrency(Number(bk.paidAmount))}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Balance</span>
                          <span className="font-bold text-amber-700">{formatCurrency(Number(bk.balanceAmount))}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-slate-50 text-[11px] uppercase font-bold text-slate-500">
                      <TableRow>
                        <TableHead>Booking #</TableHead>
                        <TableHead>Trip Reference</TableHead>
                        <TableHead>Total Package</TableHead>
                        <TableHead>Paid Amount</TableHead>
                        <TableHead>Balance</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {customer.bookings.map((bk: any) => (
                        <TableRow
                          key={bk.id}
                          onClick={() => router.push(`/bookings/${bk.id}`)}
                          className="hover:bg-slate-50 cursor-pointer text-xs"
                        >
                          <TableCell className="font-mono font-bold text-slate-800">{bk.bookingNumber}</TableCell>
                          <TableCell className="font-semibold text-slate-900">{bk.trip?.title}</TableCell>
                          <TableCell className="font-bold text-slate-900">{formatCurrency(Number(bk.totalAmount))}</TableCell>
                          <TableCell className="font-bold text-emerald-700">{formatCurrency(Number(bk.paidAmount))}</TableCell>
                          <TableCell className="font-bold text-amber-700">{formatCurrency(Number(bk.balanceAmount))}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[10px] font-bold">
                              {bk.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Link href={`/bookings/${bk.id}`} className="text-indigo-600 font-semibold hover:underline">
                              Open Booking
                            </Link>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </div>
        )}

        {/* Tab 6: Travelers */}
        {activeTab === "travelers" && (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Users className="h-4 w-4 text-purple-600" />
                <span>Associated Travelers / Passengers ({allTravelers.length})</span>
              </h3>
            </div>

            {allTravelers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No travelers listed across this customer's trips yet.
              </div>
            ) : (
              <Table>
                <TableHeader className="bg-slate-50 text-[11px] uppercase font-bold text-slate-500">
                  <TableRow>
                    <TableHead>Traveler Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Trip Reference</TableHead>
                    <TableHead>Role</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {allTravelers.map((tr: any, idx: number) => (
                    <TableRow key={`${tr.id}-${idx}`} className="text-xs">
                      <TableCell className="font-bold text-slate-900">{tr.name}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {tr.type}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-slate-600">
                        {tr.phone || tr.email || "—"}
                      </TableCell>
                      <TableCell className="font-semibold text-slate-800">
                        {tr.tripTitle} ({tr.tripNumber})
                      </TableCell>
                      <TableCell>
                        {tr.isPrimary ? (
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            Primary Contact
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">Co-traveler</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        )}

        {/* Tab 7: Communications & Outbound History */}
        {activeTab === "communications" && (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Communication History</h3>
                <p className="text-xs text-slate-500">
                  Automated proposals, reminders, and manual messages sent to {customer.name}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <Button
                  onClick={loadCommunications}
                  variant="outline"
                  size="sm"
                  className="flex-1 sm:flex-initial justify-center text-xs h-8 px-2.5 text-slate-600 gap-1.5 cursor-pointer"
                >
                  <RotateCw className={`h-3 w-3 ${loadingComms ? "animate-spin" : ""}`} />
                  Refresh
                </Button>
                <Button
                  onClick={() => setIsMsgModalOpen(true)}
                  disabled={isReadOnly}
                  size="sm"
                  className="flex-1 sm:flex-initial justify-center bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs h-8 px-3 rounded-lg gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Send className="h-3 w-3" />
                  Send Direct Message
                </Button>
              </div>
            </div>

            {loadingComms ? (
              <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <RotateCw className="h-4 w-4 animate-spin text-indigo-600" />
                Loading communications...
              </div>
            ) : communications.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                No communications dispatched to this customer yet.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="text-xs text-slate-400 font-bold uppercase bg-slate-50/50">
                    <TableHead>Channel & Event</TableHead>
                    <TableHead>Subject / Title</TableHead>
                    <TableHead>Recipient</TableHead>
                    <TableHead>Delivery Status</TableHead>
                    <TableHead>Dispatched At</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {communications.map((comm) => (
                    <TableRow key={comm.id} className="text-xs hover:bg-slate-50/80">
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Badge
                            variant="outline"
                            className={`text-[10px] font-bold ${
                              comm.channel === "WHATSAPP"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : comm.channel === "EMAIL"
                                ? "bg-blue-50 text-blue-700 border-blue-200"
                                : "bg-purple-50 text-purple-700 border-purple-200"
                            }`}
                          >
                            {comm.channel}
                          </Badge>
                          <span className="text-[11px] font-medium text-slate-600">{comm.type}</span>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[240px]">
                        <p className="font-bold text-slate-900 truncate">{comm.title}</p>
                        <p className="text-[11px] text-slate-500 line-clamp-1">{comm.message}</p>
                      </TableCell>
                      <TableCell className="text-slate-600 font-mono text-[11px]">
                        {comm.recipient || "—"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-bold ${
                            comm.status === "DELIVERED" || comm.status === "SENT"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : comm.status === "FAILED"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-slate-100 text-slate-600 border-slate-200"
                          }`}
                        >
                          {comm.status}
                        </Badge>
                        {comm.failureReason && (
                          <p className="text-[10px] text-rose-600 mt-0.5 max-w-[160px] truncate" title={comm.failureReason}>
                            {comm.failureReason}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-slate-500">
                        {new Date(comm.sentAt).toLocaleString([], {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          onClick={() => handleResendMsg(comm.id)}
                          disabled={isReadOnly}
                          variant="ghost"
                          size="sm"
                          className="text-[11px] h-7 text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 font-bold cursor-pointer"
                        >
                          Retry / Resend
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        )}

        {/* ─── SEND DIRECT MESSAGE MODAL ─── */}
        <Dialog open={isMsgModalOpen} onOpenChange={setIsMsgModalOpen}>
          <DialogContent className="bg-white border border-slate-200 rounded-2xl max-w-lg p-6 shadow-xl">
            <form onSubmit={handleSendCustomMessage}>
              <DialogHeader>
                <DialogTitle className="text-slate-900 font-bold text-base flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-emerald-600" />
                  <span>Send Direct WhatsApp Message to {customer.name}</span>
                </DialogTitle>
                <DialogDescription className="text-slate-500 text-xs mt-1">
                  Compose an ad-hoc message to open directly in WhatsApp with the customer.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3.5 mt-4 text-xs">
                <div className="p-3 bg-emerald-50/60 rounded-xl border border-emerald-200/80 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-emerald-600" />
                    <span className="text-xs font-bold text-emerald-950">
                      WhatsApp Click-to-Chat
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-emerald-800 font-bold">
                    {customer.phone || "No phone on file"}
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Subject / Title *</label>
                  <Input
                    value={msgTitle}
                    onChange={(e) => setMsgTitle(e.target.value)}
                    placeholder="e.g. Flight schedule update"
                    className="h-9 bg-slate-50/50 border-slate-200 text-xs font-semibold"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Message Body *</label>
                  <Textarea
                    value={msgBody}
                    onChange={(e) => setMsgBody(e.target.value)}
                    rows={4}
                    placeholder="Enter message content for traveler..."
                    className="bg-slate-50/50 border-slate-200 text-xs"
                    required
                  />
                </div>
              </div>

              <DialogFooter className="mt-6 flex justify-end gap-2.5">
                <DialogClose
                  render={
                    <Button type="button" variant="outline" size="sm" className="bg-white border-slate-200 text-xs font-semibold rounded-xl">
                      Cancel
                    </Button>
                  }
                />
                <Button
                  type="submit"
                  disabled={sendingMsg || isReadOnly || !customer.phone}
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs px-4 rounded-xl gap-1.5 cursor-pointer shadow-xs"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  {sendingMsg ? "Opening..." : "Open in WhatsApp"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* ─── EDIT CUSTOMER MODAL ─── */}
        <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
          <DialogContent className="bg-white border border-slate-200 rounded-2xl w-[calc(100vw-20px)] max-w-lg p-4 sm:p-6 shadow-xl min-w-0 overflow-hidden box-border">
            <form onSubmit={editFormik.handleSubmit} noValidate className="w-full min-w-0">
              <DialogHeader className="min-w-0 pr-6">
                <DialogTitle className="text-slate-900 font-bold text-base flex items-center gap-2 truncate">
                  <Edit2 className="h-4 w-4 text-indigo-600 shrink-0" />
                  <span>Edit Customer Details</span>
                </DialogTitle>
                <DialogDescription className="text-slate-500 text-xs mt-1 truncate">
                  Update primary contact details, address, and client preferences.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 mt-3 text-xs max-h-[60vh] overflow-y-auto pr-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Full Name *</label>
                    <Input
                      {...editFormik.getFieldProps("name")}
                      className={`h-8.5 bg-slate-50/50 border-slate-200 text-xs font-semibold w-full min-w-0 ${getEditFieldError("name") ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                    />
                    {getEditFieldError("name") && (
                      <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                        {getEditFieldError("name")}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Primary Phone *</label>
                    <Input
                      {...editFormik.getFieldProps("phone")}
                      className={`h-8.5 bg-slate-50/50 border-slate-200 text-xs font-semibold w-full min-w-0 ${getEditFieldError("phone") ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                    />
                    {getEditFieldError("phone") && (
                      <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                        {getEditFieldError("phone")}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Alternate Phone</label>
                    <Input
                      {...editFormik.getFieldProps("alternatePhone")}
                      className={`h-8.5 bg-slate-50/50 border-slate-200 text-xs w-full min-w-0 ${getEditFieldError("alternatePhone") ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                    />
                    {getEditFieldError("alternatePhone") && (
                      <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                        {getEditFieldError("alternatePhone")}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Email Address</label>
                    <Input
                      type="email"
                      {...editFormik.getFieldProps("email")}
                      className={`h-8.5 bg-slate-50/50 border-slate-200 text-xs w-full min-w-0 ${getEditFieldError("email") ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                    />
                    {getEditFieldError("email") && (
                      <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                        {getEditFieldError("email")}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Date of Birth</label>
                    <Input
                      type="date"
                      {...editFormik.getFieldProps("dateOfBirth")}
                      className="h-8.5 bg-slate-50/50 border-slate-200 text-xs w-full min-w-0"
                    />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Gender</label>
                    <Select
                      value={editFormik.values.gender || ""}
                      onValueChange={(val) => {
                        editFormik.setFieldValue("gender", val || "");
                        editFormik.setFieldTouched("gender", true);
                      }}
                    >
                      <SelectTrigger className="h-8.5 text-xs bg-slate-50/50 border-slate-200 w-full min-w-0">
                        <SelectValue placeholder="Select gender" />
                      </SelectTrigger>
                      <SelectContent className="bg-white border-slate-200">
                        {GENDER_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Nationality</label>
                    <Input
                      {...editFormik.getFieldProps("nationality")}
                      placeholder="Indian"
                      className="h-8.5 bg-slate-50/50 border-slate-200 text-xs w-full min-w-0"
                    />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">City</label>
                    <Input
                      {...editFormik.getFieldProps("city")}
                      className="h-8.5 bg-slate-50/50 border-slate-200 text-xs w-full min-w-0"
                    />
                  </div>
                </div>

                <div className="space-y-1 min-w-0">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Street Address</label>
                  <Input
                    {...editFormik.getFieldProps("address")}
                    className={`h-8.5 bg-slate-50/50 border-slate-200 text-xs w-full min-w-0 ${getEditFieldError("address") ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                  />
                  {getEditFieldError("address") && (
                    <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                      {getEditFieldError("address")}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">State</label>
                    <Input
                      {...editFormik.getFieldProps("state")}
                      placeholder="Maharashtra"
                      className="h-8.5 bg-slate-50/50 border-slate-200 text-xs w-full min-w-0"
                    />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Country</label>
                    <Input
                      {...editFormik.getFieldProps("country")}
                      placeholder="India"
                      className="h-8.5 bg-slate-50/50 border-slate-200 text-xs w-full min-w-0"
                    />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Postal Code</label>
                    <Input
                      {...editFormik.getFieldProps("postalCode")}
                      placeholder="400050"
                      className={`h-8.5 bg-slate-50/50 border-slate-200 text-xs w-full min-w-0 ${getEditFieldError("postalCode") ? "border-red-500/80" : ""}`}
                    />
                    {getEditFieldError("postalCode") && (
                      <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                        {getEditFieldError("postalCode")}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-1 min-w-0">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Lead / Referral Source</label>
                  <Select
                    value={editFormik.values.source || "Direct"}
                    onValueChange={(val) => {
                      editFormik.setFieldValue("source", val || "");
                      editFormik.setFieldTouched("source", true);
                    }}
                  >
                    <SelectTrigger className="h-8.5 text-xs bg-slate-50/50 border-slate-200 w-full min-w-0">
                      <SelectValue placeholder="Select source" />
                    </SelectTrigger>
                    <SelectContent className="bg-white border-slate-200">
                      <SelectItem value="Direct">Direct / Walk-in</SelectItem>
                      <SelectItem value="WhatsApp">WhatsApp Enquiry</SelectItem>
                      <SelectItem value="Website">Website Form</SelectItem>
                      <SelectItem value="Instagram">Instagram</SelectItem>
                      <SelectItem value="Facebook">Facebook</SelectItem>
                      <SelectItem value="Referral">Client Referral</SelectItem>
                      <SelectItem value="B2B Agent">B2B Travel Partner</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {editDuplicateMatches.length > 0 && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                      <span>Another customer matches this phone or email ({editDuplicateMatches.length})</span>
                    </div>
                    <p className="text-amber-700">
                      Existing match: <strong>{editDuplicateMatches[0].name}</strong> ({editDuplicateMatches[0].phone}). You can still save if this is intentional.
                    </p>
                  </div>
                )}

                <div className="space-y-1 min-w-0">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Client Notes / Preferences</label>
                  <Textarea
                    {...editFormik.getFieldProps("notes")}
                    rows={2}
                    className={`bg-slate-50/50 border-slate-200 text-xs w-full min-w-0 ${getEditFieldError("notes") ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                  />
                  {getEditFieldError("notes") && (
                    <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                      {getEditFieldError("notes")}
                    </p>
                  )}
                </div>

                <div className="space-y-1 min-w-0">
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Internal Agency Remarks</label>
                  <Textarea
                    {...editFormik.getFieldProps("internalNotes")}
                    rows={2}
                    className={`bg-slate-50/50 border-slate-200 text-xs w-full min-w-0 ${getEditFieldError("internalNotes") ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20" : ""}`}
                  />
                  {getEditFieldError("internalNotes") && (
                    <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                      {getEditFieldError("internalNotes")}
                    </p>
                  )}
                </div>
              </div>

              <DialogFooter className="mt-4 flex flex-row items-center justify-end gap-2">
                <DialogClose
                  render={
                    <Button type="button" variant="outline" size="sm" className="flex-1 sm:flex-initial justify-center bg-white border-slate-200 text-xs font-semibold rounded-xl h-8.5">
                      Cancel
                    </Button>
                  }
                />
                <Button
                  type="submit"
                  disabled={editFormik.isSubmitting}
                  size="sm"
                  className="flex-1 sm:flex-initial justify-center bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs px-4 rounded-xl h-8.5 shadow-xs"
                >
                  {editFormik.isSubmitting ? "Saving..." : "Save Changes"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* ─── NO ACTIVE ENQUIRY DIALOG ─── */}
        <Dialog open={isNoEnquiryAlertOpen} onOpenChange={setIsNoEnquiryAlertOpen}>
          <DialogContent className="bg-white border border-slate-200 rounded-2xl max-w-md p-6 shadow-xl">
            <DialogHeader>
              <DialogTitle className="text-slate-900 font-bold text-base flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-500" />
                <span>No Active Enquiry Found</span>
              </DialogTitle>
              <DialogDescription className="text-slate-500 text-xs mt-2 leading-relaxed">
                Interactions must be linked to an active enquiry record. Currently,{" "}
                <span className="font-semibold text-slate-800">{customer.name}</span> has no
                open enquiries (or all existing enquiries are converted/closed).
              </DialogDescription>
            </DialogHeader>

            <div className="p-4 bg-amber-50/60 rounded-xl border border-amber-200/80 my-3 text-xs text-amber-900 leading-relaxed">
              To log customer interactions, notes, or next follow-ups, please create a new enquiry first or navigate to an existing enquiry from the history table.
            </div>

            <DialogFooter className="mt-4 flex flex-col sm:flex-row items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsNoEnquiryAlertOpen(false)}
                className="w-full sm:w-auto text-xs font-semibold rounded-xl"
              >
                Dismiss
              </Button>
              <Link href={`/enquiries/new?customerId=${customer.id}`} className="w-full sm:w-auto">
                <Button
                  type="button"
                  size="sm"
                  disabled={isReadOnly}
                  className="w-full sm:w-auto bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs px-4 rounded-xl gap-1.5 shadow-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create New Enquiry
                </Button>
              </Link>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ─── SELECT ACTIVE ENQUIRY MODAL ─── */}
        <Dialog open={isSelectEnquiryOpen} onOpenChange={setIsSelectEnquiryOpen}>
          <DialogContent className="bg-white border border-slate-200 rounded-2xl max-w-lg p-6 shadow-xl">
            <DialogHeader>
              <DialogTitle className="text-slate-900 font-bold text-base flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-teal-600" />
                <span>Select Target Enquiry</span>
              </DialogTitle>
              <DialogDescription className="text-slate-500 text-xs mt-1">
                {customer.name} has multiple active enquiries. Choose which enquiry to record this interaction against.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2.5 mt-3 max-h-[380px] overflow-y-auto pr-1">
              {activeEnquiries.map((enq: any) => (
                <div
                  key={enq.id}
                  className="p-3.5 rounded-xl border border-slate-200/90 hover:border-teal-300 hover:bg-teal-50/20 transition-all flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-xs text-slate-900 truncate">
                        {enq.destination || "Custom Trip / Enquiry"}
                      </span>
                      <Badge
                        variant="outline"
                        className="text-[10px] font-bold bg-slate-50 text-slate-700 border-slate-200"
                      >
                        {formatEnumLabel(enq.status)}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-slate-500">
                      {enq.startDate && (
                        <span>
                          Travel: {new Date(enq.startDate).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}
                        </span>
                      )}
                      {enq.budget != null && (
                        <span className="font-mono font-semibold text-slate-700">
                          {formatCurrency(enq.budget)}
                        </span>
                      )}
                      {enq.source && (
                        <span>Source: {formatEnumLabel(enq.source)}</span>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={loadingQuickLogId === enq.id || isReadOnly}
                    onClick={() => handleQuickLogForEnquiry(enq)}
                    className="shrink-0 bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs px-3 rounded-lg gap-1.5 shadow-2xs cursor-pointer"
                  >
                    {loadingQuickLogId === enq.id ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Loading...
                      </>
                    ) : (
                      <>
                        <MessageSquare className="h-3 w-3" />
                        Log Here
                      </>
                    )}
                  </Button>
                </div>
              ))}
            </div>

            <DialogFooter className="mt-4 flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsSelectEnquiryOpen(false)}
                className="text-xs font-semibold rounded-xl"
              >
                Cancel
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ─── QUICK LOG INTERACTION MODAL ─── */}
        {quickLogEnquiry && (
          <QuickLogModal
            enquiry={quickLogEnquiry}
            customerId={customer.id}
            isOpen={isQuickLogOpen}
            onClose={() => {
              setIsQuickLogOpen(false);
              setQuickLogEnquiry(null);
            }}
            onSuccess={handleQuickLogSuccess}
            isReadOnly={isReadOnly}
          />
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
      </div>
    </div>
  );
}
