import { invalidateApiCache } from "./request-cache";
import {
  CreatePaymentMilestoneInput,
  GeneratePaymentScheduleInput,
  ReorderPaymentMilestonesInput,
  SyncPaymentScheduleInput,
  UpdatePaymentMilestoneInput,
} from "@/lib/validation/payment-milestone-schema";
import {
CreateProposalItemInput,
ReorderProposalItemsInput,
UpdateProposalItemInput,
} from "@/lib/validation/proposal-item-schema";
import {
CreateQuotationItemInput,
UpdateQuotationItemInput,
} from "@/lib/validation/quotation-item-schema";
import {
AcceptQuotationInput,
CreateQuotationInput,
GenerateTripQuotationInput,
QuotationQueryInput,
RequestChangesInput,
UpdateQuotationInput,
} from "@/lib/validation/quotation-schema";
import {
ProposalItemType,
Quotation,
QuotationItem,
QuotationPaymentMilestone,
QuotationProposalItem,
} from "@prisma/client";
import {
ApiClientError,
PaginatedResponse,
SingleResponse,
} from "./customer-client";

async function handleResponse<T>(res: Response): Promise<T> {
  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    const error = new Error(json.error?.message || "An unexpected error occurred.") as ApiClientError;
    error.code = json.error?.code || (res.status === 401 ? "UNAUTHORIZED" : res.status === 403 ? "FORBIDDEN" : "API_ERROR");
    error.statusCode = res.status;
    error.details = json.error?.details;
    throw error;
  }

  return json;
}

export type QuotationWithRelations = Quotation & {
  agency?: {
    id: string;
    name: string;
    phone: string;
    email: string;
    logo?: string | null;
    address?: string | null;
  } | null;
  customer: {
    id: string;
    name: string;
    phone: string;
    email?: string | null;
  };
  trip: {
    id: string;
    title: string;
    tripNumber: string;
    startDate: Date | string;
    endDate: Date | string;
    status: string;
    travelers: Array<{
      id: string;
      name: string;
      type: string;
    }>;
    tripDestinations?: Array<{
      id: string;
      sequence: number;
      destination: {
        id: string;
        name: string;
        cityArea?: string | null;
        state?: string | null;
        country?: string | null;
      };
    }>;
    itineraryItems: Array<{
      id: string;
      dayNumber: number;
      date?: Date | string | null;
      title: string;
      description?: string | null;
      location?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      sortOrder: number;
    }>;
    tripHotels?: Array<{
      id: string;
      checkIn: Date | string;
      checkOut: Date | string;
      roomType: string;
      mealPlan?: string | null;
      rooms: number;
      notes?: string | null;
      hotel?: {
        id: string;
        name: string;
        city?: string | null;
        category?: string | null;
      } | null;
    }>;
    tripVehicles?: Array<{
      id: string;
      vehicleName: string;
      vehicleType?: string | null;
      startDate?: Date | string | null;
      endDate?: Date | string | null;
      notes?: string | null;
      vehicle?: {
        id: string;
        name: string;
        type: string;
        capacity?: number | null;
      } | null;
    }>;
    tripActivities?: Array<{
      id: string;
      name: string;
      type?: string | null;
      date?: Date | string | null;
      description?: string | null;
      notes?: string | null;
      activity?: {
        id: string;
        name: string;
        location?: string | null;
      } | null;
    }>;
  };
  items: QuotationItem[];
  packageOptions?: Array<{
    id: string;
    agencyId: string;
    quotationId: string;
    packageType: "DELUXE" | "PREMIUM" | "LUXURY";
    title?: string | null;
    description?: string | null;
    sortOrder: number;
    subtotal?: number | string;
    markupAmount?: number | string;
    discountAmount?: number | string;
    taxableAmount?: number | string;
    taxAmount?: number | string;
    cgstAmount?: number | string;
    sgstAmount?: number | string;
    igstAmount?: number | string;
    finalAmount: number | string;
    isAccepted: boolean;
    acceptedAt?: Date | string | null;
    items: QuotationItem[];
  }>;
  proposalItems: QuotationProposalItem[];
  paymentMilestones: QuotationPaymentMilestone[];
  bookings?: Array<{
    id: string;
    bookingNumber: string;
    status: string;
    createdAt: Date | string;
  }>;
  customerResponseHistory?: Array<{
    id: string;
    action: string;
    version: number;
    message: string;
    customerName?: string;
    createdAt: Date | string;
  }>;
};

