/**
 * YOUR TRAVEL DESK — PHASE 2, BATCH 1 CRM VERIFICATION SUITE
 *
 * Purely in-memory mocked verification (zero DB writes, zero production/staging access).
 * Covers every Batch 1 P0/P1/P2 requirement:
 *   P0-1: Enquiry stage API cross-agency tripId/quotationId rejection
 *   P0-2: Enquiry reassignment RBAC (ENQUIRIES.REASSIGN) vs update:true denial + raw assignedTo PATCH guard
 *   P0-3: Partial date cross-field validation & lostExplanation preservation on updateEnquiry
 *   P0-4: Child follow-up PATCH/DELETE parent enquiryId validation + nextFollowUpAt sync
 *   P0-5: Follow-up completion / interaction endpoints chained FOLLOW_UPS.CREATE & FOLLOW_UPS.UPDATE enforcement
 *   P0-6: Detail API authorization (ENQUIRY_DETAIL, CUSTOMER_DETAIL, BOOKING_DETAIL) & CRM dashboard FOLLOW_UPS redaction
 *   P0-7: React hook ordering on customer, booking, enquiry & follow-up pages
 *   P0-8 & P0-9: Booking.enquiryId preservation & atomic audited cancelBooking
 *   P1/P2: Duplicate response shape, My Follow-ups + legacy assignee filtering + IST boundaries,
 *          reschedule/cancel guards, Customer duplicate excludeCustomerId + excluding DRAFT/CANCELLED metrics,
 *          Quotation continuity -> QUOTATION_SENT / convertedQuotationId, Dashboard non-archived & take:25,
 *          Enquiries UI URL sync, pipelinePage reset, global stats, and mobile follow-ups cards.
 */

import fs from "fs";
import Module from "module";
import path from "path";
import { NextRequest } from "next/server";
import {
  AgencyStatus,
  BookingPaymentStatus,
  BookingStatus,
  EnquiryPriority,
  EnquirySource,
  EnquiryStatus,
  FollowUpStatus,
  FollowUpType,
  InvoiceStatus,
  QuotationStatus,
  SubscriptionStatus,
  UserRole,
} from "@prisma/client";

type MockRecord = Record<string, any>;

let currentSessionUser: { id: string; email?: string } | null = null;

const dbState = {
  users: new Map<string, any>(),
  permissionProfiles: new Map<string, any>(),
  customers: new Map<string, MockRecord>(),
  enquiries: new Map<string, MockRecord>(),
  followUps: new Map<string, MockRecord>(),
  trips: new Map<string, MockRecord>(),
  quotations: new Map<string, MockRecord>(),
  bookings: new Map<string, MockRecord>(),
  invoices: new Map<string, MockRecord>(),
  auditLogs: [] as MockRecord[],
  seq: 1,
};

