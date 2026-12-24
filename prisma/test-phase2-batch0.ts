/**
 * YOUR TRAVEL DESK — PHASE 2, BATCH 0 VERIFICATION SUITE
 *
 * Purely in-memory mocked verification (zero DB writes, zero production/staging access).
 * Verifies all Batch 0 reliability & security fixes:
 *   1. Staff payment verification enforcement on POST /api/finance/customer-payments & recordCustomerPayment
 *   2. Staff financial redaction parity on GET /api/reports/export & GET /api/reports/pdf + archivedAt: null filters
 *   3. Active PublicShareLink portal URL resolution & elimination of broken /customer/trips/... links
 *   4. Hook-safe permission wrapper split across 6 dashboard pages, operations loading/readiness fixes, expense "general" normalization
 */

import fs from "fs";
import Module from "module";
import path from "path";
import { NextRequest } from "next/server";
import {
  AgencyStatus,
  BookingPaymentStatus,
  BookingStatus,
  PaymentMethod,
  PaymentStatus,
  PaymentType,
  Prisma,
  SubscriptionStatus,
  UserRole,
} from "@prisma/client";

type MockRecord = Record<string, any>;

let currentSessionUser: { id: string; email?: string } | null = null;

const capturedReportQueries: Record<string, any[]> = {
  booking: [],
  payment: [],
  enquiry: [],
  trip: [],
  supplierPayable: [],
  operationalExpense: [],
  customer: [],
};

const state = {
  users: new Map<string, any>(),
  permissionProfiles: new Map<string, any>(),
  bookings: new Map<string, MockRecord>(),
  payments: new Map<string, MockRecord>(),
  supplierPayables: [] as MockRecord[],
  supplierPayments: [] as MockRecord[],
  expenses: [] as MockRecord[],
  publicShareLinks: [] as MockRecord[],
  customerNotifications: [] as MockRecord[],
  documents: [] as MockRecord[],
  operationEvents: [] as MockRecord[],
  seq: 1,
};

function resetState() {
  state.users.clear();
  state.permissionProfiles.clear();
  state.bookings.clear();
  state.payments.clear();
  state.supplierPayables = [
    {
      id: "sp_1",
      agencyId: "agency_alpha",
      bookingId: "book_alpha_1",
      payableNumber: "SP-001",
      serviceType: "HOTEL",
      description: "Goa Resort",
      plannedAmount: 30000,
      actualAmount: 30000,
      paidAmount: 10000,
      outstandingAmount: 20000,
      dueDate: null,
      status: "PARTIAL",
      archivedAt: null,
      supplier: { name: "Sea Resort", type: "HOTEL" },
      trip: { title: "Goa Retreat" },
      booking: { id: "book_alpha_1", bookingNumber: "BKG-2026-0001", trip: { id: "trip_alpha_1", tripNumber: "TRP-2026-001", title: "Goa Retreat" } },
      payments: [],
    },
  ];
  state.supplierPayments = [];
  state.expenses = [
    {
      id: "exp_1",
      agencyId: "agency_alpha",
      bookingId: "book_alpha_1",
      expenseNumber: "EXP-001",
      category: "TRANSPORT",
      expenseDate: new Date(),
      amount: 5000,
      currency: "INR",
      description: "Airport transfers",
      receiptNumber: null,
      paidBy: "Ops",
      archivedAt: null,
      trip: { id: "trip_alpha_1", title: "Goa Retreat" },
      booking: { id: "book_alpha_1", bookingNumber: "BKG-2026-0001" },
    },
  ];
  state.publicShareLinks = [];
  state.customerNotifications = [];
  state.documents = [];
  state.operationEvents = [];
  state.seq = 1;
  for (const key of Object.keys(capturedReportQueries)) {
    capturedReportQueries[key] = [];
  }

  const agencyAlpha = {
    id: "agency_alpha",
    name: "Alpha Travels",
    email: "ops@alpha.test",
    phone: "9999999999",
    status: AgencyStatus.ACTIVE,
    subscriptions: [
      {
        status: SubscriptionStatus.ACTIVE,
        plan: { name: "Free" },
        trialStart: null,
        trialEnd: null,
        subscriptionEnd: null,
      },
    ],
  };

  state.users.set("owner_alpha", {
    id: "owner_alpha",
    email: "owner@alpha.test",
    name: "Alpha Owner",
    role: UserRole.AGENCY_OWNER,
    agencyId: "agency_alpha",
    isActive: true,
    deactivatedAt: null,
    agency: agencyAlpha,
  });

  state.users.set("staff_alpha", {
    id: "staff_alpha",
    email: "staff@alpha.test",
    name: "Alpha Staff",
    role: UserRole.AGENCY_STAFF,
    agencyId: "agency_alpha",
    isActive: true,
    deactivatedAt: null,
    sessionRevokedAt: null,
    deactivatedById: null,
    agency: agencyAlpha,
  });

  state.users.set("staff_alpha_2", {
    id: "staff_alpha_2",
    email: "staff2@alpha.test",
    name: "Alpha Staff Two",
    role: UserRole.AGENCY_STAFF,
    agencyId: "agency_alpha",
    isActive: true,
    deactivatedAt: null,
    sessionRevokedAt: null,
    deactivatedById: null,
    agency: agencyAlpha,
  });

  state.users.set("staff_beta", {
    id: "staff_beta",
    email: "staff@beta.test",
    name: "Beta Staff",
    role: UserRole.AGENCY_STAFF,
    agencyId: "agency_beta",
    isActive: true,
    deactivatedAt: null,
    sessionRevokedAt: null,
    deactivatedById: null,
    agency: {
      id: "agency_beta",
      name: "Beta Travels",
      email: "ops@beta.test",
      phone: "8888888888",
      status: AgencyStatus.ACTIVE,
      subscriptions: [{ status: SubscriptionStatus.ACTIVE, plan: { name: "Free" } }],
    },
  });

  state.users.set("platform_admin", {
    id: "platform_admin",
    email: "admin@tripdesk.test",
    name: "Platform Owner",
    role: UserRole.PLATFORM_OWNER,
    agencyId: null,
    isActive: true,
    deactivatedAt: null,
    sessionRevokedAt: null,
    deactivatedById: null,
    agency: null,
  });

  state.bookings.set("book_alpha_1", {
    id: "book_alpha_1",
    agencyId: "agency_alpha",
    bookingNumber: "BKG-2026-0001",
    customerId: "cust_alpha_1",
    tripId: "trip_alpha_1",
    quotationId: null,
    status: BookingStatus.CONFIRMED,
    paymentStatus: BookingPaymentStatus.UNPAID,
    totalAmount: new Prisma.Decimal(50000),
    paidAmount: new Prisma.Decimal(0),
    balanceAmount: new Prisma.Decimal(50000),
    currency: "INR",
    archivedAt: null,
    createdAt: new Date("2026-11-10T00:00:00Z"),
    travelStartDate: new Date("2026-12-10T00:00:00Z"),
    customer: { id: "cust_alpha_1", name: "Rohan Sharma", phone: "9876543210", email: "rohan@example.com" },
    trip: {
      id: "trip_alpha_1",
      title: "Goa Retreat",
      tripNumber: "TRP-2026-001",
      startDate: new Date("2026-12-10T00:00:00Z"),
      endDate: new Date("2026-12-15T00:00:00Z"),
      tripHotels: [{ hotel: { city: "Goa" } }],
    },
    tripOperation: null,
  });

  state.publicShareLinks.push(
    {
      id: "psl_revoked",
      agencyId: "agency_alpha",
      tripId: "trip_alpha_1",
      tokenHash: "psl_revoked_old",
      status: "REVOKED",
      revokedAt: new Date("2026-11-01T00:00:00Z"),
      createdAt: new Date("2026-11-01T00:00:00Z"),
    },
    {
      id: "psl_active",
      agencyId: "agency_alpha",
      tripId: "trip_alpha_1",
      tokenHash: "psl_active_alpha",
      status: "ACTIVE",
      revokedAt: null,
      createdAt: new Date("2026-11-15T00:00:00Z"),
    }
  );
}

