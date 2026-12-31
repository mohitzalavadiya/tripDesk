import assert from "node:assert/strict";
import { createMetaGraphClient, MetaGraphApiError } from "../src/lib/meta/meta-graph-client";
import prisma from "../src/lib/prisma";
import { encryptMetaToken, getMetaTokenKeyRingFromEnv } from "../src/lib/security/token-crypto";
import { buildPageTokenAad } from "../src/lib/services/meta-integration-service";
import { metaLeadIngestionService } from "../src/lib/services/meta-lead-ingestion-service";

async function run() {
  // Ensure deterministic synthetic encryption key for in-memory token crypto only
  const prevKey = process.env.META_TOKEN_ENCRYPTION_KEY;
  process.env.META_TOKEN_ENCRYPTION_KEY = "a".repeat(64);

  const originalFindManyForms = prisma.metaLeadForm.findMany;
  const originalUpdateManyForms = prisma.metaLeadForm.updateMany;
  const originalUpdateManyPages = prisma.metaConnectedPage.updateMany;
  const originalUpdateManyIntegrations = prisma.metaIntegration.updateMany;
  const originalRecordEvents = metaLeadIngestionService.recordWebhookEvents;

  const syncedFormIds: string[] = [];
  const syncedPageIds: string[] = [];
  const checkedIntegrationIds: string[] = [];

  (prisma.metaLeadForm as unknown as { updateMany: (args: { where: { id: string } }) => Promise<{ count: number }> }).updateMany = async (args) => {
    syncedFormIds.push(args.where.id);
    return { count: 1 };
  };
  (prisma.metaConnectedPage as unknown as { updateMany: (args: { where: { id: { in: string[] } } }) => Promise<{ count: number }> }).updateMany = async (args) => {
    syncedPageIds.push(...args.where.id.in);
    return { count: args.where.id.in.length };
  };
  (prisma.metaIntegration as unknown as { updateMany: (args: { where: { id?: { in?: string[] } } }) => Promise<{ count: number }> }).updateMany = async (args) => {
    if (args.where.id?.in) {
      checkedIntegrationIds.push(...args.where.id.in);
    }
    return { count: 1 };
  };

  try {
    // 1. getFormLeads() builds non-PII query with limit, after cursor, and sinceUnix filtering
    const capturedUrls: URL[] = [];
    const graphForQueryTest = createMetaGraphClient({
      apiVersion: "v27.0",
      fetchImpl: (async (input: string | URL | Request) => {
        capturedUrls.push(new URL(String(input)));
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch,
    });
    await graphForQueryTest.getFormLeads("form_123", "synthetic_token", {
      limit: 25,
      after: "cursor_abc",
      sinceUnix: 1700000000,
    });
    assert.equal(capturedUrls.length, 1);
    assert.equal(capturedUrls[0].pathname, "/v27.0/form_123/leads");
    assert.equal(capturedUrls[0].searchParams.get("fields"), "id,created_time,ad_id,adset_id,campaign_id");
    assert.equal(capturedUrls[0].searchParams.get("limit"), "25");
    assert.equal(capturedUrls[0].searchParams.get("after"), "cursor_abc");
    assert.ok(capturedUrls[0].searchParams.get("filtering")?.includes("GREATER_THAN_OR_EQUAL"));
    assert.ok(capturedUrls[0].searchParams.get("filtering")?.includes("1700000000"));
    assert.ok(!capturedUrls[0].searchParams.get("fields")?.includes("field_data"));

    // 2. Reconciliation discovers missed leads across multiple forms & pages with pagination
    const keyRing = getMetaTokenKeyRingFromEnv();
    const tokenA = encryptMetaToken("tok_a", { aad: buildPageTokenAad("agency_a", "page_a"), keyRing });
    const tokenB = encryptMetaToken("tok_b", { aad: buildPageTokenAad("agency_b", "page_b"), keyRing });

    const seenLeadIds = new Set<string>(["existing_lead_1"]);
    const recordedBatches: Array<Array<{ pageId: string; formId: string | null; leadgenId: string }>> = [];

    (prisma.metaLeadForm as unknown as { findMany: () => Promise<unknown> }).findMany = async () => [
      {
        id: "rec_form_a",
        formId: "form_a",
        lastLeadAt: new Date("2026-12-30T08:00:00Z"),
        connectedPage: {
          id: "rec_page_a",
          agencyId: "agency_a",
          pageId: "page_a",
          integrationId: "int_a",
          encryptedPageToken: tokenA,
        },
      },
      {
        id: "rec_form_b",
        formId: "form_b",
        lastLeadAt: null,
        connectedPage: {
          id: "rec_page_b",
          agencyId: "agency_b",
          pageId: "page_b",
          integrationId: "int_b",
          encryptedPageToken: tokenB,
        },
      },
    ];

    metaLeadIngestionService.recordWebhookEvents = async (notifications) => {
      recordedBatches.push(notifications);
      let queued = 0;
      let duplicates = 0;
      for (const n of notifications) {
        if (seenLeadIds.has(n.leadgenId)) {
          duplicates += 1;
        } else {
          seenLeadIds.add(n.leadgenId);
          queued += 1;
        }
      }
      return { received: notifications.length, queued, ignored: 0, duplicates };
    };

    const mockGraph = {
      getFormLeads: async (formId: string, _tok: string, opts?: { after?: string }) => {
        if (formId === "form_a" && !opts?.after) {
          return {
            data: [{ id: "existing_lead_1" }, { id: "missed_lead_1" }],
            paging: { cursors: { after: "c2" }, next: "https://graph.facebook.com/next" },
          };
        }
        if (formId === "form_a" && opts?.after === "c2") {
          return { data: [{ id: "missed_lead_2" }] };
        }
        if (formId === "form_b") {
          // Duplicate lead returned on same run must still be handled idempotently
          return { data: [{ id: "agency_b_lead_1" }] };
        }
        return { data: [] };
      },
    } as unknown as ReturnType<typeof createMetaGraphClient>;

    const summary = await metaLeadIngestionService.reconcileRecentLeadsForEnabledForms({
      graphClient: mockGraph,
      pageSize: 2,
      maxPagesPerForm: 3,
      nowMs: new Date("2026-12-30T10:00:00Z").getTime(),
    });

    assert.equal(summary.formsChecked, 2);
    assert.equal(summary.leadsDiscovered, 4);
    assert.equal(summary.queued, 3);
    assert.equal(summary.duplicates, 1);
    assert.equal(summary.errors, 0);
    assert.equal(summary.skippedRateLimited, false);
    // Strict agency isolation check: form_a only carries page_a, form_b only carries page_b
    assert.ok(recordedBatches[0].every((n) => n.pageId === "page_a"));
    assert.ok(recordedBatches[1].every((n) => n.pageId === "page_b"));

    // 3. Re-running reconciliation produces zero new queued events (idempotent)
    const rerunSummary = await metaLeadIngestionService.reconcileRecentLeadsForEnabledForms({
      graphClient: mockGraph,
      pageSize: 2,
      maxPagesPerForm: 3,
    });
    assert.equal(rerunSummary.queued, 0);
    assert.equal(rerunSummary.duplicates, 4);

    // 4. Rate limit stops remaining forms safely without throwing
    const rateLimitedGraph = {
      getFormLeads: async () => {
        throw new MetaGraphApiError({ message: "Rate limit", status: 429, code: 17 });
      },
    } as unknown as ReturnType<typeof createMetaGraphClient>;

    const rlSummary = await metaLeadIngestionService.reconcileRecentLeadsForEnabledForms({
      graphClient: rateLimitedGraph,
    });
    assert.equal(rlSummary.formsChecked, 1);
    assert.equal(rlSummary.errors, 1);
    assert.equal(rlSummary.skippedRateLimited, true);

    // 5. Partial form failure (non-rate-limit) continues to next form safely
    const partialGraph = {
      getFormLeads: async (formId: string) => {
        if (formId === "form_a") {
          throw new MetaGraphApiError({ message: "Temp error", status: 500 });
        }
        return { data: [{ id: "form_b_only_lead" }] };
      },
    } as unknown as ReturnType<typeof createMetaGraphClient>;

    const partialSummary = await metaLeadIngestionService.reconcileRecentLeadsForEnabledForms({
      graphClient: partialGraph,
    });
    assert.equal(partialSummary.formsChecked, 2);
    assert.equal(partialSummary.errors, 1);
    assert.equal(partialSummary.queued, 1);
    assert.equal(partialSummary.skippedRateLimited, false);

    // 6. Database persistence failure increments errors without throwing
    metaLeadIngestionService.recordWebhookEvents = async () => {
      throw new Error("DB down");
    };
    const dbErrSummary = await metaLeadIngestionService.reconcileRecentLeadsForEnabledForms({
      graphClient: partialGraph,
    });
    assert.equal(dbErrSummary.errors, 2);

    // 7. Repeated pagination cursor stops immediately (no wasted/infinite loops)
    let cursorLoopCalls = 0;
    const repeatedCursorGraph = {
      getFormLeads: async () => {
        cursorLoopCalls += 1;
        return {
          data: [{ id: `loop_lead_${cursorLoopCalls}` }, { id: `loop_lead_b_${cursorLoopCalls}` }],
          paging: { cursors: { after: "same_cursor" }, next: "https://graph.facebook.com/next" },
        };
      },
    } as unknown as ReturnType<typeof createMetaGraphClient>;
    metaLeadIngestionService.recordWebhookEvents = async (notifications) => ({
      received: notifications.length,
      queued: notifications.length,
      ignored: 0,
      duplicates: 0,
    });
    await metaLeadIngestionService.reconcileRecentLeadsForEnabledForms({
      graphClient: repeatedCursorGraph,
      pageSize: 2,
      maxPagesPerForm: 5,
    });
    // Per form: call 1 returns "same_cursor", call 2 returns "same_cursor" and breaks => 2 calls * 2 forms = 4 (not 10)
    assert.equal(cursorLoopCalls, 4);

    // 8. Malformed 200 Graph API response (missing data array) counts as error safely
    const malformedGraph = {
      getFormLeads: async () => ({ unexpected: true }),
    } as unknown as ReturnType<typeof createMetaGraphClient>;
    const malformedSummary = await metaLeadIngestionService.reconcileRecentLeadsForEnabledForms({
      graphClient: malformedGraph,
    });
    assert.equal(malformedSummary.errors, 2);
    assert.equal(malformedSummary.leadsDiscovered, 0);

    // 9. Embedded Graph API error object inside HTTP 200 throws redacted MetaGraphApiError
    const embeddedErrGraph = createMetaGraphClient({
      apiVersion: "v27.0",
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            error: { message: "Invalid token EAASECRETTOKEN12345", code: 190 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )) as typeof fetch,
    });
    await assert.rejects(
      () => embeddedErrGraph.getFormLeads("form_1", "tok"),
      (err: unknown) => {
        assert.ok(err instanceof MetaGraphApiError);
        assert.equal(err.isAuthError, true);
        assert.ok(!err.message.includes("EAASECRETTOKEN12345"));
        assert.ok(err.message.includes("[REDACTED]"));
        return true;
      }
    );

    // 10. Reconciliation outer failure does NOT block already-queued events from processing
    const origReconcile = metaLeadIngestionService.reconcileRecentLeadsForEnabledForms;
    const origClaim = metaLeadIngestionService.claimPendingEvents;
    const origProcessSingle = metaLeadIngestionService.processSingleEvent;
    const origPrune = metaLeadIngestionService.pruneExpiredWebhookPayloads;
    try {
      metaLeadIngestionService.reconcileRecentLeadsForEnabledForms = async () => {
        throw new Error("Reconcile crashed");
      };
      metaLeadIngestionService.claimPendingEvents = async () => ["queued_evt_1"];
      metaLeadIngestionService.processSingleEvent = async () => "processed";
      metaLeadIngestionService.pruneExpiredWebhookPayloads = async () => 0;

      const batchSummary = await metaLeadIngestionService.processPendingBatch({
        reconcile: true,
      });
      assert.equal(batchSummary.reconciliation?.errors, 1);
      assert.equal(batchSummary.claimed, 1);
      assert.equal(batchSummary.processed, 1);
    } finally {
      metaLeadIngestionService.reconcileRecentLeadsForEnabledForms = origReconcile;
      metaLeadIngestionService.claimPendingEvents = origClaim;
      metaLeadIngestionService.processSingleEvent = origProcessSingle;
      metaLeadIngestionService.pruneExpiredWebhookPayloads = origPrune;
    }

    // 11. Heartbeat timestamps are updated on successful check and NOT updated on failed check
    syncedFormIds.length = 0;
    syncedPageIds.length = 0;
    checkedIntegrationIds.length = 0;

    await metaLeadIngestionService.reconcileRecentLeadsForEnabledForms({
      graphClient: {
        getFormLeads: async (formId: string) => {
          if (formId === "form_a") return { data: [] };
          throw new MetaGraphApiError("Meta outage", 500, 2);
        },
      } as unknown as ReturnType<typeof createMetaGraphClient>,
      nowMs: new Date("2026-12-31T06:20:00Z").getTime(),
    });
    assert.deepEqual(syncedFormIds, ["rec_form_a"]);
    assert.deepEqual(syncedPageIds, ["rec_page_a"]);
    assert.deepEqual(checkedIntegrationIds, ["int_a"]);

    console.log("META_RECONCILIATION_TESTS: PASS (11/11 groups)");
  } finally {
    (prisma.metaLeadForm as unknown as { findMany: typeof originalFindManyForms }).findMany =
      originalFindManyForms;
    (prisma.metaLeadForm as unknown as { updateMany: typeof originalUpdateManyForms }).updateMany =
      originalUpdateManyForms;
    (prisma.metaConnectedPage as unknown as { updateMany: typeof originalUpdateManyPages }).updateMany =
      originalUpdateManyPages;
    (prisma.metaIntegration as unknown as { updateMany: typeof originalUpdateManyIntegrations }).updateMany =
      originalUpdateManyIntegrations;
    metaLeadIngestionService.recordWebhookEvents = originalRecordEvents;
    if (prevKey === undefined) delete process.env.META_TOKEN_ENCRYPTION_KEY;
    else process.env.META_TOKEN_ENCRYPTION_KEY = prevKey;
  }
}

run();