export interface HotelCostItem {
  id: string;
  hotelId: string;
  hotelName: string;
  roomType: string;
  rooms: number;
  checkIn: Date | string;
  checkOut: Date | string;
  nights: number;
  nightlyRate: number;
  mealPlan?: string | null;
  totalCost: number;
}

export interface VehicleCostItem {
  id: string;
  vehicleId?: string | null;
  vehicleName: string;
  vehicleType: string;
  pricingType: string;
  ratePerKm: number;
  estimatedKm: number;
  totalCost: number;
}

export interface ActivityCostItem {
  id: string;
  activityId?: string | null;
  activityName: string;
  type: string;
  numberOfParticipants: number;
  adultPrice: number;
  childPrice: number;
  totalCost: number;
}

export interface TripCostingResult {
  tripId: string;
  tripTitle: string;
  tripNumber: string;
  customer: {
    id: string;
    name: string;
    phone: string;
    email?: string | null;
  };
  travelersCount: number;
  adultsCount: number;
  childrenCount: number;
  hotels: HotelCostItem[];
  vehicles: VehicleCostItem[];
  activities: ActivityCostItem[];
  hotelsTotal: number;
  vehiclesTotal: number;
  activitiesTotal: number;
  subtotal: number;
}

export interface TripQuotationData {
  costing: TripCostingResult;
  quotations: QuotationWithRelations[];
}

export interface PublicProposalItem {
  id: string;
  type: ProposalItemType;
  title: string;
  description?: string | null;
  sortOrder: number;
}

export interface PublicPaymentMilestone {
  id: string;
  title: string;
  description?: string | null;
  percentage?: number | null;
  dueDate?: string | null;
  sortOrder: number;
}

export interface PublicQuotationPayload {
  id: string;
  quotationNumber: string;
  version: number;
  title: string;
  proposalSubtitle?: string | null;
  status: string;
  currency: string;
  tier: string;
  validUntil?: string | null;
  isExpired: boolean;
  isSuperseded?: boolean;
  latestVersion?: number | null;
  latestShareToken?: string | null;
  finalAmount: number;
  customerMessage?: string | null;
  inclusionsIntro?: string | null;
  exclusionsIntro?: string | null;
  paymentTerms?: string | null;
  cancellationPolicy?: string | null;
  importantNotes?: string | null;
  terms?: string | null;
  privacyPolicy?: string | null;
  customerFeedback?: string | null;
  customerFeedbackAt?: string | null;
  agency: {
    id: string;
    name: string;
    email: string;
    phone: string;
    logo?: string | null;
    address?: string | null;
  };
  customer: {
    name: string;
    email?: string | null;
    phone: string;
  };
  trip: {
    id: string;
    title: string;
    tripNumber: string;
    startDate: string;
    endDate: string;
    travelers: Array<{ id: string; name: string; type: string }>;
    tripDestinations?: Array<{
      id: string;
      sequence: number;
      destination: {
        id: string;
        name: string;
        cityArea?: string | null;
        state?: string | null;
        country?: string | null;
      };
    }>;
    itineraryItems: Array<{
      id: string;
      dayNumber: number;
      date?: string | null;
      title: string;
      description?: string | null;
      location?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      sortOrder: number;
    }>;
    tripHotels?: Array<{
      id: string;
      checkIn: string | Date;
      checkOut: string | Date;
      roomType: string;
      mealPlan?: string | null;
      rooms: number;
      notes?: string | null;
      hotel?: {
        id: string;
        name: string;
        city?: string | null;
        category?: string | null;
      } | null;
    }>;
    tripVehicles?: Array<{
      id: string;
      vehicleName: string;
      vehicleType?: string | null;
      startDate?: string | Date | null;
      endDate?: string | Date | null;
      notes?: string | null;
      vehicle?: {
        id: string;
        name: string;
        type: string;
        capacity?: number | null;
      } | null;
    }>;
    tripActivities?: Array<{
      id: string;
      name: string;
      type?: string | null;
      date?: string | Date | null;
      description?: string | null;
      notes?: string | null;
      activity?: {
        id: string;
        name: string;
        location?: string | null;
      } | null;
    }>;
  };
  items: Array<{
    id: string;
    type: string;
    category?: string | null;
    name: string;
    description?: string | null;
    quantity: number;
    unit?: string | null;
    sortOrder: number;
  }>;
  proposalItems: PublicProposalItem[];
  packageOptions?: Array<{
    id: string;
    packageType: "DELUXE" | "PREMIUM" | "LUXURY";
    title?: string | null;
    description?: string | null;
    sortOrder: number;
    finalAmount: number;
    isAccepted: boolean;
    acceptedAt?: string | null;
    items: Array<{
      id: string;
      type: string;
      category?: string | null;
      name: string;
      description?: string | null;
      quantity: number;
      unit?: string | null;
      sortOrder: number;
    }>;
  }>;
  paymentMilestones: PublicPaymentMilestone[];
  createdAt: string;
}