const mockPrisma: any = {
  $queryRaw: async (query: any) => {
    const q = JSON.stringify(query);
    if (q.includes("information_schema.tables")) {
      return [{ exists: true }];
    }
    return [{ id: "ok" }];
  },
  __mockHasStaffPermissionProfileTable: true,
  __mockHasAgencyAuditLogsTable: true,
  agency: {
    findUnique: async ({ where }: any) =>
      where?.id === "agency_alpha"
        ? { id: "agency_alpha", name: "Alpha Travels", email: "ops@alpha.test", phone: "9999999999", logo: null, status: AgencyStatus.ACTIVE }
        : null,
    update: async ({ where, data }: any) => ({
      id: where.id,
      name: "Alpha Travels",
      logo: data.logo ?? null,
    }),
  },
  agencyTaxProfile: {
    findUnique: async () => null,
    upsert: async ({ create }: any) => ({ id: "tax_prof_1", ...create }),
  },
  taxRate: {
    findFirst: async () => ({ id: "tr_5", name: "GST 5%", rate: new Prisma.Decimal(5), isActive: true }),
  },
  user: {
    findUnique: async ({ where }: any) => {
      if (where?.id) return state.users.get(where.id) || null;
      if (where?.email) {
        return Array.from(state.users.values()).find((u) => u.email === where.email) || null;
      }
      return null;
    },
    findFirst: async ({ where }: any) => {
      for (const u of state.users.values()) {
        if (where?.id && u.id !== where.id) continue;
        if (where?.agencyId && u.agencyId !== where.agencyId) continue;
        if (where?.role && u.role !== where.role) continue;
        return u;
      }
      return null;
    },
    update: async ({ where, data }: any) => {
      const existing = state.users.get(where?.id);
      if (!existing) throw new Error("User not found");
      const updated = { ...existing, ...data };
      state.users.set(where.id, updated);
      return updated;
    },
  },
  staffPermissionProfile: {
    findUnique: async ({ where }: any) => {
      const p = state.permissionProfiles.get(where?.userId);
      return p || null;
    },
    upsert: async ({ where, create, update }: any) => {
      const rec = { userId: where.userId, agencyId: create.agencyId, permissions: update?.permissions ?? create.permissions };
      state.permissionProfiles.set(where.userId, rec);
      return rec;
    },
  },
  booking: {
    findFirst: async ({ where, include }: any) => {
      for (const b of state.bookings.values()) {
        if (where?.id && b.id !== where.id) continue;
        if (where?.agencyId && b.agencyId !== where.agencyId) continue;
        if (where?.archivedAt === null && b.archivedAt !== null) continue;
        if (!include) return b;
        return {
          ...b,
          quotation: null,
          invoices: [],
          tripOperation: null,
          payments: Array.from(state.payments.values()).filter((p) => p.bookingId === b.id && !p.archivedAt),
          supplierPayables: state.supplierPayables.filter((sp) => sp.bookingId === b.id && !sp.archivedAt),
          supplierPayments: state.supplierPayments.filter((sp) => sp.bookingId === b.id && !sp.archivedAt),
          expenses: state.expenses.filter((e) => e.bookingId === b.id && !e.archivedAt),
        };
      }
      return null;
    },
    findUnique: async ({ where, include }: any) => {
      const b = state.bookings.get(where?.id);
      if (!b) return null;
      if (include?.payments || include?.invoices) {
        const payWhere = typeof include.payments === "object" ? include.payments.where : undefined;
        return {
          ...b,
          payments: Array.from(state.payments.values()).filter((p) => {
            if (p.bookingId !== b.id) return false;
            if (payWhere?.archivedAt === null && p.archivedAt !== null) return false;
            if (payWhere?.status?.in && !payWhere.status.in.includes(p.status)) return false;
            return true;
          }),
          invoices: [],
        };
      }
      return b;
    },
    findUniqueOrThrow: async ({ where }: any) => {
      const b = state.bookings.get(where?.id);
      if (!b) throw new Error("Booking not found");
      return {
        ...b,
        payments: Array.from(state.payments.values()).filter((p) => p.bookingId === b.id && !p.archivedAt),
      };
    },
    findMany: async ({ where }: any) => {
      capturedReportQueries.booking.push(where);
      return Array.from(state.bookings.values()).filter((b) => {
        if (where?.agencyId && b.agencyId !== where.agencyId) return false;
        if (where?.archivedAt === null && b.archivedAt !== null) return false;
        if (where?.status?.in && !where.status.in.includes(b.status)) return false;
        if (where?.balanceAmount?.gt !== undefined && Number(b.balanceAmount) <= where.balanceAmount.gt) return false;
        return true;
      });
    },
    update: async ({ where, data }: any) => {
      const b = state.bookings.get(where?.id);
      if (!b) throw new Error("Booking not found");
      Object.assign(b, data);
      return b;
    },
  },
  invoice: {
    findFirst: async () => null,
  },
  payment: {
    findFirst: async ({ where }: any) => {
      for (const p of state.payments.values()) {
        if (where?.agencyId && p.agencyId !== where.agencyId) continue;
        if (where?.bookingId && p.bookingId !== where.bookingId) continue;
        if (where?.archivedAt === null && p.archivedAt !== null) continue;
        if (where?.status?.not && p.status === where.status.not) continue;
        if (where?.referenceNumber && p.referenceNumber !== where.referenceNumber) continue;
        return p;
      }
      return null;
    },
    findMany: async ({ where }: any) => {
      capturedReportQueries.payment.push(where);
      return Array.from(state.payments.values()).filter((p) => {
        if (where?.bookingId && p.bookingId !== where.bookingId) return false;
        if (where?.agencyId && p.agencyId !== where.agencyId) return false;
        if (where?.archivedAt === null && p.archivedAt !== null) return false;
        if (where?.status?.in && !where.status.in.includes(p.status)) return false;
        return true;
      });
    },
    create: async ({ data }: any) => {
      const id = `pay_${state.seq++}`;
      const rec = { id, archivedAt: null, refundedAmount: 0, ...data };
      state.payments.set(id, rec);
      return rec;
    },
  },
  enquiry: {
    findMany: async ({ where }: any) => {
      capturedReportQueries.enquiry.push(where);
      return [];
    },
  },
  trip: {
    findFirst: async ({ where }: any) => {
      if (where?.id === "trip_alpha_1" && where?.agencyId === "agency_alpha") {
        return {
          id: "trip_alpha_1",
          agencyId: "agency_alpha",
          customerId: "cust_alpha_1",
          title: "Goa Retreat",
          startDate: new Date("2026-12-10T00:00:00Z"),
          endDate: new Date("2026-12-15T00:00:00Z"),
          status: "COMPLETED",
          customer: { id: "cust_alpha_1", name: "Rohan Sharma", phone: "9876543210", email: "rohan@example.com" },
          bookings: [{ id: "book_alpha_1" }],
          feedbacks: [],
        };
      }
      return null;
    },
    findMany: async ({ where }: any) => {
      capturedReportQueries.trip.push(where);
      return [
        {
          id: "trip_alpha_1",
          agencyId: "agency_alpha",
          customerId: "cust_alpha_1",
          title: "Goa Retreat",
          status: "BOOKED",
          startDate: new Date("2026-12-10T00:00:00Z"),
          endDate: new Date("2026-12-15T00:00:00Z"),
          tripHotels: [{ hotel: { city: "Goa" } }],
          bookings: [{ id: "book_alpha_1", totalAmount: 50000, status: BookingStatus.CONFIRMED }],
          supplierPayables: [{ actualAmount: 30000, plannedAmount: 30000 }],
          customer: { id: "cust_alpha_1", name: "Rohan Sharma", phone: "9876543210", email: "rohan@example.com" },
          feedbacks: [],
        },
      ];
    },
  },
  supplierPayable: {
    findMany: async ({ where }: any) => {
      capturedReportQueries.supplierPayable.push(where);
      return state.supplierPayables.filter((sp) => !sp.archivedAt && (!where?.agencyId || sp.agencyId === where.agencyId));
    },
  },
  supplierPayment: {
    findMany: async ({ where }: any) => {
      return state.supplierPayments.filter((sp) => !sp.archivedAt && (!where?.agencyId || sp.agencyId === where.agencyId));
    },
  },
  operationalExpense: {
    findMany: async ({ where }: any) => {
      capturedReportQueries.operationalExpense.push(where);
      return state.expenses.filter((e) => !e.archivedAt && (!where?.agencyId || e.agencyId === where.agencyId));
    },
  },
  tripOperation: {
    findMany: async () => [],
    findFirst: async () => null,
  },
  operationalIssue: {
    findMany: async () => [],
  },
  quotationPaymentMilestone: {
    findMany: async () => [],
  },
  customer: {
    findFirst: async ({ where }: any) => {
      if (where?.id === "cust_alpha_1" && where?.agencyId === "agency_alpha") {
        return {
          id: "cust_alpha_1",
          agencyId: "agency_alpha",
          name: "Rohan Sharma",
          phone: "9876543210",
          email: "rohan@example.com",
          notificationPreference: null,
        };
      }
      return null;
    },
    findMany: async ({ where }: any) => {
      capturedReportQueries.customer.push(where);
      return [];
    },
  },
  customerNotificationPreference: {
    findUnique: async () => null,
  },
  publicShareLink: {
    findFirst: async ({ where }: any) => {
      return (
        state.publicShareLinks.find(
          (l) =>
            l.agencyId === where?.agencyId &&
            l.tripId === where?.tripId &&
            l.status === where?.status &&
            l.revokedAt === null
        ) || null
      );
    },
  },
  agencyCommunicationSetting: {
    findUnique: async () => ({
      agencyId: "agency_alpha",
      emailEnabled: true,
      whatsappEnabled: true,
      autoBookingConfirmation: true,
      autoPaymentReceipts: true,
      autoPaymentReminders: true,
      autoTravelReminders: true,
      autoFeedbackRequests: true,
      paymentReminderDays: 3,
      travelReminderDays: 2,
    }),
  },
  customerNotification: {
    findFirst: async () => null,
    create: async ({ data }: any) => {
      const rec = { id: `cn_${state.seq++}`, createdAt: new Date(), ...data };
      state.customerNotifications.push(rec);
      return rec;
    },
    update: async ({ where, data }: any) => {
      const idx = state.customerNotifications.findIndex((n) => n.id === where.id);
      if (idx >= 0) Object.assign(state.customerNotifications[idx], data);
      return state.customerNotifications[idx] || data;
    },
  },
  travelDocument: {
    count: async () => state.documents.length,
    findMany: async () => state.documents,
  },
  operationEvent: {
    create: async ({ data }: any) => {
      state.operationEvents.push(data);
      return { id: `oe_${state.seq++}`, ...data };
    },
  },
  agencyAuditLog: {
    create: async () => ({ id: "audit_1" }),
  },
};