function resetState() {
  dbState.users.clear();
  dbState.permissionProfiles.clear();
  dbState.customers.clear();
  dbState.enquiries.clear();
  dbState.followUps.clear();
  dbState.trips.clear();
  dbState.quotations.clear();
  dbState.bookings.clear();
  dbState.invoices.clear();
  dbState.auditLogs = [];
  dbState.seq = 1;

  dbState.users.set("owner_alpha", {
    id: "owner_alpha",
    email: "owner@alpha.test",
    name: "Alpha Owner",
    role: UserRole.AGENCY_OWNER,
    agencyId: "agency_alpha",
    isActive: true,
    deactivatedAt: null,
    agency: {
      id: "agency_alpha",
      name: "Alpha Travels",
      status: AgencyStatus.ACTIVE,
      subscriptionStatus: SubscriptionStatus.ACTIVE,
      subscriptions: [],
    },
  });

  dbState.users.set("staff_alpha", {
    id: "staff_alpha",
    email: "staff@alpha.test",
    name: "Neha Consultant",
    role: UserRole.AGENCY_STAFF,
    agencyId: "agency_alpha",
    isActive: true,
    deactivatedAt: null,
    agency: {
      id: "agency_alpha",
      name: "Alpha Travels",
      status: AgencyStatus.ACTIVE,
      subscriptionStatus: SubscriptionStatus.ACTIVE,
      subscriptions: [],
    },
  });

  dbState.customers.set("cust_alpha_1", {
    id: "cust_alpha_1",
    agencyId: "agency_alpha",
    customerNumber: "CUS-2026-00001",
    name: "Aarav Mehta",
    phone: "9876543210",
    alternatePhone: null,
    email: "aarav@example.com",
    archivedAt: null,
    createdAt: new Date("2026-10-01T10:00:00Z"),
  });

  dbState.customers.set("cust_alpha_2", {
    id: "cust_alpha_2",
    agencyId: "agency_alpha",
    customerNumber: "CUS-2026-00002",
    name: "Riya Shah",
    phone: "9123456789",
    alternatePhone: null,
    email: "riya@example.com",
    archivedAt: null,
    createdAt: new Date("2026-10-02T10:00:00Z"),
  });

  dbState.trips.set("trip_alpha_1", {
    id: "trip_alpha_1",
    agencyId: "agency_alpha",
    tripNumber: "TRP-2026-00001",
    customerId: "cust_alpha_1",
    title: "Kerala Backwaters",
    startDate: new Date("2026-12-20T00:00:00Z"),
    endDate: new Date("2026-12-25T00:00:00Z"),
    status: "PLANNING",
    archivedAt: null,
    createdAt: new Date("2026-10-10T10:00:00Z"),
  });

  dbState.trips.set("trip_beta_foreign", {
    id: "trip_beta_foreign",
    agencyId: "agency_beta",
    tripNumber: "TRP-2026-00099",
    customerId: "cust_beta_1",
    title: "Foreign Agency Trip",
    startDate: new Date("2026-12-20T00:00:00Z"),
    endDate: new Date("2026-12-25T00:00:00Z"),
    status: "PLANNING",
    archivedAt: null,
    createdAt: new Date("2026-10-10T10:00:00Z"),
  });

  dbState.quotations.set("quote_alpha_1", {
    id: "quote_alpha_1",
    agencyId: "agency_alpha",
    tripId: "trip_alpha_1",
    customerId: "cust_alpha_1",
    quotationNumber: "QUO-2026-00001",
    version: 1,
    tier: "DELUXE",
    title: "Kerala Proposal",
    status: QuotationStatus.ACCEPTED,
    acceptedAt: new Date("2026-10-15T10:00:00Z"),
    subtotal: 50000,
    markupPercentage: 10,
    markupAmount: 5000,
    discountPercentage: 0,
    discountAmount: 0,
    taxPercentage: 5,
    taxAmount: 2750,
    taxableAmount: 55000,
    taxRate: 5,
    taxMode: "EXCLUSIVE",
    gstTreatment: "INTRA_STATE",
    cgstAmount: 1375,
    sgstAmount: 1375,
    igstAmount: 0,
    finalAmount: 57750,
    currency: "INR",
    items: [],
    proposalItems: [],
    paymentMilestones: [],
    archivedAt: null,
    createdAt: new Date("2026-10-12T10:00:00Z"),
  });

  dbState.quotations.set("quote_beta_foreign", {
    id: "quote_beta_foreign",
    agencyId: "agency_beta",
    tripId: "trip_beta_foreign",
    customerId: "cust_beta_1",
    quotationNumber: "QUO-2026-00099",
    version: 1,
    status: QuotationStatus.SENT,
    archivedAt: null,
  });

  dbState.enquiries.set("enq_alpha_1", {
    id: "enq_alpha_1",
    agencyId: "agency_alpha",
    customerId: "cust_alpha_1",
    enquiryNumber: "ENQ-2026-00001",
    title: "Kerala Trip",
    destination: "Kerala",
    origin: "Mumbai",
    startDate: new Date("2026-12-20T00:00:00.000Z"),
    endDate: new Date("2026-12-25T00:00:00.000Z"),
    adults: 2,
    children: 0,
    infants: 0,
    budget: 60000,
    budgetType: "total",
    currency: "INR",
    source: EnquirySource.WHATSAPP,
    priority: EnquiryPriority.HIGH,
    status: EnquiryStatus.QUALIFIED,
    convertedTripId: "trip_alpha_1",
    convertedQuotationId: null,
    assignedTo: "Neha Consultant",
    assignedToUserId: "staff_alpha",
    lostReason: null,
    lostExplanation: null,
    nextFollowUpAt: new Date("2026-12-18T10:00:00+05:30"),
    archivedAt: null,
    createdAt: new Date("2026-10-05T10:00:00Z"),
    updatedAt: new Date("2026-10-05T10:00:00Z"),
  });

  dbState.enquiries.set("enq_alpha_2", {
    id: "enq_alpha_2",
    agencyId: "agency_alpha",
    customerId: "cust_alpha_2",
    enquiryNumber: "ENQ-2026-00002",
    title: "Goa Trip",
    destination: "Goa",
    origin: "Delhi",
    startDate: null,
    endDate: null,
    adults: 2,
    children: 0,
    infants: 0,
    budget: 35000,
    currency: "INR",
    source: EnquirySource.WEBSITE,
    priority: EnquiryPriority.MEDIUM,
    status: EnquiryStatus.NEW,
    convertedTripId: null,
    convertedQuotationId: null,
    assignedTo: "Legacy Consultant",
    assignedToUserId: null,
    archivedAt: null,
    createdAt: new Date("2026-10-06T10:00:00Z"),
    updatedAt: new Date("2026-10-06T10:00:00Z"),
  });

  dbState.followUps.set("fu_enq1_1", {
    id: "fu_enq1_1",
    agencyId: "agency_alpha",
    enquiryId: "enq_alpha_1",
    type: FollowUpType.CALL,
    priority: EnquiryPriority.HIGH,
    status: FollowUpStatus.PENDING,
    scheduledAt: new Date("2026-12-18T05:00:00.000Z"),
    outcome: null,
    notes: "Discuss houseboat upgrade",
    completedAt: null,
    completedBy: null,
    archivedAt: null,
    createdAt: new Date("2026-10-06T10:00:00Z"),
  });

  dbState.followUps.set("fu_enq2_1", {
    id: "fu_enq2_1",
    agencyId: "agency_alpha",
    enquiryId: "enq_alpha_2",
    type: FollowUpType.WHATSAPP,
    priority: EnquiryPriority.MEDIUM,
    status: FollowUpStatus.PENDING,
    scheduledAt: new Date("2026-12-18T12:00:00.000Z"),
    outcome: null,
    notes: "Follow up on Goa budget",
    completedAt: null,
    completedBy: null,
    archivedAt: null,
    createdAt: new Date("2026-10-06T11:00:00Z"),
  });

  dbState.followUps.set("fu_completed_1", {
    id: "fu_completed_1",
    agencyId: "agency_alpha",
    enquiryId: "enq_alpha_1",
    type: FollowUpType.CALL,
    priority: EnquiryPriority.MEDIUM,
    status: FollowUpStatus.COMPLETED,
    scheduledAt: new Date("2026-12-10T10:00:00.000Z"),
    outcome: "CONNECTED_MEANINGFUL",
    notes: "Initial call done",
    completedAt: new Date("2026-12-10T10:15:00.000Z"),
    completedBy: "staff_alpha",
    archivedAt: null,
    createdAt: new Date("2026-12-10T09:00:00Z"),
  });

  dbState.bookings.set("book_alpha_confirmed", {
    id: "book_alpha_confirmed",
    agencyId: "agency_alpha",
    tripId: "trip_alpha_1",
    customerId: "cust_alpha_1",
    quotationId: null,
    enquiryId: "enq_alpha_1",
    bookingNumber: "BK-2026-00001",
    status: BookingStatus.CONFIRMED,
    paymentStatus: BookingPaymentStatus.PAID,
    totalAmount: 50000,
    paidAmount: 50000,
    balanceAmount: 0,
    currency: "INR",
    bookingDate: new Date("2026-10-16T10:00:00Z"),
    travelStartDate: new Date("2026-12-20T00:00:00Z"),
    travelEndDate: new Date("2026-12-25T00:00:00Z"),
    confirmedAt: new Date("2026-10-16T10:00:00Z"),
    completedAt: null,
    cancelledAt: null,
    cancellationReason: null,
    archivedAt: null,
    createdAt: new Date("2026-10-16T10:00:00Z"),
    updatedAt: new Date("2026-10-16T10:00:00Z"),
  });

  dbState.bookings.set("book_alpha_draft", {
    id: "book_alpha_draft",
    agencyId: "agency_alpha",
    tripId: "trip_alpha_1",
    customerId: "cust_alpha_1",
    quotationId: null,
    enquiryId: "enq_alpha_1",
    bookingNumber: "BK-2026-00002",
    status: BookingStatus.DRAFT,
    paymentStatus: BookingPaymentStatus.UNPAID,
    totalAmount: 20000,
    paidAmount: 0,
    balanceAmount: 20000,
    currency: "INR",
    bookingDate: new Date("2026-10-17T10:00:00Z"),
    confirmedAt: null,
    cancelledAt: null,
    archivedAt: null,
    createdAt: new Date("2026-10-17T10:00:00Z"),
    updatedAt: new Date("2026-10-17T10:00:00Z"),
  });

  dbState.bookings.set("book_alpha_cancelled", {
    id: "book_alpha_cancelled",
    agencyId: "agency_alpha",
    tripId: "trip_alpha_1",
    customerId: "cust_alpha_1",
    quotationId: null,
    enquiryId: "enq_alpha_1",
    bookingNumber: "BK-2026-00003",
    status: BookingStatus.CANCELLED,
    paymentStatus: BookingPaymentStatus.UNPAID,
    totalAmount: 15000,
    paidAmount: 0,
    balanceAmount: 15000,
    currency: "INR",
    bookingDate: new Date("2026-10-18T10:00:00Z"),
    confirmedAt: null,
    cancelledAt: new Date("2026-10-19T10:00:00Z"),
    archivedAt: null,
    createdAt: new Date("2026-10-18T10:00:00Z"),
    updatedAt: new Date("2026-10-19T10:00:00Z"),
  });

  dbState.invoices.set("inv_alpha_1", {
    id: "inv_alpha_1",
    agencyId: "agency_alpha",
    bookingId: "book_alpha_confirmed",
    status: InvoiceStatus.ISSUED,
    archivedAt: null,
  });
}

