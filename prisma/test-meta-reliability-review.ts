import assert from "node:assert/strict";
import { createMetaGraphClient } from "../src/lib/meta/meta-graph-client";
import prisma from "../src/lib/prisma";
import { encryptMetaToken, getMetaTokenKeyRingFromEnv } from "../src/lib/security/token-crypto";
import { customerService } from "../src/lib/services/customer-service";
import { enquiryService } from "../src/lib/services/enquiry-service";
import { buildPageTokenAad } from "../src/lib/services/meta-integration-service";
import { metaLeadIngestionService } from "../src/lib/services/meta-lead-ingestion-service";

async function run() {
  const prevKey = process.env.META_TOKEN_ENCRYPTION_KEY;
  process.env.META_TOKEN_ENCRYPTION_KEY = "b".repeat(64);

  const origEventFindUnique = prisma.metaLeadEvent.findUnique;
  const origImportFindUnique = prisma.metaLeadImport.findUnique;
  const origPageFindFirst = prisma.metaConnectedPage.findFirst;
  const origFormFindUnique = prisma.metaLeadForm.findUnique;
  const origUserFindFirst = prisma.user.findFirst;
  const origEnquiryFindFirst = prisma.enquiry.findFirst;
  const origTx = prisma.$transaction;
  const origResolveCustomer = customerService.resolveOrCreateCustomerForEnquiry;
  const origCreateEnquiry = enquiryService.createEnquiry;

  try {
    const keyRing = getMetaTokenKeyRingFromEnv();
    const encPageToken = encryptMetaToken("tok_page", {
      aad: buildPageTokenAad("agency_1", "page_1"),
      keyRing,
    });

    // 1. Partial-crash Enquiry deduplication:
    //    When Enquiry already exists for (agencyId + exact lead marker) but MetaLeadImport is missing,
    //    processSingleEvent MUST reuse existing enquiry.id & enquiry.customerId and MUST NOT call
    //    resolveOrCreateCustomerForEnquiry or createEnquiry again.
    let customerCreateCalls = 0;
    let enquiryCreateCalls = 0;
    let capturedEnquiryWhere: unknown = null;
    let capturedImportData: Record<string, unknown> | null = null;
    let markedProcessed = false;

    (prisma.metaLeadEvent as unknown as { findUnique: () => Promise<unknown> }).findUnique =
      async () => ({
        id: "evt_crash_1",
        agencyId: "agency_1",
        pageId: "page_1",
        formId: "form_1",
        leadgenId: "lead_999",
        status: "PROCESSING",
        attemptCount: 2,
      });

    (prisma.metaLeadImport as unknown as { findUnique: () => Promise<unknown> }).findUnique =
      async () => null; // Simulate missing MetaLeadImport from prior crash

    (prisma.metaConnectedPage as unknown as { findFirst: () => Promise<unknown> }).findFirst =
      async () => ({
        id: "page_rec_1",
        agencyId: "agency_1",
        pageId: "page_1",
        isActive: true,
        encryptedPageToken: encPageToken,
        integration: { id: "int_1", status: "CONNECTED" },
      });

    (prisma.metaLeadForm as unknown as { findUnique: () => Promise<unknown> }).findUnique =
      async () => ({
        id: "form_rec_1",
        formId: "form_1",
        formName: "Test Form",
        isEnabled: true,
      });

    (prisma.user as unknown as { findFirst: () => Promise<unknown> }).findFirst = async () => ({
      id: "owner_1",
      name: "Owner One",
      role: "AGENCY_OWNER",
    });

    (prisma.enquiry as unknown as { findFirst: (args: { where: unknown }) => Promise<unknown> }).findFirst =
      async (args) => {
        capturedEnquiryWhere = args.where;
        return {
          id: "enq_existing_1",
          customerId: "cust_existing_1",
        };
      };

    customerService.resolveOrCreateCustomerForEnquiry = async () => {
      customerCreateCalls += 1;
      throw new Error("Should not create/resolve customer when existing enquiry matches!");
    };

    enquiryService.createEnquiry = async () => {
      enquiryCreateCalls += 1;
      throw new Error("Should not create duplicate enquiry!");
    };

    (prisma as unknown as { $transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown> }).$transaction =
      async (fn) =>
        fn({
          metaLeadImport: {
            create: async (args: { data: Record<string, unknown> }) => {
              capturedImportData = args.data;
              return args.data;
            },
          },
          metaLeadForm: { update: async () => ({}) },
          metaLeadEvent: {
            update: async (args: { data: { status?: string } }) => {
              if (args.data.status === "PROCESSED") markedProcessed = true;
              return {};
            },
          },
        });

    const mockGraph = {
      getLeadById: async () => ({
        id: "lead_999",
        created_time: "2026-12-30T10:00:00+0000",
        platform: "fb",
        field_data: [{ name: "full_name", values: ["Test User"] }],
      }),
    } as unknown as ReturnType<typeof createMetaGraphClient>;

    const outcome = await metaLeadIngestionService.processSingleEvent("evt_crash_1", {
      graphClient: mockGraph,
    });

    assert.equal(outcome, "processed");
    assert.equal(customerCreateCalls, 0);
    assert.equal(enquiryCreateCalls, 0);
    assert.equal(markedProcessed, true);
    assert.deepEqual(capturedEnquiryWhere, {
      agencyId: "agency_1",
      internalNotes: { contains: "Imported from Meta Lead Ads (Lead ID: lead_999)" },
    });
    assert.equal(capturedImportData?.enquiryId, "enq_existing_1");
    assert.equal(capturedImportData?.customerId, "cust_existing_1");
    assert.equal(capturedImportData?.agencyId, "agency_1");

    // 2. Stale PROCESSING recovery SQL verification:
    //    Confirm claimPendingEvents executes both exhausted-FAILED UPDATE (with SKIP LOCKED)
    //    and reclaim SELECT/UPDATE (10-minute interval + attemptCount < MAX_ATTEMPTS + SKIP LOCKED).
    const sqlQueries: string[] = [];
    (prisma as unknown as { $transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown> }).$transaction =
      async (fn) =>
        fn({
          $queryRaw: async (strings: TemplateStringsArray) => {
            const sql = strings.join("?");
            sqlQueries.push(sql);
            if (sql.includes("stale_exhausted")) {
              return [{ id: "evt_stale_exhausted", agencyId: "agency_1", leadgenId: "lead_old" }];
            }
            return [{ id: "evt_reclaimed_1" }];
          },
        });

    const claimed = await metaLeadIngestionService.claimPendingEvents(10);
    assert.deepEqual(claimed, ["evt_reclaimed_1"]);
    assert.equal(sqlQueries.length, 2);
    assert.ok(sqlQueries[0].includes("10 minutes"));
    assert.ok(sqlQueries[0].includes("FOR UPDATE SKIP LOCKED"));
    assert.ok(sqlQueries[0].includes("FAILED"));
    assert.ok(sqlQueries[1].includes("10 minutes"));
    assert.ok(sqlQueries[1].includes("FOR UPDATE SKIP LOCKED"));
    assert.ok(sqlQueries[1].includes("PROCESSING"));

    console.log("META_RELIABILITY_REVIEW_TESTS: PASS (2/2 groups)");
  } finally {
    (prisma.metaLeadEvent as unknown as { findUnique: typeof origEventFindUnique }).findUnique =
      origEventFindUnique;
    (prisma.metaLeadImport as unknown as { findUnique: typeof origImportFindUnique }).findUnique =
      origImportFindUnique;
    (prisma.metaConnectedPage as unknown as { findFirst: typeof origPageFindFirst }).findFirst =
      origPageFindFirst;
    (prisma.metaLeadForm as unknown as { findUnique: typeof origFormFindUnique }).findUnique =
      origFormFindUnique;
    (prisma.user as unknown as { findFirst: typeof origUserFindFirst }).findFirst = origUserFindFirst;
    (prisma.enquiry as unknown as { findFirst: typeof origEnquiryFindFirst }).findFirst =
      origEnquiryFindFirst;
    (prisma as unknown as { $transaction: typeof origTx }).$transaction = origTx;
    customerService.resolveOrCreateCustomerForEnquiry = origResolveCustomer;
    enquiryService.createEnquiry = origCreateEnquiry;
    if (prevKey === undefined) delete process.env.META_TOKEN_ENCRYPTION_KEY;
    else process.env.META_TOKEN_ENCRYPTION_KEY = prevKey;
  }
}

run();
