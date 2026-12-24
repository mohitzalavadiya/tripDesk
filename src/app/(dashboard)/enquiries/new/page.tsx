"use client";

import { CustomerCombobox } from "@/components/shared/customer-combobox";
import { DestinationMultiSelect } from "@/components/shared/destination-multi-select";
import { PageHeader } from "@/components/shared/page-header";
import { ReadOnlyBanner } from "@/components/shared/read-only-banner";
import { Button } from "@/components/ui/button";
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
customerClient,
destinationClient,
enquiryClient,
} from "@/lib/api-client";
import { integerYup } from "@/lib/validation-schemas";
import { isValidDecimal,isValidPhoneNumber } from "@/lib/validation/field-validators";
import { Customer,Destination,EnquiryPriority,EnquirySource,EnquiryStatus } from "@prisma/client";
import { useFormik } from "formik";
import {
AlertTriangle,
CheckCircle2,
Loader2,
Mail,
MapPin,
Phone,
Plus,
Settings2,
User,
Users
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import { OwnerRestrictedCard } from "@/components/shared/owner-restricted-card";
import * as React from "react";
import { toast } from "sonner";
import * as Yup from "yup";

const createEnquiryValidationSchema = Yup.object().shape({
  customerMode: Yup.string().oneOf(["existing", "new"]).required(),
  selectedCustomerId: Yup.string().when("customerMode", {
    is: "existing",
    then: (schema) => schema.trim().required("Please select a customer."),
    otherwise: (schema) => schema.notRequired(),
  }),
  newCustomerName: Yup.string().when("customerMode", {
    is: "new",
    then: (schema) =>
      schema
        .trim()
        .required("Customer name is required.")
        .max(120, "Customer name must be at most 120 characters."),
    otherwise: (schema) => schema.notRequired(),
  }),
  newCustomerPhone: Yup.string().when("customerMode", {
    is: "new",
    then: (schema) =>
      schema
        .trim()
        .required("Customer phone number is required.")
        .test("phone-valid", "Phone number must contain 7-15 digits and no letters", (val) =>
          isValidPhoneNumber(val)
        ),
    otherwise: (schema) => schema.notRequired(),
  }),
  newCustomerEmail: Yup.string()
    .trim()
    .email("Please provide a valid email address.")
    .max(120, "Email must be at most 120 characters."),
  title: Yup.string().trim().max(200, "Trip name cannot exceed 200 characters."),
  destination: Yup.string()
    .trim()
    .max(200, "Destination cannot exceed 200 characters."),
  destinationIds: Yup.array()
    .of(Yup.string().required())
    .min(1, "Please select at least one destination.")
    .required("Please select at least one destination."),
  origin: Yup.string().trim().max(200, "Origin cannot exceed 200 characters."),
  startDate: Yup.string(),
  endDate: Yup.string().test(
    "end-date-after-start",
    "End date cannot be before start date.",
    function (value) {
      const { startDate } = this.parent;
      if (!startDate || !value) return true;
      const start = new Date(startDate);
      const end = new Date(value);
      if (isNaN(start.getTime()) || isNaN(end.getTime())) return true;
      return end >= start;
    }
  ),
  adults: integerYup({ min: 1, required: true, label: "Adults count" }),
  children: integerYup({ min: 0, required: false, label: "Children count" }).default(0),
  infants: integerYup({ min: 0, required: false, label: "Infants count" }).default(0),
  budget: Yup.string().test(
    "valid-budget",
    "Budget must be a valid positive number.",
    (val) => {
      if (!val || val.trim() === "") return true;
      return isValidDecimal(val, { min: 0.01 });
    }
  ),
  budgetType: Yup.string().oneOf(["total", "per_person"]),
  hotelCategory: Yup.string().max(100),
  mealPlan: Yup.string().max(100),
  vehiclePreference: Yup.string().max(100),
  specialRequirements: Yup.string()
    .trim()
    .max(5000, "Special requirements cannot exceed 5000 characters."),
  notes: Yup.string().trim().max(5000, "Notes cannot exceed 5000 characters."),
  internalNotes: Yup.string()
    .trim()
    .max(5000, "Internal notes cannot exceed 5000 characters."),
  followupDate: Yup.string(),
});

export default function NewEnquiryPage() {
  const { isAgencyStaff: __isStaffGuard, hasStaffPermission: __hasStaffPermGuard } = useAuth();
  if (__isStaffGuard && !__hasStaffPermGuard("ENQUIRIES", "create")) {
    return (
      <div className="max-w-7xl mx-auto p-4 sm:p-6">
        <OwnerRestrictedCard
          featureName="Enquiry Creation"
          badgeText="Access Restricted"
          description="You do not have permission to create enquiries. Please contact your Agency Owner to request access."
        />
      </div>
    );
  }
  return <NewEnquiryPageInner />;
}

function NewEnquiryPageInner() {

  return (
    <React.Suspense
      fallback={
        <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-8 bg-slate-50/50">
          <Loader2 className="h-8 w-8 animate-spin text-indigo-600 mb-2" />
          <span className="text-xs text-slate-500 font-semibold">Loading enquiry workspace...</span>
        </div>
      }
    >
      <NewEnquiryForm />
    </React.Suspense>
  );
}

function NewEnquiryForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedCustomerId = searchParams.get("customerId")?.trim() || "";

  // Data states
  const [customers, setCustomers] = React.useState<Customer[]>([]);
  const [loadingCustomers, setLoadingCustomers] = React.useState(true);
  const [destinations, setDestinations] = React.useState<Destination[]>([]);
  const [loadingDestinations, setLoadingDestinations] = React.useState(true);
  const [isReadOnly, setIsReadOnly] = React.useState(false);
  const preselectedCustomerRef = React.useRef<Customer | null>(null);
  const hasTypedSearchRef = React.useRef(false);

  // Duplicate Enquiry & Customer Detection State
  const [duplicateEnquiries, setDuplicateEnquiries] = React.useState<any[]>([]);
  const [duplicateCustomers, setDuplicateCustomers] = React.useState<Customer[]>([]);
  const [checkingDuplicates, setCheckingDuplicates] = React.useState(false);
  const [customerSearch, setCustomerSearch] = React.useState("");
  const [searchingCustomers, setSearchingCustomers] = React.useState(false);
  const [selectedCustomerObj, setSelectedCustomerObj] = React.useState<Customer | null>(null);

  const formik = useFormik({
    initialValues: {
      customerMode: "existing" as "existing" | "new",
      selectedCustomerId: "",
      newCustomerName: "",
      newCustomerPhone: "",
      newCustomerEmail: "",
      title: "",
      destination: "",
      destinationIds: [] as string[],
      origin: "",
      startDate: "",
      endDate: "",
      adults: 2,
      children: 0,
      infants: 0,
      hotelCategory: "3 Star",
      mealPlan: "MAP (Breakfast + Dinner)",
      vehiclePreference: "Sedan (Dzire/Etios)",
      transportRequired: true,
      budget: "",
      budgetType: "total" as "total" | "per_person",
      source: EnquirySource.WHATSAPP,
      priority: EnquiryPriority.MEDIUM,
      status: EnquiryStatus.NEW,
      specialRequirements: "",
      notes: "",
      internalNotes: "",
      followupDate: "",
    },
    validationSchema: createEnquiryValidationSchema,
    onSubmit: async (values, { setSubmitting }) => {
      if (isReadOnly) {
        toast.error("Subscription expired. Read-only mode is active.");
        return;
      }

      try {
        setSubmitting(true);
        let customerId = values.selectedCustomerId;

        // 1. If new customer mode, safely resolve or create customer via real API
        if (values.customerMode === "new") {
          const custRes = await customerClient.resolveOrCreateCustomer({
            name: values.newCustomerName.trim(),
            phone: values.newCustomerPhone.trim(),
            email: values.newCustomerEmail.trim() || undefined,
          });

          if (custRes.success && custRes.data) {
            customerId = custRes.data.customer.id;
            if (custRes.data.isExisting) {
              toast.info(
                `Reusing existing customer record for "${custRes.data.customer.name}" (${custRes.data.customer.phone}).`
              );
            } else {
              toast.success("New customer profile created.");
            }
          } else {
            throw new Error("Failed to create or resolve customer profile.");
          }
        }

        if (!customerId) {
          toast.error("Please select or create a customer.");
          return;
        }

        // 2. Create Enquiry
        const res = await enquiryClient.createEnquiry({
          customerId,
          title: values.title.trim() || undefined,
          destination: values.destination.trim() || undefined,
          destinationIds: values.destinationIds,
          origin: values.origin.trim() || undefined,
          startDate: values.startDate ? new Date(values.startDate) : undefined,
          endDate: values.endDate ? new Date(values.endDate) : undefined,
          adults: values.adults,
          children: values.children,
          infants: values.infants,
          budget: values.budget ? Number(values.budget) : undefined,
          budgetType: values.budgetType,
          hotelCategory: values.hotelCategory !== "Not decided" ? values.hotelCategory : undefined,
          mealPlan: values.mealPlan !== "Not decided" ? values.mealPlan : undefined,
          vehiclePreference: values.vehiclePreference !== "Not decided" ? values.vehiclePreference : undefined,
          transportRequired: values.transportRequired,
          source: values.source,
          priority: values.priority,
          status: values.status,
          specialRequirements: values.specialRequirements.trim() || undefined,
          notes: values.notes.trim() || undefined,
          internalNotes: values.internalNotes.trim() || undefined,
          nextFollowUpAt: values.followupDate ? new Date(values.followupDate) : undefined,
        });

        if (res.success && res.data) {
          toast.success(`Enquiry ${res.data.enquiryNumber} captured successfully!`);
          router.push(`/enquiries/${res.data.id}`);
        }
      } catch (err: any) {
        if (err?.code === "READ_ONLY_ACCESS" || err?.statusCode === 403) {
          setIsReadOnly(true);
        }
        toast.error(err?.message || "Failed to create enquiry.");
      } finally {
        setSubmitting(false);
      }
    },
  });

  const getFieldError = (field: keyof typeof formik.values) => {
    return formik.touched[field] && formik.errors[field] ? (formik.errors[field] as string) : null;
  };

  // Load real customers from PostgreSQL API (respecting ?customerId= query parameter)
  React.useEffect(() => {
    async function loadCustomers() {
      try {
        setLoadingCustomers(true);
        const [listRes, preselectedRes] = await Promise.all([
          customerClient.getCustomers({ limit: 100 }),
          preselectedCustomerId
            ? customerClient.getCustomer(preselectedCustomerId).catch(() => null)
            : Promise.resolve(null),
        ]);

        let list = listRes.success && listRes.data ? listRes.data : [];

        if (preselectedCustomerId) {
          if (preselectedRes?.success && preselectedRes.data) {
            const target = preselectedRes.data as unknown as Customer;
            preselectedCustomerRef.current = target;
            setSelectedCustomerObj(target);
            if (!list.some((c) => c.id === target.id)) {
              list = [target, ...list];
            }
            formik.setFieldValue("customerMode", "existing");
            formik.setFieldValue("selectedCustomerId", target.id);
          } else {
            toast.warning("Requested customer was not found or is not accessible. Showing default directory.");
          }
        }

        setCustomers(list);
      } catch (err: any) {
        if (err?.code === "READ_ONLY_ACCESS" || err?.statusCode === 403) {
          setIsReadOnly(true);
        }
      } finally {
        setLoadingCustomers(false);
      }
    }
    loadCustomers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectedCustomerId]);

  // Load active agency destinations for dropdown (matches Trip creation)
  React.useEffect(() => {
    async function loadDestinations() {
      try {
        setLoadingDestinations(true);
        const destRes = await destinationClient.getDestinations({ limit: 200, status: "ACTIVE" });
        if (destRes.success && destRes.data) {
          setDestinations(destRes.data);
        }
      } catch {
        // Non-blocking fallback
      } finally {
        setLoadingDestinations(false);
      }
    }
    loadDestinations();
  }, []);

  // Debounced search for customers beyond first 100 (also resets when search is cleared)
  React.useEffect(() => {
    const trimmed = customerSearch.trim();
    if (!trimmed) {
      if (!hasTypedSearchRef.current) return;
      const timer = setTimeout(async () => {
        try {
          setSearchingCustomers(true);
          const res = await customerClient.getCustomers({ limit: 100 });
          if (res.success && res.data) {
            let list = res.data;
            if (
              preselectedCustomerRef.current &&
              !list.some((c) => c.id === preselectedCustomerRef.current!.id)
            ) {
              list = [preselectedCustomerRef.current, ...list];
            }
            setCustomers(list);
          }
        } catch {
          // Silent catch
        } finally {
          setSearchingCustomers(false);
        }
      }, 200);
      return () => clearTimeout(timer);
    }

    hasTypedSearchRef.current = true;
    const timer = setTimeout(async () => {
      try {
        setSearchingCustomers(true);
        const res = await customerClient.getCustomers({ search: trimmed, limit: 50 });
        if (res.success && res.data) {
          setCustomers(res.data);
        }
      } catch {
        // Silent catch for live search
      } finally {
        setSearchingCustomers(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [customerSearch]);

  // Debounced Duplicate Lead Detection
  React.useEffect(() => {
    const customerId = formik.values.selectedCustomerId;
    const mode = formik.values.customerMode;
    const destination = formik.values.destination.trim();
    const startDate = formik.values.startDate;
    const endDate = formik.values.endDate;

    if (!customerId || mode === "new") {
      setDuplicateEnquiries([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setCheckingDuplicates(true);
        const res = await enquiryClient.checkDuplicate({
          customerId,
          destination: destination || undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        });

        if (res.success && res.data) {
          const matches =
            res.data.duplicates && res.data.duplicates.length > 0
              ? res.data.duplicates
              : res.data.duplicate
              ? [res.data.duplicate]
              : [];
          setDuplicateEnquiries(matches);
        } else {
          setDuplicateEnquiries([]);
        }
      } catch {
        // Silently ignore duplicate check errors
      } finally {
        setCheckingDuplicates(false);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [
    formik.values.selectedCustomerId,
    formik.values.customerMode,
    formik.values.destination,
    formik.values.startDate,
    formik.values.endDate,
  ]);

  // Debounced Duplicate Customer Detection in Quick Add Customer mode
  React.useEffect(() => {
    if (formik.values.customerMode !== "new") {
      setDuplicateCustomers([]);
      return;
    }
    const phone = formik.values.newCustomerPhone.trim();
    const email = formik.values.newCustomerEmail.trim();
    if (phone.length < 6 && email.length < 4) {
      setDuplicateCustomers([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await customerClient.checkDuplicate({
          phone: phone.length >= 6 ? phone : undefined,
          email: email.length >= 4 ? email : undefined,
        });
        if (res.success && res.data) {
          setDuplicateCustomers(res.data.duplicates || []);
        }
      } catch {
        // Non-blocking warning
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [formik.values.customerMode, formik.values.newCustomerPhone, formik.values.newCustomerEmail]);

  // Duration Helper
  const durationString = React.useMemo(() => {
    if (!formik.values.startDate || !formik.values.endDate) return "";
    const start = new Date(formik.values.startDate);
    const end = new Date(formik.values.endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return "";
    const diffTime = end.getTime() - start.getTime();
    if (diffTime < 0) return "End date must be after start date";
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    if (diffDays === 0) return "Same Day Trip";
    return `${diffDays} Nights / ${diffDays + 1} Days`;
  }, [formik.values.startDate, formik.values.endDate]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100/50 pb-12">
      <div className="max-w-[1550px] mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-4 space-y-4">
        {isReadOnly && <ReadOnlyBanner moduleName="Enquiries & Leads CRM" />}

        <PageHeader
          title="Create New Enquiry"
          description="Capture customer travel preferences, dates, passenger counts, budget, and follow-up schedules."
          breadcrumbs={[
            { label: "Enquiries", href: "/enquiries" },
            { label: "New Enquiry" },
          ]}
        />

        <div className="w-full">
          <form onSubmit={formik.handleSubmit} noValidate className="space-y-4">
            {/* 1. Customer Selection Card */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
                <div className="space-y-0.5">
                  <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                    <User className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span>Customer Information</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Link an existing client from your directory or create a new customer profile inline.
                  </p>
                </div>

                <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-xs self-start sm:self-center">
                  <button
                    type="button"
                    onClick={() => {
                      formik.setFieldValue("customerMode", "existing");
                    }}
                    className={`px-3 py-1 rounded-lg font-semibold text-xs transition-all cursor-pointer ${
                      formik.values.customerMode === "existing"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-500 hover:text-slate-900"
                    }`}
                  >
                    Existing Customer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      formik.setFieldValue("customerMode", "new");
                      setDuplicateEnquiries([]);
                    }}
                    className={`px-3 py-1 rounded-lg font-semibold text-xs transition-all cursor-pointer whitespace-nowrap ${
                      formik.values.customerMode === "new"
                        ? "bg-white text-indigo-700 shadow-2xs"
                        : "text-slate-500 hover:text-slate-900"
                    }`}
                  >
                    + Quick Add Customer
                  </button>
                </div>
              </div>

              {formik.values.customerMode === "existing" ? (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    {/* Left: Unified Searchable Customer Combobox */}
                    <div className="lg:col-span-7 space-y-1.5">
                      <label className="font-bold text-slate-700 block">
                        Select Customer *
                      </label>
                      <CustomerCombobox
                        customers={customers}
                        value={formik.values.selectedCustomerId}
                        searchQuery={customerSearch}
                        onSearchChange={setCustomerSearch}
                        loading={loadingCustomers}
                        searching={searchingCustomers}
                        error={getFieldError("selectedCustomerId")}
                        onSelect={(customer) => {
                          setSelectedCustomerObj(customer);
                          formik.setFieldValue("selectedCustomerId", customer.id, true);
                          formik.setFieldTouched("selectedCustomerId", true, false);
                        }}
                        onClear={() => {
                          setSelectedCustomerObj(null);
                          formik.setFieldValue("selectedCustomerId", "", true);
                          formik.setFieldTouched("selectedCustomerId", true, false);
                          setDuplicateEnquiries([]);
                        }}
                        onQuickAdd={(prefill) => {
                          formik.setFieldValue("customerMode", "new");
                          setDuplicateEnquiries([]);
                          if (prefill) {
                            if (/^[+\d\s()-]{5,}$/.test(prefill)) {
                              formik.setFieldValue("newCustomerPhone", prefill);
                            } else if (prefill.includes("@")) {
                              formik.setFieldValue("newCustomerEmail", prefill);
                            } else {
                              formik.setFieldValue("newCustomerName", prefill);
                            }
                          }
                        }}
                      />
                    </div>

                    {/* Right: Selected Customer Preview Card */}
                    <div className="lg:col-span-5">
                      {selectedCustomerObj && formik.values.selectedCustomerId ? (
                        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 px-3.5 py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                              <span className="font-bold text-slate-900 truncate">
                                {selectedCustomerObj.name}
                              </span>
                              {selectedCustomerObj.customerNumber && (
                                <span className="text-[10px] font-mono font-semibold text-indigo-700 bg-white px-1.5 py-0.2 rounded border border-indigo-200/70 shrink-0">
                                  {selectedCustomerObj.customerNumber}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                              {selectedCustomerObj.phone && (
                                <span className="inline-flex items-center gap-1 font-medium">
                                  <Phone className="h-3 w-3 text-slate-400" />
                                  {selectedCustomerObj.phone}
                                </span>
                              )}
                              {selectedCustomerObj.email && (
                                <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                                  <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                                  <span className="truncate">{selectedCustomerObj.email}</span>
                                </span>
                              )}
                              {selectedCustomerObj.city && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3 w-3 text-slate-400" />
                                  {selectedCustomerObj.city}
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomerObj(null);
                              formik.setFieldValue("selectedCustomerId", "");
                              setDuplicateEnquiries([]);
                            }}
                            className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 hover:underline shrink-0 cursor-pointer"
                          >
                            Change
                          </button>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-[11px] text-slate-500 flex items-center justify-between gap-2 lg:mt-5">
                          <span>
                            No customer selected yet. Search by name, phone, or email, or{" "}
                            <button
                              type="button"
                              onClick={() => {
                                formik.setFieldValue("customerMode", "new");
                                setDuplicateEnquiries([]);
                              }}
                              className="font-semibold text-indigo-600 hover:underline cursor-pointer"
                            >
                              create a new customer
                            </button>
                            .
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* DUPLICATE WARNING BANNER */}
                  {duplicateEnquiries.length > 0 && (
                    <div className="mt-2 p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-xs space-y-1.5">
                      <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                        <AlertTriangle className="h-4 w-4 text-amber-600 flex-shrink-0" />
                        <span>Existing Active Enquiries Detected ({duplicateEnquiries.length})</span>
                      </div>
                      <p className="text-[11px] text-amber-700">
                        This customer already has active inquiries. You can proceed with a new trip request or update an existing lead:
                      </p>
                      <div className="space-y-1 pt-1">
                        {duplicateEnquiries.map((dup) => (
                          <div
                            key={dup.id}
                            className="flex items-center justify-between bg-white/80 p-2 rounded border border-amber-100 text-[11px]"
                          >
                            <div>
                              <strong className="text-slate-800">{dup.enquiryNumber}</strong> •{" "}
                              <span className="text-slate-600">{dup.destination}</span>{" "}
                              <span className="text-slate-400">({dup.status})</span>
                            </div>
                            <a
                              href={`/enquiries/${dup.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-indigo-600 hover:text-indigo-800 font-medium underline"
                            >
                              View Lead ↗
                            </a>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-700">Full Name *</label>
                        <Input
                          {...formik.getFieldProps("newCustomerName")}
                          placeholder="e.g. Ananya Sharma"
                          className={`h-9 bg-slate-50/50 border-slate-200 text-xs ${
                            getFieldError("newCustomerName")
                              ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                              : ""
                          }`}
                        />
                        {getFieldError("newCustomerName") && (
                          <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                            {getFieldError("newCustomerName")}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-700">Phone Number *</label>
                        <Input
                          {...formik.getFieldProps("newCustomerPhone")}
                          placeholder="+91 98765 43210"
                          className={`h-9 bg-slate-50/50 border-slate-200 text-xs ${
                            getFieldError("newCustomerPhone")
                              ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                              : ""
                          }`}
                        />
                        {getFieldError("newCustomerPhone") && (
                          <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                            {getFieldError("newCustomerPhone")}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-700">Email Address (Optional)</label>
                        <Input
                          type="email"
                          {...formik.getFieldProps("newCustomerEmail")}
                          placeholder="ananya@example.com"
                          className={`h-9 bg-slate-50/50 border-slate-200 text-xs ${
                            getFieldError("newCustomerEmail")
                              ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                              : ""
                          }`}
                        />
                        {getFieldError("newCustomerEmail") && (
                          <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                            {getFieldError("newCustomerEmail")}
                          </p>
                        )}
                      </div>
                    </div>

                    {duplicateCustomers.length > 0 && (
                      <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-xs space-y-1.5">
                        <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                          <span>Existing Customer Match Detected ({duplicateCustomers.length})</span>
                        </div>
                        <p className="text-[11px] text-amber-700">
                          A customer with matching phone or email already exists. Select them below or continue submitting to reuse their profile:
                        </p>
                        <div className="space-y-1">
                          {duplicateCustomers.slice(0, 3).map((dupCust) => (
                            <div
                              key={dupCust.id}
                              className="flex flex-wrap items-center justify-between gap-2 bg-white/90 p-2 rounded border border-amber-100 text-[11px]"
                            >
                              <div>
                                <strong className="text-slate-800">{dupCust.name}</strong> • {dupCust.phone}
                                {dupCust.email ? ` • ${dupCust.email}` : ""}
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  if (!customers.some((c) => c.id === dupCust.id)) {
                                    setCustomers((prev) => [dupCust, ...prev]);
                                  }
                                  setSelectedCustomerObj(dupCust);
                                  formik.setFieldValue("customerMode", "existing");
                                  formik.setFieldValue("selectedCustomerId", dupCust.id);
                                }}
                                className="h-6 px-2 text-[11px] border-amber-300 text-amber-900 hover:bg-amber-100 cursor-pointer"
                              >
                                Use Existing Customer
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
              )}
            </div>

            {/* 2 & 3. Travel Details + Passengers & Budget Side-by-Side on Wide Screens */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
              {/* 2. Destination & Dates Card */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs space-y-3.5 h-full">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Travel Details & Dates</span>
                  </h3>
                  {durationString && (
                    <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full">
                      {durationString}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Trip Name</label>
                    <Input
                      {...formik.getFieldProps("title")}
                      placeholder="e.g. Kerala Honeymoon, Bali Family Tour..."
                      className={`h-9.5 bg-slate-50/50 border-slate-200 text-xs font-semibold ${
                        getFieldError("title")
                          ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                          : ""
                      }`}
                    />
                    {getFieldError("title") && (
                      <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                        {getFieldError("title")}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Departure City / Origin</label>
                    <Input
                      {...formik.getFieldProps("origin")}
                      placeholder="e.g. Mumbai, Delhi, Ahmedabad..."
                      className="h-9.5 bg-slate-50/50 border-slate-200 text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-bold text-slate-700">Destination *</label>
                    {!loadingDestinations && destinations.length === 0 && (
                      <Link
                        href="/destinations"
                        className="text-[11px] font-semibold text-indigo-600 hover:underline"
                      >
                        + Add destinations in Master Data
                      </Link>
                    )}
                  </div>
                  <DestinationMultiSelect
                    value={formik.values.destinationIds}
                    onChange={(ids) => {
                      formik.setFieldValue("destinationIds", ids);
                      formik.setFieldTouched("destinationIds", true, false);
                      const names = ids
                        .map((id) => destinations.find((d) => d.id === id)?.name)
                        .filter((name): name is string => Boolean(name));
                      formik.setFieldValue("destination", names.join(", "));
                      formik.setFieldTouched("destination", true, false);
                    }}
                    destinations={destinations}
                    placeholder={
                      loadingDestinations ? "Loading destinations..." : "Select destinations..."
                    }
                    disabled={isReadOnly || loadingDestinations}
                    error={
                      getFieldError("destinationIds") || getFieldError("destination") || undefined
                    }
                  />
                  {(getFieldError("destinationIds") || getFieldError("destination")) && (
                    <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                      {getFieldError("destinationIds") || getFieldError("destination")}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Tentative Start Date</label>
                    <Input
                      type="date"
                      {...formik.getFieldProps("startDate")}
                      className="h-9.5 bg-slate-50/50 border-slate-200 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Tentative End Date</label>
                    <Input
                      type="date"
                      {...formik.getFieldProps("endDate")}
                      className={`h-9.5 bg-slate-50/50 border-slate-200 text-xs ${
                        getFieldError("endDate")
                          ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                          : ""
                      }`}
                    />
                    {getFieldError("endDate") && (
                      <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                        {getFieldError("endDate")}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* 3. Passengers & Budget Card */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs space-y-3.5 h-full">
                <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-3 flex items-center gap-2">
                  <Users className="h-4 w-4 text-purple-600 shrink-0" />
                  <span>Passenger Count & Commercial Budget</span>
                </h3>

                <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2 sm:gap-3 text-xs min-w-0">
                  <div className="space-y-1 min-w-0">
                    <label className="font-bold text-slate-700 text-[10px] sm:text-xs block truncate" title="Adults (12+ yrs) *">Adults (12+ y)*</label>
                    <Input
                      type="number"
                      min={1}
                      name="adults"
                      value={formik.values.adults}
                      onChange={(e) => formik.setFieldValue("adults", e.target.value)}
                      onBlur={formik.handleBlur}
                      className={`h-9 px-2 sm:px-3 bg-slate-50/50 border-slate-200 text-xs font-bold w-full min-w-0 ${
                        getFieldError("adults")
                          ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                          : ""
                      }`}
                    />
                    {getFieldError("adults") && (
                      <p className="text-[10px] text-red-500 font-semibold mt-0.5 truncate">
                        {getFieldError("adults")}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label className="font-bold text-slate-700 text-[10px] sm:text-xs block truncate" title="Children (2-11 yrs)">Children (2-11y)</label>
                    <Input
                      type="number"
                      min={0}
                      name="children"
                      value={formik.values.children}
                      onChange={(e) => formik.setFieldValue("children", e.target.value)}
                      onBlur={formik.handleBlur}
                      className="h-9 px-2 sm:px-3 bg-slate-50/50 border-slate-200 text-xs font-bold w-full min-w-0"
                    />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <label className="font-bold text-slate-700 text-[10px] sm:text-xs block truncate" title="Infants (0-2 yrs)">Infants (0-2y)</label>
                    <Input
                      type="number"
                      min={0}
                      name="infants"
                      value={formik.values.infants}
                      onChange={(e) => formik.setFieldValue("infants", e.target.value)}
                      onBlur={formik.handleBlur}
                      className="h-9 px-2 sm:px-3 bg-slate-50/50 border-slate-200 text-xs font-bold w-full min-w-0"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs pt-0.5">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Estimated Budget (₹)</label>
                    <Input
                      type="number"
                      min={0}
                      {...formik.getFieldProps("budget")}
                      placeholder="e.g. 75000"
                      className="h-9.5 bg-slate-50/50 border-slate-200 text-xs font-bold text-emerald-700"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Budget Structure</label>
                    <Select
                      value={formik.values.budgetType}
                      onValueChange={(val) => {
                        formik.setFieldValue("budgetType", val as "total" | "per_person");
                        formik.setFieldTouched("budgetType", true);
                      }}
                    >
                      <SelectTrigger className="h-9.5 text-xs bg-slate-50/50 border-slate-200">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-white border-slate-200">
                        <SelectItem value="total">Total Package Budget</SelectItem>
                        <SelectItem value="per_person">Per Person Budget</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. Preferences & Requirements Card */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs space-y-4">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-3 flex items-center gap-2">
                <Settings2 className="h-4 w-4 text-amber-600 shrink-0" />
                <span>Package Preferences & Lead Source</span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Hotel Category</label>
                  <Select
                    value={formik.values.hotelCategory}
                    onValueChange={(val) => {
                      if (val) {
                        formik.setFieldValue("hotelCategory", val);
                        formik.setFieldTouched("hotelCategory", true);
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50/50 border-slate-200">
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
                    value={formik.values.mealPlan}
                    onValueChange={(val) => {
                      if (val) {
                        formik.setFieldValue("mealPlan", val);
                        formik.setFieldTouched("mealPlan", true);
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50/50 border-slate-200">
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
                    value={formik.values.vehiclePreference}
                    onValueChange={(val) => {
                      if (val) {
                        formik.setFieldValue("vehiclePreference", val);
                        formik.setFieldTouched("vehiclePreference", true);
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50/50 border-slate-200">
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Lead Source</label>
                  <Select
                    value={formik.values.source}
                    onValueChange={(val) => {
                      if (val) {
                        formik.setFieldValue("source", val as EnquirySource);
                        formik.setFieldTouched("source", true);
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50/50 border-slate-200">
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
                    value={formik.values.priority}
                    onValueChange={(val) => {
                      if (val) {
                        formik.setFieldValue("priority", val as EnquiryPriority);
                        formik.setFieldTouched("priority", true);
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs bg-slate-50/50 border-slate-200">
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

                <div className="space-y-1">
                  <label className="font-bold text-slate-700">First Follow-up Date</label>
                  <Input
                    type="date"
                    {...formik.getFieldProps("followupDate")}
                    className="h-9 bg-slate-50/50 border-slate-200 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* 5. Notes & Special Remarks Card */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-xs space-y-4">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-3">
                Special Requirements & Notes
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1 sm:col-span-2">
                  <label className="font-bold text-slate-700">Customer Brief / Enquiry Notes</label>
                  <Textarea
                    {...formik.getFieldProps("notes")}
                    placeholder="Summary of client conversation, trip vision, or requested inclusions..."
                    rows={2}
                    className={`bg-slate-50/50 border-slate-200 text-xs ${
                      getFieldError("notes")
                        ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                        : ""
                    }`}
                  />
                  {getFieldError("notes") && (
                    <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                      {getFieldError("notes")}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Special Requirements</label>
                  <Textarea
                    {...formik.getFieldProps("specialRequirements")}
                    placeholder="e.g. Honeymoon inclusions, candle light dinner, wheelchair access..."
                    rows={3}
                    className={`bg-slate-50/50 border-slate-200 text-xs ${
                      getFieldError("specialRequirements")
                        ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                        : ""
                    }`}
                  />
                  {getFieldError("specialRequirements") && (
                    <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                      {getFieldError("specialRequirements")}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Internal Agency Remarks</label>
                  <Textarea
                    {...formik.getFieldProps("internalNotes")}
                    placeholder="Private staff instructions or operational requirements..."
                    rows={3}
                    className={`bg-slate-50/50 border-slate-200 text-xs ${
                      getFieldError("internalNotes")
                        ? "border-red-500/80 focus:border-red-500 focus:ring-red-500/20"
                        : ""
                    }`}
                  />
                  {getFieldError("internalNotes") && (
                    <p className="text-[11px] text-red-500 font-semibold mt-0.5">
                      {getFieldError("internalNotes")}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Form Actions */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push("/enquiries")}
                className="bg-white hover:bg-slate-50 border-slate-200 text-xs font-semibold h-10 px-5 cursor-pointer w-full sm:w-auto justify-center"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={formik.isSubmitting || isReadOnly}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs h-10 px-6 cursor-pointer shadow-xs disabled:opacity-50 flex items-center justify-center gap-1.5 w-full sm:w-auto"
              >
                {formik.isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Capturing Enquiry...
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    Save & Create Enquiry
                  </>
                )}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