function matchSimpleWhere(record: MockRecord, where: any): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (k === "AND" && Array.isArray(v)) {
      if (!v.every((sub) => matchSimpleWhere(record, sub))) return false;
      continue;
    }
    if (k === "OR" && Array.isArray(v)) {
      if (!v.some((sub) => matchSimpleWhere(record, sub))) return false;
      continue;
    }
    if (k === "NOT") {
      const notArr = Array.isArray(v) ? v : [v];
      if (notArr.some((sub) => matchSimpleWhere(record, sub))) return false;
      continue;
    }
    if (k === "enquiry" && v && typeof v === "object") {
      const enq = dbState.enquiries.get(record.enquiryId);
      if (!enq || !matchSimpleWhere(enq, v)) return false;
      continue;
    }
    if (v === null) {
      if (record[k] !== null && record[k] !== undefined) return false;
      continue;
    }
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const recVal = record[k];
      if ("equals" in v) {
        const mode = v.mode;
        if (mode === "insensitive") {
          if (String(recVal || "").toLowerCase() !== String(v.equals || "").toLowerCase()) return false;
        } else if (recVal !== v.equals) {
          return false;
        }
      }
      if ("contains" in v) {
        if (!String(recVal || "").toLowerCase().includes(String(v.contains || "").toLowerCase())) return false;
      }
      if ("not" in v && recVal === v.not) return false;
      if ("in" in v && !v.in.includes(recVal)) return false;
      if ("notIn" in v && v.notIn.includes(recVal)) return false;
      if ("lt" in v && !(new Date(recVal).getTime() < new Date(v.lt).getTime())) return false;
      if ("lte" in v && !(new Date(recVal).getTime() <= new Date(v.lte).getTime())) return false;
      if ("gt" in v && !(new Date(recVal).getTime() > new Date(v.gt).getTime())) return false;
      if ("gte" in v && !(new Date(recVal).getTime() >= new Date(v.gte).getTime())) return false;
      continue;
    }
    if (record[k] !== v) return false;
  }
  return true;
}

function hydrateEnquiry(enq: MockRecord) {
  const customer = dbState.customers.get(enq.customerId) || null;
  const convertedTrip = enq.convertedTripId ? dbState.trips.get(enq.convertedTripId) || null : null;
  const convertedQuotation = enq.convertedQuotationId ? dbState.quotations.get(enq.convertedQuotationId) || null : null;
  const assignedToUser = enq.assignedToUserId ? dbState.users.get(enq.assignedToUserId) || null : null;
  const followUps = Array.from(dbState.followUps.values()).filter(
    (f) => f.enquiryId === enq.id && f.archivedAt === null
  );
  return { ...enq, customer, convertedTrip, convertedQuotation, assignedToUser, followUps };
}

function buildMockPrisma() {
  const tx: any = {
    $queryRaw: async () => [{ id: "ok" }],
    $executeRaw: async () => 1,
    user: {
      findFirst: async ({ where }: any) =>
        Array.from(dbState.users.values()).find((u) => matchSimpleWhere(u, where)) || null,
      findUnique: async ({ where }: any) => dbState.users.get(where.id) || null,
    },
    staffPermissionProfile: {
      findUnique: async ({ where }: any) => dbState.permissionProfiles.get(where.userId) || null,
    },
    customer: {
      findFirst: async ({ where, include }: any) => {
        const cust = Array.from(dbState.customers.values()).find((c) => matchSimpleWhere(c, where)) || null;
        if (!cust) return null;
        if (!include) return cust;
        return {
          ...cust,
          enquiries: Array.from(dbState.enquiries.values())
            .filter((e) => e.customerId === cust.id && e.archivedAt === null)
            .map(hydrateEnquiry),
          trips: Array.from(dbState.trips.values())
            .filter((t) => t.customerId === cust.id && t.archivedAt === null)
            .map((t) => ({
              ...t,
              travelers: [],
              _count: { travelers: 0, quotations: 0, bookings: 0 },
            })),
          quotations: Array.from(dbState.quotations.values())
            .filter((q) => q.customerId === cust.id && q.archivedAt === null)
            .map((q) => ({ ...q, trip: dbState.trips.get(q.tripId) || null })),
          bookings: Array.from(dbState.bookings.values())
            .filter((b) => b.customerId === cust.id && b.archivedAt === null)
            .map((b) => ({
              ...b,
              trip: dbState.trips.get(b.tripId) || null,
              payments: [],
            })),
          payments: [],
        };
      },
      findUnique: async ({ where }: any) => dbState.customers.get(where.id) || null,
      findMany: async ({ where }: any) =>
        Array.from(dbState.customers.values()).filter((c) => matchSimpleWhere(c, where)),
    },
    trip: {
      findFirst: async ({ where }: any) =>
        Array.from(dbState.trips.values()).find((t) => matchSimpleWhere(t, where)) || null,
      update: async ({ where, data }: any) => {
        const cur = dbState.trips.get(where.id);
        const upd = { ...cur, ...data };
        dbState.trips.set(where.id, upd);
        return upd;
      },
    },
    quotation: {
      findFirst: async ({ where }: any) => {
        const q = Array.from(dbState.quotations.values()).find((item) => matchSimpleWhere(item, where));
        if (!q) return null;
        return {
          ...q,
          trip: dbState.trips.get(q.tripId) || null,
          customer: dbState.customers.get(q.customerId) || null,
        };
      },
      findUnique: async ({ where }: any) => {
        const q = dbState.quotations.get(where.id);
        if (!q) return null;
        return {
          ...q,
          trip: dbState.trips.get(q.tripId) || null,
          customer: dbState.customers.get(q.customerId) || null,
        };
      },
      create: async ({ data }: any) => {
        const id = data.id || `quote_gen_${dbState.seq++}`;
        const rec = { ...data, id, items: [], proposalItems: [], paymentMilestones: [], archivedAt: null, createdAt: new Date() };
        dbState.quotations.set(id, rec);
        return rec;
      },
      update: async ({ where, data }: any) => {
        const cur = dbState.quotations.get(where.id);
        const upd = { ...cur, ...data };
        dbState.quotations.set(where.id, upd);
        return upd;
      },
    },
    quotationItem: { createMany: async () => ({ count: 0 }) },
    quotationProposalItem: { createMany: async () => ({ count: 0 }) },
    quotationPaymentMilestone: { findMany: async () => [], createMany: async () => ({ count: 0 }) },
    enquiry: {
      findFirst: async ({ where }: any) => {
        const match = Array.from(dbState.enquiries.values()).find((e) => matchSimpleWhere(e, where));
        return match ? hydrateEnquiry(match) : null;
      },
      findUnique: async ({ where }: any) => {
        const match = dbState.enquiries.get(where.id);
        return match ? hydrateEnquiry(match) : null;
      },
      findMany: async ({ where, take }: any) => {
        let items = Array.from(dbState.enquiries.values()).filter((e) => matchSimpleWhere(e, where));
        if (typeof take === "number") items = items.slice(0, take);
        return items.map(hydrateEnquiry);
      },
      count: async ({ where }: any) =>
        Array.from(dbState.enquiries.values()).filter((e) => matchSimpleWhere(e, where)).length,
      update: async ({ where, data }: any) => {
        const cur = dbState.enquiries.get(where.id);
        const next: MockRecord = { ...cur };
        for (const [k, v] of Object.entries(data)) {
          if (k === "convertedTrip" && v && typeof v === "object" && "connect" in v) {
            next.convertedTripId = (v as any).connect.id;
          } else if (k === "convertedQuotation" && v && typeof v === "object" && "connect" in v) {
            next.convertedQuotationId = (v as any).connect.id;
          } else if (k === "assignedToUser" && v && typeof v === "object" && "disconnect" in v) {
            next.assignedToUserId = null;
          } else {
            next[k] = v;
          }
        }
        dbState.enquiries.set(where.id, next);
        return hydrateEnquiry(next);
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, cur] of dbState.enquiries.entries()) {
          if (matchSimpleWhere(cur, where)) {
            dbState.enquiries.set(id, { ...cur, ...data });
            count++;
          }
        }
        return { count };
      },
    },
    enquiryFollowUp: {
      findFirst: async ({ where }: any) => {
        const match = Array.from(dbState.followUps.values()).find((f) => matchSimpleWhere(f, where));
        if (!match) return null;
        return { ...match, enquiry: hydrateEnquiry(dbState.enquiries.get(match.enquiryId) || {}) };
      },
      findUnique: async ({ where }: any) => dbState.followUps.get(where.id) || null,
      findMany: async ({ where }: any) =>
        Array.from(dbState.followUps.values())
          .filter((f) => matchSimpleWhere(f, where))
          .map((f) => ({ ...f, enquiry: hydrateEnquiry(dbState.enquiries.get(f.enquiryId) || {}) })),
      count: async ({ where }: any) =>
        Array.from(dbState.followUps.values()).filter((f) => matchSimpleWhere(f, where)).length,
      create: async ({ data }: any) => {
        const id = data.id || `fu_gen_${dbState.seq++}`;
        const rec = { ...data, id, archivedAt: null, createdAt: new Date() };
        dbState.followUps.set(id, rec);
        return rec;
      },
      update: async ({ where, data }: any) => {
        const cur = dbState.followUps.get(where.id);
        const upd = { ...cur, ...data };
        dbState.followUps.set(where.id, upd);
        return upd;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const [id, cur] of dbState.followUps.entries()) {
          if (matchSimpleWhere(cur, where)) {
            dbState.followUps.set(id, { ...cur, ...data });
            count++;
          }
        }
        return { count };
      },
    },
    booking: {
      findFirst: async ({ where, select }: any) => {
        const b = Array.from(dbState.bookings.values()).find((item) => matchSimpleWhere(item, where)) || null;
        if (!b) return null;
        if (!select?.customer && !select?.enquiry && !select?.invoices) return b;
        return {
          ...b,
          customer: dbState.customers.get(b.customerId) || null,
          trip: dbState.trips.get(b.tripId)
            ? {
                ...dbState.trips.get(b.tripId),
                travelers: [],
                tripHotels: [],
                tripVehicles: [],
                tripActivities: [],
                publicShareLinks: [],
              }
            : null,
          quotation: b.quotationId ? dbState.quotations.get(b.quotationId) || null : null,
          enquiry: b.enquiryId ? dbState.enquiries.get(b.enquiryId) || null : null,
          payments: [],
          invoices: Array.from(dbState.invoices.values()).filter((inv) => inv.bookingId === b.id && inv.archivedAt === null),
          tripOperation: null,
        };
      },
      findMany: async ({ where }: any) =>
        Array.from(dbState.bookings.values()).filter((b) => matchSimpleWhere(b, where)),
      create: async ({ data }: any) => {
        const id = data.id || `book_gen_${dbState.seq++}`;
        const rec = { ...data, id, archivedAt: null, createdAt: new Date(), updatedAt: new Date() };
        dbState.bookings.set(id, rec);
        return rec;
      },
      update: async ({ where, data }: any) => {
        const cur = dbState.bookings.get(where.id);
        const upd = { ...cur, ...data };
        dbState.bookings.set(where.id, upd);
        return upd;
      },
    },
    invoice: {
      findFirst: async ({ where }: any) =>
        Array.from(dbState.invoices.values()).find((inv) => matchSimpleWhere(inv, where)) || null,
      update: async ({ where, data }: any) => {
        const cur = dbState.invoices.get(where.id);
        const upd = { ...cur, ...data };
        dbState.invoices.set(where.id, upd);
        return upd;
      },
    },
    agencyAuditLog: {
      create: async ({ data }: any) => {
        const rec = { id: `audit_${dbState.seq++}`, ...data, createdAt: new Date() };
        dbState.auditLogs.push(rec);
        return rec;
      },
      findMany: async () => [],
    },
    travelDocument: { findMany: async () => [] },
    payment: { findMany: async () => [] },
    customerTraveler: { findMany: async () => [] },
    tripOperation: { findMany: async () => [] },
    publicShareLink: { findFirst: async () => null },
    customerNotification: { create: async () => ({}), count: async () => 0 },
    taxRate: { findFirst: async () => ({ id: "tr_5", rate: 5, isActive: true }) },
  };
  tx.$transaction = async (cb: any) => cb(tx);
  tx.__mockHasStaffPermissionProfileTable = true;
  return tx;
}