mockPrisma.$transaction = async (fn: any) => fn(mockPrisma);

// Hook require before importing app modules
const moduleProto = (Module as any).prototype;
const originalRequire = moduleProto.require;
moduleProto.require = function (this: unknown, id: string, ...args: unknown[]) {
  if (id === "server-only") return {};
  if (id === "@/lib/supabase/server" || id.endsWith("\\lib\\supabase\\server") || id.endsWith("/lib/supabase/server")) {
    return {
      createClient: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: currentSessionUser },
            error: currentSessionUser ? null : { message: "No active session" },
          }),
        },
      }),
    };
  }
  if (id === "@/lib/supabase/admin" || id.endsWith("\\lib\\supabase\\admin") || id.endsWith("/lib/supabase/admin")) {
    return {
      revokeAuthUserSessionsAndBan: async () => ({ invoked: true }),
      unbanAuthUser: async () => ({ invoked: true }),
      getAdminClient: () => ({
        storage: {
          listBuckets: async () => ({ data: [{ name: "agency-assets" }], error: null }),
          createBucket: async () => ({ data: {}, error: null }),
          from: () => ({
            upload: async (_path: string) => ({ error: null }),
            getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.example.test/${p}` } }),
            remove: async () => ({ error: null }),
          }),
        },
      }),
    };
  }
  const res = originalRequire.apply(this, [id, ...args]);
  if (id === "@/lib/prisma" || id.endsWith("\\lib\\prisma") || id.endsWith("/lib/prisma")) {
    Object.assign(res.prisma, mockPrisma);
    Object.assign(res.default, mockPrisma);
  }
  return res;
};

let passed = 0;
let failed = 0;
function assert(cond: boolean, label: string, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ [PASS] ${label}`);
  } else {
    failed++;
    console.error(`  ✗ [FAIL] ${label}${detail ? ` -> ${detail}` : ""}`);
  }
}

function makeReq(url: string, method = "GET", body?: Record<string, unknown>) {
  return new NextRequest(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function run() {
  const { default: prisma } = await import("../src/lib/prisma");
  Object.assign(prisma, mockPrisma);

  const { resetStaffPermissionTableCacheForTesting } = await import("../src/lib/services/staff-permission-service");
  resetStaffPermissionTableCacheForTesting();

  const { resolveActiveTripPortalUrl } = await import("../src/lib/services/portal-link-helper");
  const { customerNotificationService } = await import("../src/lib/services/customer-notification-service");
  const { travelDocumentService } = await import("../src/lib/services/travel-document-service");
  const { financeService } = await import("../src/lib/services/finance-service");
  const { reportingService } = await import("../src/lib/services/reporting-service");

  const customerPaymentsRoute = await import("../src/app/api/finance/customer-payments/route");
  const financeSummaryRoute = await import("../src/app/api/finance/summary/route");
  const bookingFinanceRoute = await import("../src/app/api/finance/bookings/[id]/route");
  const supplierPayablesRoute = await import("../src/app/api/finance/supplier-payables/route");
  const supplierPaymentsRoute = await import("../src/app/api/finance/supplier-payments/route");
  const opsFinancialRoute = await import("../src/app/api/operations/analytics/financial/route");
  const reportsRoute = await import("../src/app/api/reports/route");
  const reportsExportRoute = await import("../src/app/api/reports/export/route");
  const reportsPdfRoute = await import("../src/app/api/reports/pdf/route");
  const memberPermissionsRoute = await import("../src/app/api/team/members/[id]/permissions/route");
  const memberDeactivateRoute = await import("../src/app/api/team/members/[id]/deactivate/route");
  const memberReactivateRoute = await import("../src/app/api/team/members/[id]/reactivate/route");
  const taxProfileRoute = await import("../src/app/api/agency/tax-profile/route");
  const agencyLogoRoute = await import("../src/app/api/agency/logo/route");

  console.log("\n=== Batch 0 Tests: Staff Payment Verification Enforcement ===");
  resetState();
  currentSessionUser = { id: "staff_alpha", email: "staff@alpha.test" };
  state.permissionProfiles.set("staff_alpha", {
    userId: "staff_alpha",
    permissions: { PAYMENTS: { view: true, recordReceipt: true } },
  });

  {
    const res = await customerPaymentsRoute.POST(
      makeReq("http://localhost/api/finance/customer-payments", "POST", {
        bookingId: "book_alpha_1",
        amount: 10000,
        paymentMethod: PaymentMethod.UPI,
        paymentType: PaymentType.ADVANCE,
      })
    );
    const json = await res.json();
    const bkg = state.bookings.get("book_alpha_1")!;
    assert(
      res.status === 201 &&
        json?.data?.status === PaymentStatus.PENDING &&
        json?.data?.receivedBy === "staff_alpha" &&
        Number(bkg.paidAmount) === 0 &&
        Number(bkg.balanceAmount) === 50000,
      "POST /api/finance/customer-payments forces PENDING status & 0 settled booking impact for AGENCY_STAFF",
      `status=${res.status}, payStatus=${json?.data?.status}, paid=${bkg.paidAmount}`
    );
  }

  {
    currentSessionUser = { id: "owner_alpha", email: "owner@alpha.test" };
    const res = await customerPaymentsRoute.POST(
      makeReq("http://localhost/api/finance/customer-payments", "POST", {
        bookingId: "book_alpha_1",
        amount: 15000,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentType: PaymentType.PARTIAL,
      })
    );
    const json = await res.json();
    const bkg = state.bookings.get("book_alpha_1")!;
    assert(
      res.status === 201 &&
        json?.data?.status === PaymentStatus.COMPLETED &&
        Number(bkg.paidAmount) === 15000 &&
        Number(bkg.balanceAmount) === 35000,
      "POST /api/finance/customer-payments settles COMPLETED immediately for AGENCY_OWNER",
      `status=${res.status}, payStatus=${json?.data?.status}, paid=${bkg.paidAmount}`
    );
  }

  console.log("\n=== Batch 0 Tests: Reports Export Redaction & archivedAt Filters ===");
  resetState();
  currentSessionUser = { id: "staff_alpha", email: "staff@alpha.test" };
  state.permissionProfiles.set("staff_alpha", {
    userId: "staff_alpha",
    permissions: { REPORTS: { view: true, export: true } },
  });

  {
    const payablesRes = await reportsExportRoute.GET(
      makeReq("http://localhost/api/reports/export?type=PAYABLES&preset=THIS_MONTH")
    );
    assert(payablesRes.status === 403, "GET /api/reports/export?type=PAYABLES blocks AGENCY_STAFF with 403");

    const overviewRes = await reportsExportRoute.GET(
      makeReq("http://localhost/api/reports/export?type=OVERVIEW&preset=THIS_MONTH")
    );
    const overviewCsv = await overviewRes.text();
    assert(
      overviewRes.status === 200 &&
        overviewCsv.includes("Gross Booking Value") &&
        !overviewCsv.includes("Gross Profit") &&
        !overviewCsv.includes("Gross Margin %") &&
        !overviewCsv.includes("Supplier Payables") &&
        !overviewCsv.includes("Operational Expenses"),
      "GET /api/reports/export?type=OVERVIEW redacts margin, expense & payable rows for AGENCY_STAFF"
    );

    const destRes = await reportsExportRoute.GET(
      makeReq("http://localhost/api/reports/export?type=DESTINATIONS&preset=THIS_MONTH")
    );
    const destCsv = await destRes.text();
    assert(
      destRes.status === 200 &&
        destCsv.includes("Gross Revenue") &&
        !destCsv.includes("Gross Profit") &&
        !destCsv.includes("Margin %"),
      "GET /api/reports/export?type=DESTINATIONS redacts profit & margin columns for AGENCY_STAFF"
    );

    const pdfRes = await reportsPdfRoute.GET(
      makeReq("http://localhost/api/reports/pdf?preset=THIS_MONTH")
    );
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert(
      pdfRes.status === 200 && pdfBuf.subarray(0, 5).toString("utf8") === "%PDF-",
      "GET /api/reports/pdf succeeds for authorized staff with redacted financial mode"
    );

    const ownerCsvRes = await reportingService.generateReportsCSV(
      "agency_alpha",
      { preset: "THIS_MONTH" },
      "OVERVIEW",
      { redactFinancials: false }
    );
    assert(
      ownerCsvRes.csv.includes("Gross Profit") && ownerCsvRes.csv.includes("Supplier Payables"),
      "Owner CSV export preserves Gross Profit & Supplier Payables metrics"
    );

    const archivedChecked = Object.values(capturedReportQueries).every(
      (list) => list.length > 0 && list.every((w) => w?.archivedAt === null)
    );
    assert(archivedChecked, "reportingService.getAgencyBIReport applies archivedAt: null across all report queries");
  }

  console.log("\n=== Batch 0 Tests (Decision 1): Granular Staff Permissions & No Owner-Only Boundaries ===");
  resetState();
  {
    currentSessionUser = { id: "staff_alpha", email: "staff@alpha.test" };

    // Case 1: FINANCE.view ONLY (no commercialMargins, no supplierDisbursements)
    state.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        FINANCE: { view: true, commercialMargins: false, supplierDisbursements: false },
        REPORTS: { view: true, export: true },
        BOOKINGS: { view: true },
      },
    });

    const summaryViewOnly = await (
      await financeSummaryRoute.GET(makeReq("http://localhost/api/finance/summary?preset=LAST_30_DAYS"))
    ).json();
    const bkgFinViewOnly = await (
      await bookingFinanceRoute.GET(makeReq("http://localhost/api/finance/bookings/book_alpha_1"), {
        params: Promise.resolve({ id: "book_alpha_1" }),
      })
    ).json();
    const payablesViewOnlyRes = await supplierPayablesRoute.GET(
      makeReq("http://localhost/api/finance/supplier-payables")
    );
    const suppPayViewOnlyRes = await supplierPaymentsRoute.GET(
      makeReq("http://localhost/api/finance/supplier-payments")
    );
    const opsFinViewOnlyRes = await opsFinancialRoute.GET(
      makeReq("http://localhost/api/operations/analytics/financial")
    );
    const repViewOnly = await (
      await reportsRoute.GET(makeReq("http://localhost/api/reports?preset=THIS_MONTH"))
    ).json();

    assert(
      summaryViewOnly?.success === true &&
        summaryViewOnly?.data?.kpis?.totalSales === 50000 &&
        summaryViewOnly?.data?.kpis?.grossProfit === undefined &&
        summaryViewOnly?.data?.kpis?.supplierPayable === undefined &&
        summaryViewOnly?.data?.profitability?.grossProfit === undefined &&
        summaryViewOnly?.data?.profitability?.profitMarginPercent === undefined &&
        summaryViewOnly?.data?.profitability?.supplierCost === undefined &&
        summaryViewOnly?.data?.supplierPayables === undefined &&
        bkgFinViewOnly?.data?.grossMargin === undefined &&
        payablesViewOnlyRes.status === 403 &&
        suppPayViewOnlyRes.status === 403 &&
        opsFinViewOnlyRes.status === 403 &&
        repViewOnly?.data?.kpis?.grossProfit === undefined,
      "FINANCE.view alone does NOT expose commercial margins or supplier payables/disbursements"
    );

    // Case 2: FINANCE.view + FINANCE.commercialMargins (without supplierDisbursements)
    state.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        FINANCE: { view: true, commercialMargins: true, supplierDisbursements: false },
        REPORTS: { view: true, export: true },
        BOOKINGS: { view: true },
      },
    });

    const summaryMarginsOnly = await (
      await financeSummaryRoute.GET(makeReq("http://localhost/api/finance/summary?preset=LAST_30_DAYS"))
    ).json();
    const opsFinMarginsOnlyRes = await opsFinancialRoute.GET(
      makeReq("http://localhost/api/operations/analytics/financial")
    );
    const repMarginsCsv = await (
      await reportsExportRoute.GET(makeReq("http://localhost/api/reports/export?type=OVERVIEW&preset=THIS_MONTH"))
    ).text();
    const payablesStillBlocked = await supplierPayablesRoute.GET(
      makeReq("http://localhost/api/finance/supplier-payables")
    );
    const payablesCsvStillBlocked = await reportsExportRoute.GET(
      makeReq("http://localhost/api/reports/export?type=PAYABLES&preset=THIS_MONTH")
    );

    assert(
      summaryMarginsOnly?.data?.kpis?.grossProfit === 15000 &&
        summaryMarginsOnly?.data?.profitability?.grossProfit === 15000 &&
        summaryMarginsOnly?.data?.kpis?.supplierPayable === undefined &&
        opsFinMarginsOnlyRes.status === 200 &&
        repMarginsCsv.includes("Gross Profit") &&
        !repMarginsCsv.includes("Supplier Payables") &&
        payablesStillBlocked.status === 403 &&
        payablesCsvStillBlocked.status === 403,
      "FINANCE.commercialMargins grants margins & profit telemetry while preserving supplierDisbursements boundary"
    );

    // Case 3: Full Finance + Reports delegation (FINANCE.view + commercialMargins + supplierDisbursements + REPORTS.view/export)
    state.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        FINANCE: { view: true, commercialMargins: true, supplierDisbursements: true },
        REPORTS: { view: true, export: true },
        BOOKINGS: { view: true },
      },
    });

    const summaryFull = await (
      await financeSummaryRoute.GET(makeReq("http://localhost/api/finance/summary?preset=LAST_30_DAYS"))
    ).json();
    const payablesAllowedRes = await supplierPayablesRoute.GET(
      makeReq("http://localhost/api/finance/supplier-payables")
    );
    const suppPayAllowedRes = await supplierPaymentsRoute.GET(
      makeReq("http://localhost/api/finance/supplier-payments")
    );
    const repFullJson = await (
      await reportsRoute.GET(makeReq("http://localhost/api/reports?preset=THIS_MONTH"))
    ).json();
    const payablesCsvAllowed = await reportsExportRoute.GET(
      makeReq("http://localhost/api/reports/export?type=PAYABLES&preset=THIS_MONTH")
    );

    assert(
      summaryFull?.data?.kpis?.grossProfit === 15000 &&
        summaryFull?.data?.kpis?.supplierPayable === 30000 &&
        summaryFull?.data?.supplierPayables?.items?.length === 1 &&
        payablesAllowedRes.status === 200 &&
        suppPayAllowedRes.status === 200 &&
        repFullJson?.data?.kpis?.grossProfit === 15000 &&
        repFullJson?.data?.kpis?.supplierPayables === 30000 &&
        payablesCsvAllowed.status === 200,
      "Fully delegated staff receives complete unredacted finance, profit, and payables access without owner-only blocks"
    );

    const modalSrc = fs.readFileSync(path.join(process.cwd(), "src/components/team/staff-permissions-modal.tsx"), "utf8");
    const uiFilesNoHardcodedOwnerGates = [
      "src/app/(dashboard)/finance/page.tsx",
      "src/app/(dashboard)/payments/page.tsx",
      "src/app/(dashboard)/dashboard/page.tsx",
      "src/components/dashboard/revenue-chart.tsx",
      "src/app/(dashboard)/operations/analytics/page.tsx",
    ];
    assert(
      modalSrc.includes("CAPABILITY_ACTION_LABELS") &&
        modalSrc.includes("commercialMargins") &&
        modalSrc.includes("supplierDisbursements") &&
        uiFilesNoHardcodedOwnerGates.every((rel) => {
          const s = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
          return !s.includes("restricted to Agency Owners") && !s.includes("reserved for Agency Owners");
        }),
      "StaffPermissionsModal exposes commercialMargins & supplierDisbursements toggles and UI removes hardcoded owner-only boundaries"
    );
  }

  console.log("\n=== Batch 0 Tests (Decision 2): Booking-Attributed Profit Trend Calculation ===");
  resetState();
  {
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const yesterday = new Date(now.getTime() - 86400000);
    const yesterdayStr = yesterday.toISOString().slice(0, 10);

    state.bookings.clear();
    // Day 1 (yesterday): Positive profit booking (50k rev - 30k payable - 5k expense = +15k) + no-cost booking (12k rev - 0 = +12k) -> total +27k
    state.bookings.set("b_pos", {
      id: "b_pos",
      agencyId: "agency_alpha",
      bookingNumber: "BKG-POS",
      customerId: "cust_alpha_1",
      tripId: "trip_alpha_1",
      status: BookingStatus.CONFIRMED,
      paymentStatus: BookingPaymentStatus.UNPAID,
      totalAmount: new Prisma.Decimal(50000),
      paidAmount: new Prisma.Decimal(0),
      balanceAmount: new Prisma.Decimal(50000),
      archivedAt: null,
      createdAt: yesterday,
      customer: { id: "cust_alpha_1", name: "Rohan", phone: "9876543210", email: "r@test.com" },
      trip: { id: "trip_alpha_1", title: "Goa", tripHotels: [] },
      supplierPayables: [
        { id: "sp_pos_1", actualAmount: 30000, plannedAmount: 30000, status: "PARTIAL", archivedAt: null },
        { id: "sp_pos_cancelled", actualAmount: 99999, plannedAmount: 99999, status: "CANCELLED", archivedAt: null },
      ],
      expenses: [{ id: "exp_pos_1", amount: 5000, archivedAt: null }],
    });
    state.bookings.set("b_nocost", {
      id: "b_nocost",
      agencyId: "agency_alpha",
      bookingNumber: "BKG-NOCOST",
      customerId: "cust_alpha_1",
      tripId: "trip_alpha_1",
      status: BookingStatus.CONFIRMED,
      paymentStatus: BookingPaymentStatus.UNPAID,
      totalAmount: new Prisma.Decimal(12000),
      paidAmount: new Prisma.Decimal(0),
      balanceAmount: new Prisma.Decimal(12000),
      archivedAt: null,
      createdAt: yesterday,
      customer: { id: "cust_alpha_1", name: "Rohan", phone: "9876543210", email: "r@test.com" },
      trip: { id: "trip_alpha_1", title: "Goa", tripHotels: [] },
      supplierPayables: [],
      expenses: [],
    });
    // Day 2 (today): Negative profit booking (20k rev - 22k payable - 3k expense = -5k loss)
    state.bookings.set("b_neg", {
      id: "b_neg",
      agencyId: "agency_alpha",
      bookingNumber: "BKG-NEG",
      customerId: "cust_alpha_1",
      tripId: "trip_alpha_1",
      status: BookingStatus.CONFIRMED,
      paymentStatus: BookingPaymentStatus.UNPAID,
      totalAmount: new Prisma.Decimal(20000),
      paidAmount: new Prisma.Decimal(0),
      balanceAmount: new Prisma.Decimal(20000),
      archivedAt: null,
      createdAt: now,
      customer: { id: "cust_alpha_1", name: "Rohan", phone: "9876543210", email: "r@test.com" },
      trip: { id: "trip_alpha_1", title: "Goa", tripHotels: [] },
      supplierPayables: [{ id: "sp_neg_1", actualAmount: 0, plannedAmount: 22000, status: "PENDING", archivedAt: null }],
      expenses: [{ id: "exp_neg_1", amount: 3000, archivedAt: null }],
    });
    // Unlinked general agency overhead (MUST NOT reduce booking-attributed revenueTrend)
    state.expenses.push({ id: "exp_overhead", agencyId: "agency_alpha", bookingId: null, amount: 40000, archivedAt: null });

    const trendReport = await reportingService.getAgencyBIReport("agency_alpha", {
      preset: "CUSTOM_RANGE",
      startDate: yesterdayStr,
      endDate: todayStr,
    });
    const yPoint = trendReport.revenueTrend.find((p) => p.dateKey === yesterdayStr);
    const tPoint = trendReport.revenueTrend.find((p) => p.dateKey === todayStr);

    assert(
      yPoint?.bookingValue === 62000 &&
        yPoint?.grossProfit === 27000 &&
        tPoint?.bookingValue === 20000 &&
        tPoint?.grossProfit === -5000,
      "buildRevenueTimeSeries computes booking-attributed profit (handles positive, negative loss, missing costs & excludes unlinked overhead)",
      `yesterday=${yPoint?.grossProfit}, today=${tPoint?.grossProfit}`
    );
  }

  console.log("\n=== Batch 0 Tests (Decision 4): Finance CSV Formula-Injection Sanitization ===");
  resetState();
  {
    const injBooking = state.bookings.get("book_alpha_1")!;
    injBooking.customer = { id: "cust_inj", name: "=HYPERLINK(\"http://evil.test\")", phone: "+91-9876543210", email: "inj@test.com" };
    injBooking.bookingNumber = "@BKG-001";
    injBooking.totalAmount = new Prisma.Decimal(20000);
    injBooking.balanceAmount = new Prisma.Decimal(20000);
    // Negative profit scenario: 20k sales - 30k payable - 5k expense = -15000 profit, -5000 net cash
    state.payments.set("pay_neg_test", {
      id: "pay_neg_test",
      agencyId: "agency_alpha",
      bookingId: "book_alpha_1",
      paymentNumber: "-PAY-CMD",
      amount: new Prisma.Decimal(10000),
      refundedAmount: new Prisma.Decimal(0),
      paymentMethod: "UPI",
      paymentDate: new Date(),
      status: PaymentStatus.COMPLETED,
      archivedAt: null,
      customer: { name: "\t=cmd|' /C calc'!A0" },
      booking: { bookingNumber: "BKG-2026-0001" },
    });
    state.supplierPayables[0].description = "-2+3";
    state.supplierPayables[0].supplier = { name: "\r+SUM(1,2)" };
    state.expenses = [
      {
        id: "exp_loss",
        agencyId: "agency_alpha",
        bookingId: "book_alpha_1",
        expenseNumber: "EXP-LOSS",
        category: "OPERATIONAL",
        expenseDate: new Date(),
        amount: 15000,
        currency: "INR",
        description: "=1+1",
        receiptNumber: null,
        paidBy: "Ops",
        archivedAt: null,
        trip: { id: "trip_alpha_1", title: "Goa Retreat" },
        booking: { id: "book_alpha_1", bookingNumber: "BKG-2026-0001" },
      },
    ];

    const finCsv = await financeService.generateFinanceCsv("agency_alpha", { preset: "LAST_30_DAYS" });
    assert(
      finCsv.includes(`"'=HYPERLINK(""http://evil.test"")"`) &&
        finCsv.includes(`"'+91-9876543210"`) &&
        finCsv.includes(`"'@BKG-001"`) &&
        finCsv.includes(`"'-2+3"`) &&
        finCsv.includes(`"'\t=cmd|' /C calc'!A0"`) &&
        finCsv.includes(`"'\r+SUM(1,2)"`) &&
        finCsv.includes(`"-25000"`) &&
        finCsv.includes(`"-15000"`),
      "generateFinanceCsv neutralizes dangerous formula prefixes (=,+,-,@,tab,CR) while preserving legitimate negative numbers"
    );
  }

  console.log("\n=== Batch 0 Tests: Portal Links & Broken /customer/trips/... Elimination ===");
  resetState();
  {
    const activeUrl = await resolveActiveTripPortalUrl("agency_alpha", "trip_alpha_1", "#documents");
    const foreignUrl = await resolveActiveTripPortalUrl("agency_beta", "trip_alpha_1", "#documents");
    const missingUrl = await resolveActiveTripPortalUrl("agency_alpha", "trip_missing");
    assert(
      activeUrl === "/trip/psl_active_alpha#documents" && foreignUrl === null && missingUrl === null,
      "resolveActiveTripPortalUrl returns active token path scoped to agency and null when missing"
    );

    await customerNotificationService.notifyTripStatusChange("agency_alpha", "trip_alpha_1", "COMPLETED");
    const latestNotif = state.customerNotifications[state.customerNotifications.length - 1];
    assert(
      latestNotif?.linkUrl === "/trip/psl_active_alpha#feedback",
      "customerNotificationService emits /trip/<token>#feedback instead of retired /customer/trips/..."
    );

    state.documents = [
      {
        id: "doc_1",
        documentNumber: "BC-2026-0001",
        documentType: "BOOKING_CONFIRMATION",
        status: "ISSUED",
        title: "Booking Confirmation",
        version: 1,
        isLatest: true,
        supersedesDocumentId: null,
        bookingId: "book_alpha_1",
        booking: { id: "book_alpha_1", bookingNumber: "BKG-2026-0001" },
        tripId: "trip_alpha_1",
        trip: {
          id: "trip_alpha_1",
          tripNumber: "TRP-2026-001",
          title: "Goa Retreat",
          publicShareLinks: [{ tokenHash: "psl_active_alpha" }],
        },
        customerId: "cust_alpha_1",
        customer: { id: "cust_alpha_1", name: "Rohan Sharma", phone: "9876543210", email: "rohan@example.com" },
        supplierId: null,
        supplier: null,
        issuedAt: new Date(),
        revokedAt: null,
        revokedReason: null,
        generatedAt: new Date(),
        createdAt: new Date(),
      },
    ];
    const docList = await travelDocumentService.listDocuments("agency_alpha", { page: 1, limit: 20 });
    assert(
      docList.data[0]?.activeShareToken === "psl_active_alpha",
      "travelDocumentService.listDocuments exposes activeShareToken for WhatsApp portal sharing"
    );

    const filesToCheck = [
      "src/lib/services/communication-service.ts",
      "src/lib/services/customer-notification-service.ts",
      "src/app/(dashboard)/bookings/[id]/page.tsx",
      "src/app/(dashboard)/documents/page.tsx",
    ];
    const zeroLegacyLinks = filesToCheck.every((rel) => {
      const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      return !content.includes("/customer/trips/");
    });
    assert(zeroLegacyLinks, "Zero /customer/trips/ links remain in communication/notification services and booking/document UIs");
  }

  console.log("\n=== Batch 0 Tests: UI Hook Ordering, Operations Skeleton & Expense Normalization ===");
  {
    const hookPages = [
      "src/app/(dashboard)/finance/page.tsx",
      "src/app/(dashboard)/payments/page.tsx",
      "src/app/(dashboard)/reports/page.tsx",
      "src/app/(dashboard)/settings/page.tsx",
      "src/app/(dashboard)/support/page.tsx",
      "src/app/(dashboard)/referrals/page.tsx",
    ];
    const allGuardsSplit = hookPages.every((rel) => {
      const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      const wrapperEnd = src.indexOf("<OwnerRestrictedCard");
      const contentStart = src.search(/function \w+Content\(\)/);
      const firstHookAfterCard = src.indexOf("useState", wrapperEnd);
      return wrapperEnd > -1 && contentStart > wrapperEnd && firstHookAfterCard > contentStart;
    });
    assert(allGuardsSplit, "All 6 permission-guarded pages isolate <OwnerRestrictedCard /> wrapper before hooks in *Content()");

    const issuesSrc = fs.readFileSync(path.join(process.cwd(), "src/app/(dashboard)/operations/issues/page.tsx"), "utf8");
    const tripOpsSrc = fs.readFileSync(path.join(process.cwd(), "src/app/(dashboard)/operations/[tripId]/page.tsx"), "utf8");
    const expenseDialogSrc = fs.readFileSync(path.join(process.cwd(), "src/components/finance/create-expense-dialog.tsx"), "utf8");

    assert(
      issuesSrc.includes("hasLoadedRef") && issuesSrc.includes("fetchIssues(!isInitialLoad)"),
      "/operations/issues initial mount uses non-silent fetchIssues(false) so loading clears"
    );
    assert(
      tripOpsSrc.includes("if (!isSilent) setLoading(true);") && tripOpsSrc.includes("readinessScore={readiness?.score ?? 0}"),
      "/operations/[tripId] guards silent setLoading(true) and uses nullish fallback ?? 0 for readinessScore"
    );
    assert(
      expenseDialogSrc.includes('bookingId && bookingId !== "general" ? bookingId : null'),
      'CreateExpenseDialog normalizes "general" sentinel to null before API submission'
    );
  }

  console.log("\n=== Batch 0 Tests (Delegated Permissions & Security): Permissions, Lifecycle, Tax Profile & Logo ===");
  resetState();
  {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const makeLogoReq = (method: "POST" | "DELETE") => {
      if (method === "DELETE") {
        return new NextRequest("http://localhost/api/agency/logo", { method: "DELETE" });
      }
      const fd = new FormData();
      fd.append("file", new File([pngBytes], "logo.png", { type: "image/png" }));
      return new NextRequest("http://localhost/api/agency/logo", { method: "POST", body: fd });
    };

    // 1. Agency Owner succeeds across all delegated workspace endpoints
    currentSessionUser = { id: "owner_alpha", email: "owner@alpha.test" };
    const ownerPermRes = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/staff_alpha_2/permissions", "PUT", {
        permissions: { FINANCE: { view: true }, BOOKINGS: { view: true } },
      }),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const ownerTaxGet = await taxProfileRoute.GET();
    const ownerTaxPut = await taxProfileRoute.PUT(
      makeReq("http://localhost/api/agency/tax-profile", "PUT", {
        isGstRegistered: false,
        defaultTaxMode: "EXCLUSIVE",
        defaultGstRate: 0,
        defaultGstTreatment: "INTRA_STATE",
      })
    );
    const ownerLogoPost = await agencyLogoRoute.POST(makeLogoReq("POST"));
    const ownerLogoDel = await agencyLogoRoute.DELETE(makeLogoReq("DELETE"));
    assert(
      ownerPermRes.status === 200 &&
        ownerTaxGet.status === 200 &&
        ownerTaxPut.status === 200 &&
        ownerLogoPost.status === 200 &&
        ownerLogoDel.status === 200,
      "Agency Owner succeeds across permissions, legal tax profile GET/PUT, and logo upload/delete"
    );

    // 2. Unpermitted staff (even with TEAM.update / SETTINGS.update) blocked from managePermissions, manageLifecycle, legalTaxProfile, logo delete
    currentSessionUser = { id: "staff_alpha", email: "staff@alpha.test" };
    state.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        TEAM: { view: true, create: true, update: true, delete: true, managePermissions: false, manageLifecycle: false },
        SETTINGS: { view: true, update: true, delete: false, legalTaxProfile: false },
      },
    });

    const deniedPermPut = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/staff_alpha_2/permissions", "PUT", {
        permissions: { BOOKINGS: { view: true } },
      }),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const deniedDeact = await memberDeactivateRoute.POST(
      makeReq("http://localhost/api/team/members/staff_alpha_2/deactivate", "POST"),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const deniedReact = await memberReactivateRoute.POST(
      makeReq("http://localhost/api/team/members/staff_alpha_2/reactivate", "POST"),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const deniedTaxGet = await taxProfileRoute.GET();
    const deniedTaxPut = await taxProfileRoute.PUT(
      makeReq("http://localhost/api/agency/tax-profile", "PUT", {
        isGstRegistered: false,
        defaultTaxMode: "EXCLUSIVE",
        defaultGstRate: 0,
        defaultGstTreatment: "INTRA_STATE",
      })
    );
    const allowedLogoPost = await agencyLogoRoute.POST(makeLogoReq("POST"));
    const deniedLogoDel = await agencyLogoRoute.DELETE(makeLogoReq("DELETE"));
    assert(
      deniedPermPut.status === 403 &&
        deniedDeact.status === 403 &&
        deniedReact.status === 403 &&
        deniedTaxGet.status === 403 &&
        deniedTaxPut.status === 403 &&
        allowedLogoPost.status === 200 &&
        deniedLogoDel.status === 403,
      "Unpermitted staff receive 403 on managePermissions, manageLifecycle, tax profile & logo delete while SETTINGS.update allows logo upload"
    );

    // 3. Delegated staff with explicit SETTINGS permissions can view/update legal tax profile & delete logo
    state.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        SETTINGS: { view: true, update: true, delete: true, legalTaxProfile: true },
      },
    });
    const allowedTaxGet = await taxProfileRoute.GET();
    const allowedTaxPut = await taxProfileRoute.PUT(
      makeReq("http://localhost/api/agency/tax-profile", "PUT", {
        isGstRegistered: true,
        gstin: "27AAAAA0000A1Z5",
        legalBusinessName: "Alpha Travels Pvt Ltd",
        defaultTaxMode: "EXCLUSIVE",
        defaultGstRate: 5,
        defaultGstTreatment: "INTRA_STATE",
      })
    );
    const allowedLogoDel = await agencyLogoRoute.DELETE(makeLogoReq("DELETE"));
    assert(
      allowedTaxGet.status === 200 && allowedTaxPut.status === 200 && allowedLogoDel.status === 200,
      "Delegated staff with SETTINGS.legalTaxProfile and SETTINGS.delete can manage tax profile and remove logo"
    );

    // 4. Delegated staff lifecycle management (TEAM.manageLifecycle): succeeds on peer staff, blocks self/owner/platform/cross-agency
    state.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        TEAM: { view: true, manageLifecycle: true, managePermissions: false },
      },
    });
    const deactPeer = await memberDeactivateRoute.POST(
      makeReq("http://localhost/api/team/members/staff_alpha_2/deactivate", "POST"),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const reactPeer = await memberReactivateRoute.POST(
      makeReq("http://localhost/api/team/members/staff_alpha_2/reactivate", "POST"),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const deactSelf = await memberDeactivateRoute.POST(
      makeReq("http://localhost/api/team/members/staff_alpha/deactivate", "POST"),
      { params: Promise.resolve({ id: "staff_alpha" }) }
    );
    const deactOwner = await memberDeactivateRoute.POST(
      makeReq("http://localhost/api/team/members/owner_alpha/deactivate", "POST"),
      { params: Promise.resolve({ id: "owner_alpha" }) }
    );
    const deactPlatform = await memberDeactivateRoute.POST(
      makeReq("http://localhost/api/team/members/platform_admin/deactivate", "POST"),
      { params: Promise.resolve({ id: "platform_admin" }) }
    );
    const deactCross = await memberDeactivateRoute.POST(
      makeReq("http://localhost/api/team/members/staff_beta/deactivate", "POST"),
      { params: Promise.resolve({ id: "staff_beta" }) }
    );
    assert(
      deactPeer.status === 200 &&
        reactPeer.status === 200 &&
        deactSelf.status === 400 &&
        deactOwner.status === 403 &&
        (deactPlatform.status === 403 || deactPlatform.status === 404) &&
        deactCross.status === 404,
      "Delegated TEAM.manageLifecycle manages peer staff lifecycle while blocking self, owner, platform, and cross-agency targets"
    );

    // 5. Delegated Permission Hierarchy & Anti-Escalation (TEAM.managePermissions)
    // staff_alpha has BOOKINGS (view/create) and TEAM (view/managePermissions), NOT FINANCE and NOT TEAM.manageLifecycle
    state.permissionProfiles.set("staff_alpha", {
      userId: "staff_alpha",
      permissions: {
        BOOKINGS: { view: true, create: true },
        TEAM: { view: true, managePermissions: true, manageLifecycle: false },
      },
    });
    // staff_alpha_2 ALREADY holds FINANCE.view=true (granted by Owner in step 1 above)
    const delegateWithinAuth = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/staff_alpha_2/permissions", "PUT", {
        permissions: { FINANCE: { view: true }, BOOKINGS: { view: true, create: true } },
      }),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const escalateFinanceMargins = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/staff_alpha_2/permissions", "PUT", {
        permissions: { FINANCE: { view: true, commercialMargins: true } },
      }),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const escalateLifecycle = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/staff_alpha_2/permissions", "PUT", {
        permissions: { TEAM: { view: true, manageLifecycle: true } },
      }),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const selfModify = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/staff_alpha/permissions", "PUT", {
        permissions: { BOOKINGS: { view: true, create: true } },
      }),
      { params: Promise.resolve({ id: "staff_alpha" }) }
    );
    const modifyOwner = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/owner_alpha/permissions", "PUT", {
        permissions: { BOOKINGS: { view: true } },
      }),
      { params: Promise.resolve({ id: "owner_alpha" }) }
    );
    const modifyPlatform = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/platform_admin/permissions", "PUT", {
        permissions: { BOOKINGS: { view: true } },
      }),
      { params: Promise.resolve({ id: "platform_admin" }) }
    );
    const modifyCrossAgency = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/staff_beta/permissions", "PUT", {
        permissions: { BOOKINGS: { view: true } },
      }),
      { params: Promise.resolve({ id: "staff_beta" }) }
    );
    const boundedReset = await memberPermissionsRoute.POST(
      makeReq("http://localhost/api/team/members/staff_alpha_2/permissions", "POST"),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const boundedResetJson = await boundedReset.json();
    assert(
      delegateWithinAuth.status === 200 &&
        state.permissionProfiles.get("staff_alpha_2")?.permissions?.FINANCE?.view === true &&
        state.permissionProfiles.get("staff_alpha_2")?.permissions?.BOOKINGS?.create === true &&
        escalateFinanceMargins.status === 403 &&
        escalateLifecycle.status === 403 &&
        selfModify.status === 400 &&
        modifyOwner.status === 403 &&
        (modifyPlatform.status === 403 || modifyPlatform.status === 404) &&
        modifyCrossAgency.status === 404 &&
        boundedReset.status === 200 &&
        boundedResetJson?.data?.permissions?.ENQUIRIES?.view !== true &&
        boundedResetJson?.data?.permissions?.FINANCE?.view === true,
      "Delegated TEAM.managePermissions delegates held rights without wiping prior valid grants while blocking escalation, self, owner, platform & cross-agency edits"
    );

    // 6. Staff who DOES hold managePermissions can delegate managePermissions cleanly; modal locks un-delegable actions
    const delegateManagePerms = await memberPermissionsRoute.PUT(
      makeReq("http://localhost/api/team/members/staff_alpha_2/permissions", "PUT", {
        permissions: { TEAM: { view: true, managePermissions: true } },
      }),
      { params: Promise.resolve({ id: "staff_alpha_2" }) }
    );
    const permModalSrc = fs.readFileSync(path.join(process.cwd(), "src/components/team/staff-permissions-modal.tsx"), "utf8");
    const teamPanelSrc = fs.readFileSync(path.join(process.cwd(), "src/components/team/team-management-panel.tsx"), "utf8");
    assert(
      delegateManagePerms.status === 200 &&
        permModalSrc.includes("canGrantAction") &&
        permModalSrc.includes("manageLifecycle") &&
        teamPanelSrc.includes('hasStaffPermission("TEAM", "manageLifecycle")') &&
        teamPanelSrc.includes('hasStaffPermission("TEAM", "managePermissions")'),
      "Delegated manager with managePermissions can sub-delegate managePermissions & UI enforces authority bounds and lifecycle gating"
    );
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Test runner failed:", err);
  process.exit(1);
});
