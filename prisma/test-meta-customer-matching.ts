import assert from "node:assert/strict";
import { ConflictError } from "../src/lib/api";
import { createMetaGraphClient } from "../src/lib/meta/meta-graph-client";
import prisma from "../src/lib/prisma";
import { encryptMetaToken, getMetaTokenKeyRingFromEnv } from "../src/lib/security/token-crypto";
import { customerService } from "../src/lib/services/customer-service";
import { buildPageTokenAad } from "../src/lib/services/meta-integration-service";
import { metaLeadIngestionService } from "../src/lib/services/meta-lead-ingestion-service";

async function run() {
  const prevKey = process.env.META_TOKEN_ENCRYPTION_KEY;
  process.env.META_TOKEN_ENCRYPTION_KEY = "b".repeat(64);

  const origTx = prisma.$transaction;
  const origEventFindUnique = prisma.metaLeadEvent.findUnique;
  const origEventCreate = prisma.metaLeadEvent.create;
  const origEventUpdate = prisma.metaLeadEvent.update;
  const origImportFindUnique = prisma.metaLeadImport.findUnique;
  const origPageFindFirst = prisma.metaConnectedPage.findFirst;
  const origFormFindUnique = prisma.metaLeadForm.findUnique;
  const origUserFindFirst = prisma.user.findFirst;
  const origEnquiryFindFirst = prisma.enquiry.findFirst;

  try {
    const customerA = { id: "cust_a", name: "Customer A", phone: "+919876543210", email: "a@example.com" };
    const customerB = { id: "cust_b", name: "Customer B", phone: "+919876500000", email: "b@example.com" };

    // Helper to mock resolveOrCreateCustomerForEnquiry transaction
    function mockCustomerTx(phoneRows: unknown[], emailRows: unknown[]) {
      (prisma as unknown as { $transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown> }).$transaction =
        async (fn) => {
          let callIdx = 0;
          const fakeTx = {
            $executeRaw: async () => 1,
            customer: {
              findMany: async () => {
                callIdx += 1;
                return callIdx === 1 ? phoneRows : emailRows;
              },
            },
          };
          return fn(fakeTx);
        };
    }

    // 1. Phone matches Customer A and email matches Customer B -> throws ConflictError
    mockCustomerTx([customerA], [customerB]);
    await assert.rejects(
      () =>
        customerService.resolveOrCreateCustomerForEnquiry("agency_1", {
          name: "New Lead",
          phone: "+919876543210",
          email: "b@example.com",
        }),
      (err: unknown) => {
        assert.ok(err instanceof ConflictError, "Expected ConflictError instance");
        return true;
      }
    );
    console.log("PASS: phone-vs-email mismatch throws ConflictError");

    // 1b. metaLeadIngestionService classifies ConflictError as permanent (non-retryable) with sanitized message
    const keyRing = getMetaTokenKeyRingFromEnv();
    const encPageToken = encryptMetaToken("tok_test", {
      aad: buildPageTokenAad("agency_1", "page_1"),
      keyRing,
    });

    const updatedEvents: Array<{ status: string; nextRetryAt: unknown; lastError: string | null }> = [];
    (prisma.metaLeadEvent as unknown as { findUnique: () => Promise<unknown> }).findUnique = async () => ({
      id: "evt_conflict",
      agencyId: "agency_1",
      pageId: "page_1",
      formId: "form_1",
      leadgenId: "lead_conflict_1",
      attemptCount: 1,
    });
    (prisma.metaLeadImport as unknown as { findUnique: () => Promise<unknown> }).findUnique = async () => null;
    (prisma.metaConnectedPage as unknown as { findFirst: () => Promise<unknown> }).findFirst = async () => ({
      id: "conn_page_1",
      agencyId: "agency_1",
      pageId: "page_1",
      isActive: true,
      encryptedPageToken: encPageToken,
      integration: { id: "int_1", status: "CONNECTED" },
    });
    (prisma.metaLeadForm as unknown as { findUnique: () => Promise<unknown> }).findUnique = async () => ({
      id: "lf_1",
      formId: "form_1",
      formName: "Test Form",
      isEnabled: true,
    });
    (prisma.user as unknown as { findFirst: () => Promise<unknown> }).findFirst = async () => null;
    (prisma.enquiry as unknown as { findFirst: () => Promise<unknown> }).findFirst = async () => null;
    (prisma.metaLeadEvent as unknown as { update: (args: { data: { status: string; nextRetryAt: unknown; lastError: string | null } }) => Promise<unknown> }).update =
      async (args) => {
        updatedEvents.push(args.data);
        return {};
      };

    const outcome = await metaLeadIngestionService.processSingleEvent("evt_conflict", {
      graphClient: {
        getLeadById: async () => ({
          id: "lead_conflict_1",
          created_time: "2026-12-31T06:00:00+0000",
          field_data: [
            { name: "full_name", values: ["New Lead"] },
            { name: "phone_number", values: ["+919876543210"] },
            { name: "email", values: ["b@example.com"] },
          ],
        }),
      } as unknown as ReturnType<typeof createMetaGraphClient>,
    });
    assert.equal(outcome, "failed");
    assert.equal(updatedEvents.length, 1);
    assert.equal(updatedEvents[0].status, "FAILED");
    assert.equal(updatedEvents[0].nextRetryAt, null);
    assert.equal(
      updatedEvents[0].lastError,
      "Customer match conflict between submitted phone and email. Review manually."
    );
    console.log("PASS: ingestion classifies ConflictError as permanent sanitized FAILED without retry");

    // 2. Same phone with same customer -> reuses Customer A
    mockCustomerTx([customerA], []);
    const phoneMatch = await customerService.resolveOrCreateCustomerForEnquiry("agency_1", {
      name: "Customer A Repeat",
      phone: "+919876543210",
      email: "new-email@example.com",
    });
    assert.equal(phoneMatch.isExisting, true);
    assert.equal(phoneMatch.matchedBy, "phone");
    assert.equal(phoneMatch.customer.id, "cust_a");
    console.log("PASS: same phone reuses existing customer");

    // 3. Same email with same customer -> reuses Customer B
    mockCustomerTx([], [customerB]);
    const emailMatch = await customerService.resolveOrCreateCustomerForEnquiry("agency_1", {
      name: "Customer B Repeat",
      phone: "+919999999999",
      email: "b@example.com",
    });
    assert.equal(emailMatch.isExisting, true);
    assert.equal(emailMatch.matchedBy, "email");
    assert.equal(emailMatch.customer.id, "cust_b");
    console.log("PASS: same email reuses existing customer");

    // 4. Different Meta lead IDs for the same form -> both queued as PENDING
    const createdLeadgenIds: string[] = [];
    (prisma.metaLeadEvent as unknown as { findUnique: () => Promise<unknown> }).findUnique = async () => null;
    (prisma.metaConnectedPage as unknown as { findFirst: () => Promise<unknown> }).findFirst = async () => ({
      id: "conn_page_1",
      agencyId: "agency_1",
      integrationId: "int_1",
    });
    (prisma.metaLeadForm as unknown as { findUnique: () => Promise<unknown> }).findUnique = async () => ({
      id: "lf_1",
      isEnabled: true,
    });
    (prisma.metaLeadEvent as unknown as { create: (args: { data: { leadgenId: string; status: string } }) => Promise<unknown> }).create =
      async (args) => {
        assert.equal(args.data.status, "PENDING");
        createdLeadgenIds.push(args.data.leadgenId);
        return {};
      };

    const recSummary = await metaLeadIngestionService.recordWebhookEvents([
      { pageId: "page_1", formId: "form_1", leadgenId: "lead_101", adId: null, adgroupId: null, createdTime: null },
      { pageId: "page_1", formId: "form_1", leadgenId: "lead_102", adId: null, adgroupId: null, createdTime: null },
    ]);
    assert.equal(recSummary.queued, 2);
    assert.equal(recSummary.duplicates, 0);
    assert.deepEqual(createdLeadgenIds, ["lead_101", "lead_102"]);
    console.log("PASS: different leadgenIds for same form are both queued");

    console.log("META_CUSTOMER_MATCHING_TESTS: PASS (5/5)");
  } finally {
    (prisma as unknown as { $transaction: typeof origTx }).$transaction = origTx;
    (prisma.metaLeadEvent as unknown as { findUnique: typeof origEventFindUnique }).findUnique = origEventFindUnique;
    (prisma.metaLeadEvent as unknown as { create: typeof origEventCreate }).create = origEventCreate;
    (prisma.metaLeadEvent as unknown as { update: typeof origEventUpdate }).update = origEventUpdate;
    (prisma.metaLeadImport as unknown as { findUnique: typeof origImportFindUnique }).findUnique = origImportFindUnique;
    (prisma.metaConnectedPage as unknown as { findFirst: typeof origPageFindFirst }).findFirst = origPageFindFirst;
    (prisma.metaLeadForm as unknown as { findUnique: typeof origFormFindUnique }).findUnique = origFormFindUnique;
    (prisma.user as unknown as { findFirst: typeof origUserFindFirst }).findFirst = origUserFindFirst;
    (prisma.enquiry as unknown as { findFirst: typeof origEnquiryFindFirst }).findFirst = origEnquiryFindFirst;
    if (prevKey === undefined) delete process.env.META_TOKEN_ENCRYPTION_KEY;
    else process.env.META_TOKEN_ENCRYPTION_KEY = prevKey;
  }
}

run();