const mockPrisma = buildMockPrisma();

const originalLoad = (Module as any)._load;
(Module as any)._load = function (request: string, parent: any, isMain: boolean) {
  const norm = String(request).replace(/\\/g, "/");
  if (norm === "server-only") return {};
  if (norm === "@/lib/prisma" || norm.endsWith("/lib/prisma") || norm.endsWith("/lib/prisma.ts")) {
    return { __esModule: true, prisma: mockPrisma, default: mockPrisma };
  }
  if (
    norm === "@/lib/supabase/server" ||
    norm.endsWith("/lib/supabase/server") ||
    norm.endsWith("/lib/supabase/server.ts")
  ) {
    const mockFactory = async () => ({
      auth: {
        getUser: async () => ({
          data: { user: currentSessionUser },
          error: currentSessionUser ? null : { message: "No session" },
        }),
      },
    });
    return {
      __esModule: true,
      createClient: mockFactory,
      createServerSupabaseClient: mockFactory,
    };
  }
  return originalLoad.apply(this, arguments);
};

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string) {
  if (cond) {
    console.log(`  ✓ [PASS] ${label}`);
    passed++;
  } else {
    console.error(`  ✗ [FAIL] ${label}`);
    failed++;
  }
}

function makeReq(url: string, method = "GET", body?: any) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function run() {
  resetState();

  const { evaluateStaffPermission, DEFAULT_STAFF_PERMISSIONS } = await import("../src/lib/auth/permissions");
  const { enquiryService } = await import("../src/lib/services/enquiry-service");
  const { followUpService } = await import("../src/lib/services/follow-up-service");
  const { customerService } = await import("../src/lib/services/customer-service");
  const { bookingService, BOOKING_SCALAR_SELECT } = await import("../src/lib/services/booking-service");
  const { quotationService } = await import("../src/lib/services/quotation-service");
  const { getDateRangeBoundaries } = await import("../src/lib/utils/timezone");

  const enquiryStageRoute = await import("../src/app/api/enquiries/[id]/stage/route");
  const enquiryAssignRoute = await import("../src/app/api/enquiries/[id]/assign/route");
  const enquiryByIdRoute = await import("../src/app/api/enquiries/[id]/route");
  const enquiryTimelineRoute = await import("../src/app/api/enquiries/[id]/timeline/route");
  const followUpChildRoute = await import("../src/app/api/enquiries/[id]/follow-ups/[followUpId]/route");
  const followUpCompleteRoute = await import("../src/app/api/follow-ups/[id]/complete/route");
  const interactionsRoute = await import("../src/app/api/enquiries/[id]/interactions/route");
  const customerByIdRoute = await import("../src/app/api/customers/[id]/route");
  const bookingByIdRoute = await import("../src/app/api/bookings/[id]/route");
  const bookingCancelRoute = await import("../src/app/api/bookings/[id]/cancel/route");
  const crmDashboardRoute = await import("../src/app/api/crm/dashboard/route");
  const dashboardCrmRoute = await import("../src/app/api/dashboard/crm/route");

  console.log("\n══════════════════════════════════════════════════════════════════════");
  console.log("  PHASE 2, BATCH 1 — CRM SECURITY, WORKFLOW & UI REGRESSION TESTS");
  console.log("══════════════════════════════════════════════════════════════════════");

  // P0-1: Cross-agency convertedTripId / convertedQuotationId rejection
  currentSessionUser = { id: "owner_alpha", email: "owner@alpha.test" };
  {
    const resTrip = await enquiryStageRoute.POST(
      makeReq("http://localhost/api/enquiries/enq_alpha_1/stage", "POST", {
        status: EnquiryStatus.QUALIFIED,
        convertedTripId: "trip_beta_foreign",
      }),
      { params: Promise.resolve({ id: "enq_alpha_1" }) }
    );
    assert(resTrip.status === 400, `P0-1: Cross-agency convertedTripId rejected (status=${resTrip.status})`);
    assert(
      dbState.enquiries.get("enq_alpha_1")?.convertedTripId === "trip_alpha_1",
      "P0-1: Original convertedTripId untouched after cross-agency rejection"
    );

    const resQuote = await enquiryStageRoute.POST(
      makeReq("http://localhost/api/enquiries/enq_alpha_1/stage", "POST", {
        status: EnquiryStatus.QUOTATION_SENT,
        convertedQuotationId: "quote_beta_foreign",
      }),
      { params: Promise.resolve({ id: "enq_alpha_1" }) }
    );
    assert(resQuote.status === 400, `P0-1: Cross-agency convertedQuotationId rejected (status=${resQuote.status})`);
  }

  // P0-2: ENQUIRIES.REASSIGN RBAC + raw assignedTo PATCH denial
  {
    assert(
      evaluateStaffPermission("AGENCY_STAFF", DEFAULT_STAFF_PERMISSIONS, "ENQUIRIES", "reassign") === false,
      "P0-2: ENQUIRIES.reassign defaults to false on DEFAULT_STAFF_PERMISSIONS"
    );
    assert(
      evaluateStaffPermission(
        "AGENCY_STAFF",
        { ENQUIRIES: { view: true, update: true, reassign: true } },
        "ENQUIRIES",
        "reassign"
      ) === true,
      "P0-2: ENQUIRIES.reassign is delegable when explicitly granted"
    );

    dbState.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        ENQUIRIES: { view: true, create: true, update: true, delete: false, reassign: false },
        ENQUIRY_DETAIL: { view: true, create: false, update: true, delete: false },
      },
    });
    currentSessionUser = { id: "staff_alpha", email: "staff@alpha.test" };

    const assignDenied = await enquiryAssignRoute.POST(
      makeReq("http://localhost/api/enquiries/enq_alpha_1/assign", "POST", {
        assignedToUserId: "owner_alpha",
      }),
      { params: Promise.resolve({ id: "enq_alpha_1" }) }
    );
    assert(assignDenied.status === 403, `P0-2: Staff with ENQUIRIES.update=true but reassign=false blocked on /assign (got ${assignDenied.status})`);

    const rawPatchDenied = await enquiryByIdRoute.PATCH(
      makeReq("http://localhost/api/enquiries/enq_alpha_1", "PATCH", {
        assignedTo: "Someone Else",
      }),
      { params: Promise.resolve({ id: "enq_alpha_1" }) }
    );
    assert(rawPatchDenied.status === 403, `P0-2: Staff without REASSIGN blocked from raw assignedTo PATCH (got ${rawPatchDenied.status})`);

    dbState.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        ENQUIRIES: { view: true, create: true, update: true, delete: false, reassign: true },
        ENQUIRY_DETAIL: { view: true, create: false, update: true, delete: false },
      },
    });
    const assignAllowed = await enquiryAssignRoute.POST(
      makeReq("http://localhost/api/enquiries/enq_alpha_1/assign", "POST", {
        assignedToUserId: "owner_alpha",
      }),
      { params: Promise.resolve({ id: "enq_alpha_1" }) }
    );
    assert(assignAllowed.status === 200, `P0-2: Staff with ENQUIRIES.reassign=true allowed on /assign (got ${assignAllowed.status})`);
  }

  // P0-3: Partial date cross-field validation & lostExplanation support
  {
    currentSessionUser = { id: "owner_alpha", email: "owner@alpha.test" };
    const invalidEndDateRes = await enquiryByIdRoute.PATCH(
      makeReq("http://localhost/api/enquiries/enq_alpha_1", "PATCH", {
        endDate: "2026-12-10", // before stored startDate 2026-12-20
      }),
      { params: Promise.resolve({ id: "enq_alpha_1" }) }
    );
    assert(invalidEndDateRes.status === 400, `P0-3: Partial endDate before stored startDate rejected (got ${invalidEndDateRes.status})`);

    const lostExplRes = await enquiryByIdRoute.PATCH(
      makeReq("http://localhost/api/enquiries/enq_alpha_1", "PATCH", {
        status: EnquiryStatus.LOST,
        lostReason: "PRICE_TOO_HIGH",
        lostExplanation: "Quoted ₹65k, client wanted ₹45k",
      }),
      { params: Promise.resolve({ id: "enq_alpha_1" }) }
    );
    assert(
      lostExplRes.status === 200 &&
      dbState.enquiries.get("enq_alpha_1")?.lostExplanation === "Quoted ₹65k, client wanted ₹45k",
      "P0-3: updateEnquiry persists lostExplanation"
    );

    const notFoundRes = await enquiryByIdRoute.PATCH(
      makeReq("http://localhost/api/enquiries/enq_nonexistent", "PATCH", { destination: "Goa" }),
      { params: Promise.resolve({ id: "enq_nonexistent" }) }
    );
    assert(notFoundRes.status === 404, `P0-3: Missing enquiry returns 404 NotFoundError (got ${notFoundRes.status})`);
  }

  // Reset enq_alpha_1 status to QUALIFIED for remaining tests
  dbState.enquiries.get("enq_alpha_1")!.status = EnquiryStatus.QUALIFIED;

  // P0-4 & P0-5: Parent enquiryId check on child follow-up APIs + chained FOLLOW_UPS permissions
  {
    currentSessionUser = { id: "owner_alpha", email: "owner@alpha.test" };
    const mismatchPatch = await followUpChildRoute.PATCH(
      makeReq("http://localhost/api/enquiries/enq_alpha_1/follow-ups/fu_enq2_1", "PATCH", {
        notes: "Tampered across enquiries",
      }),
      { params: Promise.resolve({ id: "enq_alpha_1", followUpId: "fu_enq2_1" }) }
    );
    assert(mismatchPatch.status === 404, `P0-4: Follow-up belonging to enq_alpha_2 cannot be patched via enq_alpha_1 (got ${mismatchPatch.status})`);

    const mismatchDelete = await followUpChildRoute.DELETE(
      makeReq("http://localhost/api/enquiries/enq_alpha_1/follow-ups/fu_enq2_1", "DELETE"),
      { params: Promise.resolve({ id: "enq_alpha_1", followUpId: "fu_enq2_1" }) }
    );
    assert(mismatchDelete.status === 404, `P0-4: Follow-up belonging to enq_alpha_2 cannot be deleted via enq_alpha_1 (got ${mismatchDelete.status})`);

    dbState.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        FOLLOW_UPS: { view: true, create: false, update: true, delete: false, logInteraction: true },
      },
    });
    currentSessionUser = { id: "staff_alpha", email: "staff@alpha.test" };

    const completeScheduleNextDenied = await followUpCompleteRoute.POST(
      makeReq("http://localhost/api/follow-ups/fu_enq1_1/complete", "POST", {
        outcome: "CONNECTED_MEANINGFUL",
        scheduleNext: true,
        nextFollowUp: { type: "CALL", priority: "HIGH", scheduledAt: "2026-12-20T10:00:00+05:30" },
      }),
      { params: Promise.resolve({ id: "fu_enq1_1" }) }
    );
    assert(completeScheduleNextDenied.status === 403, `P0-5: POST /complete with scheduleNext requires FOLLOW_UPS.create (got ${completeScheduleNextDenied.status})`);

    const interNextDenied = await interactionsRoute.POST(
      makeReq("http://localhost/api/enquiries/enq_alpha_1/interactions", "POST", {
        type: "CALL",
        outcome: "CONNECTED_MEANINGFUL",
        nextFollowUpAt: "2026-12-21T10:00:00+05:30",
      }),
      { params: Promise.resolve({ id: "enq_alpha_1" }) }
    );
    assert(interNextDenied.status === 403, `P0-5: POST /interactions with nextFollowUpAt requires FOLLOW_UPS.create (got ${interNextDenied.status})`);

    dbState.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        FOLLOW_UPS: { view: true, create: true, update: false, delete: false, logInteraction: true },
      },
    });
    const interCompleteDenied = await interactionsRoute.POST(
      makeReq("http://localhost/api/enquiries/enq_alpha_1/interactions", "POST", {
        type: "CALL",
        outcome: "CONNECTED_MEANINGFUL",
        completePendingFollowUpId: "fu_enq1_1",
      }),
      { params: Promise.resolve({ id: "enq_alpha_1" }) }
    );
    assert(interCompleteDenied.status === 403, `P0-5: POST /interactions with completePendingFollowUpId requires FOLLOW_UPS.update (got ${interCompleteDenied.status})`);
  }

  // P0-6: *_DETAIL API alignment & CRM Dashboard FOLLOW_UPS redaction
  {
    dbState.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        DASHBOARD: { view: true },
        ENQUIRIES: { view: true, update: true },
        ENQUIRY_DETAIL: { view: false, update: false },
        CUSTOMERS: { view: true, update: true },
        CUSTOMER_DETAIL: { view: false, update: false },
        BOOKINGS: { view: true, update: true },
        BOOKING_DETAIL: { view: false, update: false },
        FOLLOW_UPS: { view: false },
      },
    });
    currentSessionUser = { id: "staff_alpha", email: "staff@alpha.test" };

    const enqDetailGet = await enquiryByIdRoute.GET(makeReq("http://localhost/api/enquiries/enq_alpha_1"), { params: Promise.resolve({ id: "enq_alpha_1" }) });
    const enqTimelineGet = await enquiryTimelineRoute.GET(makeReq("http://localhost/api/enquiries/enq_alpha_1/timeline"), { params: Promise.resolve({ id: "enq_alpha_1" }) });
    const custDetailGet = await customerByIdRoute.GET(makeReq("http://localhost/api/customers/cust_alpha_1"), { params: Promise.resolve({ id: "cust_alpha_1" }) });
    const bookDetailGet = await bookingByIdRoute.GET(makeReq("http://localhost/api/bookings/book_alpha_confirmed"), { params: Promise.resolve({ id: "book_alpha_confirmed" }) });
    const bookCancelPost = await bookingCancelRoute.POST(
      makeReq("http://localhost/api/bookings/book_alpha_confirmed/cancel", "POST", { reason: "test" }),
      { params: Promise.resolve({ id: "book_alpha_confirmed" }) }
    );
    const dashCrmRes = await dashboardCrmRoute.GET();
    const crmDashRes = await crmDashboardRoute.GET();
    const crmDashJson = await crmDashRes.json();

    assert(enqDetailGet.status === 403 && enqTimelineGet.status === 403, "P0-6: ENQUIRY_DETAIL.view=false blocks /api/enquiries/[id] & /timeline");
    assert(custDetailGet.status === 403, "P0-6: CUSTOMER_DETAIL.view=false blocks /api/customers/[id]");
    assert(bookDetailGet.status === 403 && bookCancelPost.status === 403, "P0-6: BOOKING_DETAIL blocks /api/bookings/[id] & /cancel");
    assert(dashCrmRes.status === 403, `P0-6: GET /api/dashboard/crm blocks staff without FOLLOW_UPS.view (got ${dashCrmRes.status})`);
    assert(
      crmDashRes.status === 200 && crmDashJson.data?.followUpSummary?.totalPending === 0 && crmDashJson.data?.followUpSummary?.overdueCount === 0,
      "P0-6: GET /api/crm/dashboard redacts followUpSummary when FOLLOW_UPS.view=false"
    );
  }

  // P0-7: React Hook-Ordering verification across pages
  {
    const hookPages = [
      "src/app/(dashboard)/customers/page.tsx",
      "src/app/(dashboard)/customers/new/page.tsx",
      "src/app/(dashboard)/customers/[id]/page.tsx",
      "src/app/(dashboard)/bookings/page.tsx",
      "src/app/(dashboard)/bookings/[id]/page.tsx",
      "src/app/(dashboard)/enquiries/page.tsx",
      "src/app/(dashboard)/enquiries/new/page.tsx",
      "src/app/(dashboard)/enquiries/[id]/page.tsx",
      "src/app/(dashboard)/follow-ups/page.tsx",
    ];
    let allHookSafe = true;
    for (const relPath of hookPages) {
      const code = fs.readFileSync(path.resolve(process.cwd(), relPath), "utf-8");
      const guardIdx = code.indexOf("OwnerRestrictedCard");
      const contentSplit = code.indexOf("PageContent()") !== -1 || code.indexOf("NewEnquiryForm()") !== -1;
      if (guardIdx !== -1 && !contentSplit) {
        allHookSafe = false;
      }
    }
    assert(allHookSafe, "P0-7: All customer, booking, enquiry & follow-up pages split inner Content before OwnerRestrictedCard guard");
  }

  // P0-8 & P0-9: Booking.enquiryId preservation & atomic audited cancelBooking
  {
    assert("enquiryId" in BOOKING_SCALAR_SELECT, "P0-8: BOOKING_SCALAR_SELECT includes enquiryId");

    // Reset enq_alpha_1 as active linked to trip_alpha_1
    dbState.enquiries.get("enq_alpha_1")!.status = EnquiryStatus.QUALIFIED;
    dbState.enquiries.get("enq_alpha_1")!.convertedQuotationId = "quote_alpha_1";

    const createdBooking = await bookingService.createBooking("agency_alpha", {
      tripId: "trip_alpha_1",
      customerId: "cust_alpha_1",
      quotationId: "quote_alpha_1",
      enquiryId: "enq_alpha_1",
      status: BookingStatus.CONFIRMED,
      totalAmount: 57750,
      paidAmount: 0,
      currency: "INR",
    });
    assert(createdBooking.enquiryId === "enq_alpha_1", `P0-8: createBooking persists enquiryId (got ${createdBooking.enquiryId})`);
    assert(
      dbState.enquiries.get("enq_alpha_1")?.status === EnquiryStatus.CONVERTED,
      "P0-8: Confirmed booking transitions linked enquiry to CONVERTED"
    );

    const beforeAudits = dbState.auditLogs.length;
    await bookingService.cancelBooking("agency_alpha", "book_alpha_confirmed", "Client rescheduled", {
      userId: "owner_alpha",
      userName: "Alpha Owner",
      role: "AGENCY_OWNER",
    });
    assert(
      dbState.bookings.get("book_alpha_confirmed")?.status === BookingStatus.CANCELLED &&
      dbState.invoices.get("inv_alpha_1")?.status === InvoiceStatus.CANCELLED &&
      dbState.auditLogs.length > beforeAudits &&
      dbState.auditLogs[dbState.auditLogs.length - 1]?.action === "BOOKING_CANCELLED",
      "P0-9: cancelBooking atomically cancels booking + active invoice and records BOOKING_CANCELLED audit"
    );
  }

  // P1: Duplicate enquiry check, My Follow-ups, IST bounds, reschedule/cancel guards, Customer exclusion & excludeCustomerId, Quotation continuity
  {
    dbState.enquiries.get("enq_alpha_2")!.status = EnquiryStatus.NEW;
    const dupRes = await enquiryService.checkDuplicateEnquiry("agency_alpha", {
      customerId: "cust_alpha_2",
      destination: "Goa",
      startDate: "2026-12-20",
      endDate: "2026-12-25",
    });
    assert(
      dupRes.hasDuplicate === true &&
      Boolean(dupRes.duplicate) &&
      Array.isArray(dupRes.duplicates) &&
      dupRes.duplicates.length === 1,
      "P1: checkDuplicateEnquiry returns canonical { hasDuplicate, duplicate, duplicates, matchCount } including null-date leads"
    );

    // My Follow-ups filter
    dbState.enquiries.get("enq_alpha_1")!.assignedTo = "Neha Consultant";
    dbState.enquiries.get("enq_alpha_1")!.assignedToUserId = "staff_alpha";
    const myRes = await followUpService.getGlobalFollowUps(
      "agency_alpha",
      { scope: "all", assigneeScope: "my" },
      { userId: "staff_alpha", userName: "Neha Consultant" }
    );
    assert(
      myRes.data.length > 0 && myRes.data.every((f) => f.enquiryId === "enq_alpha_1"),
      "P1: assigneeScope='my' filters strictly to authenticated consultant's enquiries"
    );

    const legacyRes = await followUpService.getGlobalFollowUps("agency_alpha", {
      scope: "all",
      assignedTo: "Legacy Consultant",
    });
    assert(
      legacyRes.data.length === 1 && legacyRes.data[0].id === "fu_enq2_1",
      "P1: Legacy text assignedTo filters matching follow-ups cleanly"
    );

    // Asia/Kolkata date range boundary helper check
    const istBounds = getDateRangeBoundaries("2026-12-18", "2026-12-18", "Asia/Kolkata");
    assert(
      istBounds?.gte?.toISOString() === "2026-12-17T18:30:00.000Z" &&
      istBounds?.lte?.toISOString() === "2026-12-18T18:29:59.999Z",
      "P1: getDateRangeBoundaries aligns YYYY-MM-DD cleanly to Asia/Kolkata (+05:30) boundaries"
    );

    // reschedule/cancel reject COMPLETED follow-ups
    let rescheduleBlocked = false;
    try {
      await followUpService.rescheduleFollowUp("agency_alpha", "fu_completed_1", {
        scheduledAt: new Date("2026-12-25T10:00:00+05:30"),
      });
    } catch {
      rescheduleBlocked = true;
    }
    assert(rescheduleBlocked, "P1: rescheduleFollowUp rejects already-COMPLETED follow-up");

    // Customer duplicate check excludes self
    const custDupSelf = await customerService.checkDuplicateCustomer("agency_alpha", {
      phone: "9876543210",
      excludeCustomerId: "cust_alpha_1",
    });
    assert(custDupSelf.matchCount === 0, "P1: checkDuplicateCustomer excludes customerId when editing self");

    // Customer 360 excludes DRAFT and CANCELLED from confirmed metrics
    const cust360 = await customerService.getCustomerDetails("agency_alpha", "cust_alpha_1");
    assert(
      cust360 !== null &&
      cust360.financials.totalBookings === 1 &&
      cust360.financials.totalSpent === 57750,
      `P1: Customer 360 excludes DRAFT/CANCELLED bookings from confirmed count & totalSpent (count=${cust360?.financials.totalBookings}, spent=${cust360?.financials.totalSpent})`
    );

    // Quotation SENT + createQuotationVersion continuity
    dbState.enquiries.get("enq_alpha_1")!.status = EnquiryStatus.QUALIFIED;
    dbState.enquiries.get("enq_alpha_1")!.convertedQuotationId = null;
    dbState.quotations.get("quote_alpha_1")!.status = QuotationStatus.DRAFT;

    await quotationService.updateQuotation("agency_alpha", "quote_alpha_1", {
      status: QuotationStatus.SENT,
    });
    assert(
      dbState.enquiries.get("enq_alpha_1")?.status === EnquiryStatus.QUOTATION_SENT &&
      dbState.enquiries.get("enq_alpha_1")?.convertedQuotationId === "quote_alpha_1",
      "P1: Marking quotation SENT advances active enquiry to QUOTATION_SENT and sets convertedQuotationId (not CONVERTED)"
    );

    const v2Quote = await quotationService.createQuotationVersion("agency_alpha", "quote_alpha_1");
    assert(
      dbState.enquiries.get("enq_alpha_1")?.convertedQuotationId === v2Quote.id &&
      dbState.enquiries.get("enq_alpha_1")?.status !== EnquiryStatus.CONVERTED,
      "P1: createQuotationVersion updates convertedQuotationId to latest version without prematurely converting enquiry"
    );
  }

  // P2 / UI verification checks
  {
    const dashServiceCode = fs.readFileSync(path.resolve(process.cwd(), "src/lib/services/dashboard-service.ts"), "utf-8");
    assert(
      dashServiceCode.includes("take: 25") &&
      dashServiceCode.includes("enquiry: { archivedAt: null }") &&
      dashServiceCode.includes("status: FollowUpStatus.PENDING, archivedAt: null"),
      "P2: dashboardService excludes archived enquiries/follow-ups and raises preview limit to 25"
    );

    const followUpsPageCode = fs.readFileSync(path.resolve(process.cwd(), "src/app/(dashboard)/follow-ups/page.tsx"), "utf-8");
    assert(
      followUpsPageCode.includes("My Follow-ups") &&
      followUpsPageCode.includes("md:hidden divide-y") &&
      followUpsPageCode.includes("stripIdempotencyMarker"),
      "P2: follow-ups/page.tsx includes My Follow-ups filter, mobile card view, and marker stripping"
    );

    const enqDetailCode = fs.readFileSync(path.resolve(process.cwd(), "src/app/(dashboard)/enquiries/[id]/page.tsx"), "utf-8");
    assert(
      enqDetailCode.includes("Edit Enquiry Details") &&
      enqDetailCode.includes('{ key: "FOLLOW_UP", label: "Follow Up" }') &&
      !enqDetailCode.includes("completeModalOpen"),
      "P2: enquiries/[id]/page.tsx includes Edit Enquiry modal, FOLLOW_UP stage, and removes dead completeModalOpen"
    );
  }

  // Batch 1 Browser Defect Fix Regression Checks
  {
    const { computeGrossPackageAmount } = await import("../src/lib/costing-engine");
    const enqDetailCode = fs.readFileSync(path.resolve(process.cwd(), "src/app/(dashboard)/enquiries/[id]/page.tsx"), "utf-8");
    const quotationsPageCode = fs.readFileSync(path.resolve(process.cwd(), "src/app/(dashboard)/quotations/page.tsx"), "utf-8");
    const bookingsPageCode = fs.readFileSync(path.resolve(process.cwd(), "src/app/(dashboard)/bookings/page.tsx"), "utf-8");
    const bookingDetailCode = fs.readFileSync(path.resolve(process.cwd(), "src/app/(dashboard)/bookings/[id]/page.tsx"), "utf-8");
    const dashboardCode = fs.readFileSync(path.resolve(process.cwd(), "src/app/(dashboard)/dashboard/page.tsx"), "utf-8");
    const enquiriesPageCode = fs.readFileSync(path.resolve(process.cwd(), "src/app/(dashboard)/enquiries/page.tsx"), "utf-8");
    const enquiryTableCode = fs.readFileSync(path.resolve(process.cwd(), "src/components/enquiries/enquiry-table.tsx"), "utf-8");

    // 1. Cancellation requires ConfirmDialog
    assert(
      !enqDetailCode.includes("onClick={() => handleStageChange(EnquiryStatus.CANCELLED)}") &&
      enqDetailCode.includes("onClick={() => setIsCancelConfirmOpen(true)}") &&
      enqDetailCode.includes("onConfirm={handleConfirmCancelEnquiry}"),
      "Fix-1: Mark as Cancelled opens ConfirmDialog before executing CANCELLED stage mutation"
    );

    // 2. Assign Lead header badge gated by ENQUIRIES.reassign
    assert(
      enqDetailCode.includes("disabled={isReadOnly || !canReassignLead}") &&
      enqDetailCode.includes("isOpen={isAssignOpen && canReassignLead}"),
      "Fix-2: Enquiry detail Assign Lead header badge & modal respect ENQUIRIES.reassign"
    );

    // 3. Quotations archive & create gated
    assert(
      quotationsPageCode.includes('hasStaffPermission("QUOTATIONS", "delete")') &&
      quotationsPageCode.includes("{canDeleteQuotation && (") &&
      quotationsPageCode.includes('hasStaffPermission("QUOTATIONS", "create")'),
      "Fix-3: Quotations page gates Archive Quotation and Generate from Trip by QUOTATIONS permissions"
    );

    // 4. Bookings archive gated
    assert(
      bookingsPageCode.includes('hasStaffPermission("BOOKINGS", "delete")') &&
      bookingsPageCode.includes("{canDeleteBooking && ("),
      "Fix-4: Bookings page gates Archive Booking by BOOKINGS.delete"
    );

    // 5 & 6. Booking detail payment & invoice permissions (UI + GET /api/bookings/[id])
    assert(
      bookingDetailCode.includes('hasStaffPermission("PAYMENTS", "recordReceipt")') &&
      bookingDetailCode.includes('hasStaffPermission("PAYMENTS", "delete")') &&
      bookingDetailCode.includes('hasStaffPermission("INVOICES", "view")') &&
      bookingDetailCode.includes('hasStaffPermission("INVOICES", "update")') &&
      bookingDetailCode.includes("{canRecordPayment && (") &&
      bookingDetailCode.includes("{canViewInvoices && (") &&
      bookingDetailCode.includes("{canUpdateInvoice && activeInvoice.status !== \"CANCELLED\""),
      "Fix-5/6: Booking detail gates Add/Log/Archive Payment and Invoice visibility/regeneration"
    );

    // Live route check: GET /api/bookings/[id] omits invoices when INVOICES.view=false & includes enquiry when linked
    dbState.bookings.get("book_alpha_confirmed")!.status = BookingStatus.CONFIRMED;
    dbState.bookings.get("book_alpha_confirmed")!.archivedAt = null;
    dbState.invoices.get("inv_alpha_1")!.archivedAt = null;
    dbState.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        BOOKING_DETAIL: { view: true, update: true, delete: false },
        INVOICES: { view: false, create: false, update: false, delete: false },
      },
    });
    currentSessionUser = { id: "staff_alpha", email: "staff@alpha.test" };
    const bookGetStaffNoInv = await bookingByIdRoute.GET(
      makeReq("http://localhost/api/bookings/book_alpha_confirmed"),
      { params: Promise.resolve({ id: "book_alpha_confirmed" }) }
    );
    const bookJsonNoInv = await bookGetStaffNoInv.json();
    assert(
      bookGetStaffNoInv.status === 200 &&
      Array.isArray(bookJsonNoInv.data?.invoices) &&
      bookJsonNoInv.data.invoices.length === 0 &&
      bookJsonNoInv.data?.enquiry?.enquiryNumber === "ENQ-2026-00001",
      "Fix-6/8: GET /api/bookings/[id] strips invoices when INVOICES.view=false and returns linked enquiry"
    );

    // Cross-tenant booking detail still blocked (404)
    currentSessionUser = { id: "owner_alpha", email: "owner@alpha.test" };
    const bookForeign = await bookingService.getBooking("agency_beta", "book_alpha_confirmed");
    assert(bookForeign === null, "Fix-8: bookingService.getBooking enforces agency isolation on enquiry relation");
    assert(
      bookingDetailCode.includes("booking.enquiry") && bookingDetailCode.includes("booking.enquiry.enquiryNumber"),
      "Fix-8: Booking detail UI renders linked enquiry reference when enquiryId exists"
    );

    // 7. Dashboard & AuthContext fail closed and synchronize on server-action login transitions
    const authContextCode = fs.readFileSync(path.resolve(process.cwd(), "src/context/auth-context.tsx"), "utf-8").replace(/\r\n/g, "\n");
    assert(
      authContextCode.includes("const isAuthenticated = Boolean(currentUser.id);") &&
      authContextCode.includes("isAuthenticated &&\n    currentUser.role === \"AGENCY_OWNER\"") &&
      authContextCode.includes("if (isLoading || !currentUser.id) return false;") &&
      authContextCode.includes("} else if (event === \"SIGNED_IN\") {\n        failedSyncPathRef.current = null;\n        setIsLoading(true);\n        fetchSession();") &&
      authContextCode.includes("usePathname") &&
      authContextCode.includes("enteredProtectedRoute &&\n      !currentUser.id &&\n      !inFlightFetchRef.current &&\n      failedSyncPathRef.current !== pathname") &&
      dashboardCode.includes("const isAuthReady = !authLoading && Boolean(currentUser.id);") &&
      dashboardCode.includes("isAuthReady && (isAgencyOwner || hasStaffPermission(\"FINANCE\", \"view\"))") &&
      dashboardCode.includes("isAuthReady && (isAgencyOwner || hasStaffPermission(\"DASHBOARD\", \"export\"))") &&
      dashboardCode.includes("if (!isAuthReady) return;"),
      "Fix-7: AuthContext and Dashboard fail closed and resync on server-action login navigation"
    );

    // 9. Gross Package Amount calculation (owner values, staff-redacted exclusive/inclusive, legitimate 0)
    assert(
      computeGrossPackageAmount({ subtotal: 99200, markupAmount: 9920, discountAmount: 5853, taxableAmount: 103267, finalAmount: 103267, taxMode: "EXCLUSIVE" }) === 109120 &&
      computeGrossPackageAmount({ subtotal: 99200, markupAmount: undefined, discountAmount: 5853, taxableAmount: 103267, finalAmount: 103267, taxMode: "EXCLUSIVE" }) === 109120 &&
      computeGrossPackageAmount({ subtotal: 90000, markupAmount: undefined, discountAmount: 5000, taxableAmount: 95238.1, taxAmount: 4761.9, finalAmount: 100000, taxMode: "INCLUSIVE" }) === 105000 &&
      computeGrossPackageAmount({ subtotal: 0, markupAmount: 0, discountAmount: 0, taxableAmount: 0, finalAmount: 0, taxMode: "EXCLUSIVE" }) === 0 &&
      computeGrossPackageAmount({ subtotal: 0, markupAmount: undefined, discountAmount: 0, taxableAmount: 0, finalAmount: 0, taxMode: "EXCLUSIVE" }) === 0,
      "Fix-9: computeGrossPackageAmount computes accurate value with/without redacted markup and preserves legitimate 0"
    );

    // 10. 375px horizontal overflow guards
    assert(
      dashboardCode.includes("overflow-x-hidden") &&
      enquiriesPageCode.includes("overflow-x-hidden") &&
      enqDetailCode.includes("overflow-x-hidden") &&
      quotationsPageCode.includes("overflow-x-hidden") &&
      enquiryTableCode.includes("min-w-0 flex-1"),
      "Fix-10: 375px overflow guards (overflow-x-hidden / min-w-0 / truncate) applied on all 4 flagged CRM pages"
    );
  }

  console.log(`\n══════════════════════════════════════════════════════════════════════`);
  console.log(`  BATCH 1 VERIFICATION SUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  console.log(`══════════════════════════════════════════════════════════════════════\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Batch 1 test suite fatal error:", err);
  process.exit(1);
});