export const quotationClient = {
  /**
   * List quotations with pagination & filters
   */
  async getQuotations(
    params?: QuotationQueryInput
  ): Promise<PaginatedResponse<QuotationWithRelations>> {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.set("page", String(params.page));
    if (params?.limit) searchParams.set("limit", String(params.limit));
    if (params?.search) searchParams.set("search", params.search);
    if (params?.status) searchParams.set("status", params.status);
    if (params?.customerId) searchParams.set("customerId", params.customerId);
    if (params?.tripId) searchParams.set("tripId", params.tripId);
    if (params?.sortBy) searchParams.set("sortBy", params.sortBy);
    if (params?.sortOrder) searchParams.set("sortOrder", params.sortOrder);

    const queryStr = searchParams.toString();
    const res = await fetch(`/api/quotations${queryStr ? `?${queryStr}` : ""}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    return handleResponse<PaginatedResponse<QuotationWithRelations>>(res);
  },

  /**
   * Get single quotation by ID
   */
  async getQuotation(id: string): Promise<SingleResponse<QuotationWithRelations>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(id)}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    return handleResponse<SingleResponse<QuotationWithRelations>>(res);
  },

  /**
   * Create a manual quotation
   */
  async createQuotation(data: CreateQuotationInput): Promise<SingleResponse<QuotationWithRelations>> {
    const res = await fetch("/api/quotations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<SingleResponse<QuotationWithRelations>>(res);
  },

  /**
   * Update quotation details
   */
  async updateQuotation(id: string, data: UpdateQuotationInput): Promise<SingleResponse<QuotationWithRelations>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    const result = await handleResponse<SingleResponse<QuotationWithRelations>>(res);
    invalidateApiCache(["/api/bookings", "/api/dashboard"]);
    return result;
  },

  /**
   * Soft delete/archive quotation
   */
  async deleteQuotation(id: string): Promise<{ success: boolean; message: string }> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });

    const result = await handleResponse<{ success: boolean; message: string }>(res);
    invalidateApiCache(["/api/bookings", "/api/dashboard"]);
    return result;
  },

  /**
   * Create next version of quotation
   */
  async createQuotationVersion(id: string): Promise<SingleResponse<QuotationWithRelations>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(id)}/version`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });

    return handleResponse<SingleResponse<QuotationWithRelations>>(res);
  },

  // ──────────────────────── LINE ITEMS ─────────────────────────

  /**
   * List line items of quotation
   */
  async getQuotationItems(quotationId: string): Promise<SingleResponse<QuotationItem[]>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/items`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    return handleResponse<SingleResponse<QuotationItem[]>>(res);
  },

  /**
   * Add line item to quotation
   */
  async createQuotationItem(
    quotationId: string,
    data: CreateQuotationItemInput
  ): Promise<SingleResponse<QuotationItem>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<SingleResponse<QuotationItem>>(res);
  },

  /**
   * Update line item in quotation
   */
  async updateQuotationItem(
    quotationId: string,
    itemId: string,
    data: UpdateQuotationItemInput
  ): Promise<SingleResponse<QuotationItem>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/items/${encodeURIComponent(itemId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<SingleResponse<QuotationItem>>(res);
  },

  /**
   * Delete line item in quotation
   */
  async deleteQuotationItem(
    quotationId: string,
    itemId: string
  ): Promise<{ success: boolean; message: string }> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/items/${encodeURIComponent(itemId)}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });

    return handleResponse<{ success: boolean; message: string }>(res);
  },

  // ──────────────────────── PROPOSAL ITEMS (INCLUSIONS / EXCLUSIONS) ─────────────────────────

  /**
   * List proposal items
   */
  async getProposalItems(
    quotationId: string,
    type?: ProposalItemType
  ): Promise<SingleResponse<QuotationProposalItem[]>> {
    const query = type ? `?type=${type}` : "";
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/proposal-items${query}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    return handleResponse<SingleResponse<QuotationProposalItem[]>>(res);
  },

  /**
   * Create proposal item
   */
  async createProposalItem(
    quotationId: string,
    data: CreateProposalItemInput
  ): Promise<SingleResponse<QuotationProposalItem>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/proposal-items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<SingleResponse<QuotationProposalItem>>(res);
  },

  /**
   * Update proposal item
   */
  async updateProposalItem(
    quotationId: string,
    itemId: string,
    data: UpdateProposalItemInput
  ): Promise<SingleResponse<QuotationProposalItem>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/proposal-items/${encodeURIComponent(itemId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<SingleResponse<QuotationProposalItem>>(res);
  },

  /**
   * Delete proposal item
   */
  async deleteProposalItem(
    quotationId: string,
    itemId: string
  ): Promise<SingleResponse<QuotationProposalItem>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/proposal-items/${encodeURIComponent(itemId)}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });

    return handleResponse<SingleResponse<QuotationProposalItem>>(res);
  },

  /**
   * Reorder proposal items
   */
  async reorderProposalItems(
    quotationId: string,
    data: ReorderProposalItemsInput
  ): Promise<{ success: boolean; message: string }> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/proposal-items/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<{ success: boolean; message: string }>(res);
  },

  // ──────────────────────── PAYMENT MILESTONES ─────────────────────────

  /**
   * List payment milestones
   */
  async getPaymentMilestones(
    quotationId: string
  ): Promise<SingleResponse<QuotationPaymentMilestone[]>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/payment-milestones`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    return handleResponse<SingleResponse<QuotationPaymentMilestone[]>>(res);
  },

  /**
   * Create payment milestone
   */
  async createPaymentMilestone(
    quotationId: string,
    data: CreatePaymentMilestoneInput
  ): Promise<SingleResponse<QuotationPaymentMilestone>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/payment-milestones`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<SingleResponse<QuotationPaymentMilestone>>(res);
  },

  /**
   * Update payment milestone
   */
  async updatePaymentMilestone(
    quotationId: string,
    milestoneId: string,
    data: UpdatePaymentMilestoneInput
  ): Promise<SingleResponse<QuotationPaymentMilestone>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/payment-milestones/${encodeURIComponent(milestoneId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<SingleResponse<QuotationPaymentMilestone>>(res);
  },

  /**
   * Delete payment milestone
   */
  async deletePaymentMilestone(
    quotationId: string,
    milestoneId: string
  ): Promise<SingleResponse<QuotationPaymentMilestone>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/payment-milestones/${encodeURIComponent(milestoneId)}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });

    return handleResponse<SingleResponse<QuotationPaymentMilestone>>(res);
  },

  /**
   * Generate default payment schedule
   */
  async generateDefaultPaymentSchedule(
    quotationId: string,
    data?: GeneratePaymentScheduleInput
  ): Promise<SingleResponse<QuotationPaymentMilestone[]>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/payment-milestones/generate-default`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data || {}),
    });

    return handleResponse<SingleResponse<QuotationPaymentMilestone[]>>(res);
  },

  /**
   * Synchronize full payment schedule (terms + milestones) atomically
   */
  async syncPaymentSchedule(
    quotationId: string,
    data: SyncPaymentScheduleInput
  ): Promise<SingleResponse<QuotationWithRelations>> {
    const cleanId = quotationId?.trim();
    if (!cleanId || cleanId === "undefined" || cleanId === "null") {
      throw new Error("Quotation ID is missing. Please save or load the quotation first.");
    }
    const res = await fetch(`/api/quotations/${encodeURIComponent(cleanId)}/payment-milestones`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<SingleResponse<QuotationWithRelations>>(res);
  },

  /**
   * Reorder payment milestones
   */
  async reorderPaymentMilestones(
    quotationId: string,
    milestoneIds: string[]
  ): Promise<SingleResponse<QuotationPaymentMilestone[]>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/payment-milestones/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ milestoneIds }),
    });

    return handleResponse<SingleResponse<QuotationPaymentMilestone[]>>(res);
  },



  // ──────────────────────── TRIP INTEGRATION ─────────────────────────

  /**
   * Get trip's live costing and quotations
   */
  async getTripQuotation(
    tripId: string,
    options?: { includeCosting?: boolean }
  ): Promise<SingleResponse<TripQuotationData>> {
    const query = options?.includeCosting === false ? "?includeCosting=false" : "";
    const res = await fetch(`/api/trips/${encodeURIComponent(tripId)}/quotation${query}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    return handleResponse<SingleResponse<TripQuotationData>>(res);
  },

  /**
   * Generate quotation snapshot from trip
   */
  async generateTripQuotation(
    tripId: string,
    data?: GenerateTripQuotationInput
  ): Promise<SingleResponse<QuotationWithRelations>> {
    const res = await fetch(`/api/trips/${encodeURIComponent(tripId)}/quotation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data || {}),
    });

    return handleResponse<SingleResponse<QuotationWithRelations>>(res);
  },

  // ──────────────────────── PUBLIC SHARE & CUSTOMER ACTIONS ─────────────────────────

  /**
   * Get public sanitized quotation by share token
   */
  async getPublicQuotation(token: string): Promise<SingleResponse<PublicQuotationPayload>> {
    const res = await fetch(`/api/quotations/public/${encodeURIComponent(token)}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    });

    return handleResponse<SingleResponse<PublicQuotationPayload>>(res);
  },

  /**
   * Mark quotation viewed
   */
  async markQuotationViewed(token: string): Promise<{ success: boolean; message: string }> {
    const res = await fetch(`/api/quotations/public/${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    return handleResponse<{ success: boolean; message: string }>(res);
  },

  /**
   * Public Action: Accept Quotation
   */
  async acceptPublicQuotation(
    token: string,
    data?: AcceptQuotationInput
  ): Promise<{ success: boolean; message: string; quotationId: string; finalAmount?: number }> {
    const res = await fetch(`/api/quotations/public/${encodeURIComponent(token)}/accept`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data || {}),
    });

    return handleResponse<{ success: boolean; message: string; quotationId: string; finalAmount?: number }>(res);
  },

  /**
   * Public Action: Request Changes
   */
  async requestChangesPublicQuotation(
    token: string,
    data: RequestChangesInput
  ): Promise<{ success: boolean; message: string; quotationId: string }> {
    const res = await fetch(`/api/quotations/public/${encodeURIComponent(token)}/request-changes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<{ success: boolean; message: string; quotationId: string }>(res);
  },

  /**
   * Get PDF download URL for authenticated agency user
   */
  getPdfUrl(id: string): string {
    return `/api/quotations/${encodeURIComponent(id)}/pdf`;
  },

  /**
   * Get PDF download URL for public customer
   */
  getPublicPdfUrl(token: string): string {
    return `/api/quotations/public/${encodeURIComponent(token)}/pdf`;
  },

  /**
   * Create or update a package option (DELUXE / PREMIUM / LUXURY) inside a quotation
   */
  async upsertPackageOption(
    quotationId: string,
    data: {
      packageType: "DELUXE" | "PREMIUM" | "LUXURY";
      title?: string | null;
      description?: string | null;
      tripHotelIds?: string[];
      tripVehicleIds?: string[];
      tripActivityIds?: string[];
    }
  ): Promise<SingleResponse<QuotationWithRelations>> {
    const res = await fetch(`/api/quotations/${encodeURIComponent(quotationId)}/package-options`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    return handleResponse<SingleResponse<QuotationWithRelations>>(res);
  },

  /**
   * Delete a package option from an editable quotation
   */
  async deletePackageOption(
    quotationId: string,
    optionId: string
  ): Promise<SingleResponse<QuotationWithRelations>> {
    const res = await fetch(
      `/api/quotations/${encodeURIComponent(quotationId)}/package-options/${encodeURIComponent(optionId)}`,
      { method: "DELETE" }
    );

    return handleResponse<SingleResponse<QuotationWithRelations>>(res);
  },
};
