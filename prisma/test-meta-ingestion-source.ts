import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import prisma from "../src/lib/prisma";
import { metaIntegrationService } from "../src/lib/services/meta-integration-service";
import { metaLeadIngestionService } from "../src/lib/services/meta-lead-ingestion-service";

async function run() {
  const origEventFindUnique = prisma.metaLeadEvent.findUnique;
  const origEventCreate = prisma.metaLeadEvent.create;
  const origEventCount = prisma.metaLeadEvent.count;
  const origEventFindFirst = prisma.metaLeadEvent.findFirst;
  const origEventFindMany = prisma.metaLeadEvent.findMany;
  const origPageFindFirst = prisma.metaConnectedPage.findFirst;
  const origFormFindUnique = prisma.metaLeadForm.findUnique;
  const origIntFindFirst = prisma.metaIntegration.findFirst;
  const origImportFindFirst = prisma.metaLeadImport.findFirst;
  const origImportFindMany = prisma.metaLeadImport.findMany;

  try {
    const persistedPayloads: Array<{ leadgenId: string; rawPayloadJson: Record<string, unknown> }> = [];
    const seen = new Set<string>();

    (prisma.metaLeadEvent as unknown as { findUnique: (args: { where: { leadgenId: string } }) => Promise<unknown> }).findUnique =
      async (args) => (seen.has(args.where.leadgenId) ? { id: `existing_${args.where.leadgenId}` } : null);
    (prisma.metaConnectedPage as unknown as { findFirst: () => Promise<unknown> }).findFirst = async () => ({
      id: "page_rec_1",
      agencyId: "agency_1",
      integrationId: "int_1",
    });
    (prisma.metaLeadForm as unknown as { findUnique: () => Promise<unknown> }).findUnique = async () => ({
      id: "form_rec_1",
      isEnabled: true,
    });
    (prisma.metaLeadEvent as unknown as { create: (args: { data: { leadgenId: string; rawPayloadJson: Record<string, unknown> } }) => Promise<unknown> }).create =
      async (args) => {
        seen.add(args.data.leadgenId);
        persistedPayloads.push({
          leadgenId: args.data.leadgenId,
          rawPayloadJson: args.data.rawPayloadJson,
        });
        return {};
      };

    // 1. Incoming webhook explicitly records ingestionSource: "WEBHOOK"
    const whRes = await metaLeadIngestionService.recordWebhookEvents(
      [{ pageId: "p1", formId: "f1", leadgenId: "lead_wh_1", adId: "ad_1", adgroupId: null, createdTime: 1700000000 }],
      { source: "WEBHOOK" }
    );
    assert.equal(whRes.queued, 1);
    assert.equal(persistedPayloads[0].rawPayloadJson.ingestionSource, "WEBHOOK");
    assert.equal(persistedPayloads[0].rawPayloadJson.pageId, "p1");
    assert.equal(persistedPayloads[0].rawPayloadJson.adId, "ad_1");
    console.log("PASS: webhook records ingestionSource=WEBHOOK and preserves payload");

    // 2. Scheduled reconciliation explicitly records ingestionSource: "RECONCILIATION"
    const recRes = await metaLeadIngestionService.recordWebhookEvents(
      [{ pageId: "p1", formId: "f1", leadgenId: "lead_rec_1", adId: "ad_2", adgroupId: null, createdTime: 1700000050 }],
      { source: "RECONCILIATION" }
    );
    assert.equal(recRes.queued, 1);
    assert.equal(persistedPayloads[1].rawPayloadJson.ingestionSource, "RECONCILIATION");
    assert.equal(persistedPayloads[1].rawPayloadJson.leadgenId, "lead_rec_1");
    console.log("PASS: reconciliation records ingestionSource=RECONCILIATION and preserves payload");

    // 3. Duplicate lead across sources remains idempotent
    const dupRes = await metaLeadIngestionService.recordWebhookEvents(
      [{ pageId: "p1", formId: "f1", leadgenId: "lead_wh_1", adId: null, adgroupId: null, createdTime: null }],
      { source: "RECONCILIATION" }
    );
    assert.equal(dupRes.duplicates, 1);
    assert.equal(dupRes.queued, 0);
    console.log("PASS: duplicate lead across webhook and reconciliation remains idempotent");

    // 4. getStatus() filters Last Webhook strictly to ingestionSource === "WEBHOOK"
    //    (excludes RECONCILIATION and historical events without source metadata)
    let capturedWhere: Record<string, unknown> | null = null;
    const mockEvents = [
      { agencyId: "agency_1", receivedAt: new Date("2026-12-31T09:05:17Z"), rawPayloadJson: { ingestionSource: "RECONCILIATION" } },
      { agencyId: "agency_1", receivedAt: new Date("2026-12-30T16:30:22Z"), rawPayloadJson: { pageId: "p1" } }, // historical, no source
    ];

    (prisma.metaIntegration as unknown as { findFirst: () => Promise<unknown> }).findFirst = async () => ({
      id: "int_1",
      metaUserId: "u1",
      metaUserName: null,
      status: "CONNECTED",
      scopes: [],
      tokenExpiresAt: null,
      lastCheckedAt: new Date("2026-12-31T09:05:16Z"),
      lastError: null,
      disconnectedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      connectedPages: [
        {
          id: "pg_1",
          pageId: "p1",
          pageName: "Test Page",
          instagramBusinessId: null,
          instagramUsername: null,
          isSubscribed: true,
          subscribedFields: ["leadgen"],
          isActive: true,
          disconnectedAt: null,
          lastSyncAt: new Date("2026-12-31T09:05:16Z"),
          lastError: null,
          leadForms: [],
        },
      ],
    });
    (prisma.metaLeadEvent as unknown as { count: () => Promise<number> }).count = async () => 0;
    (prisma.metaLeadEvent as unknown as { findMany: () => Promise<unknown[]> }).findMany = async () => [];
    (prisma.metaLeadImport as unknown as { findFirst: () => Promise<unknown> }).findFirst = async () => null;
    (prisma.metaLeadImport as unknown as { findMany: () => Promise<unknown[]> }).findMany = async () => [];
    (prisma.metaLeadEvent as unknown as { findFirst: (args: { where: Record<string, unknown> }) => Promise<unknown> }).findFirst =
      async (args) => {
        capturedWhere = args.where;
        const pathFilter = (args.where.rawPayloadJson as { path?: string[]; equals?: string } | undefined);
        const match = mockEvents
          .filter((e) => e.agencyId === args.where.agencyId)
          .filter((e) => {
            if (!pathFilter?.path || pathFilter.path[0] !== "ingestionSource") return true;
            return (e.rawPayloadJson as Record<string, unknown>).ingestionSource === pathFilter.equals;
          })
          .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())[0];
        return match ? { receivedAt: match.receivedAt } : null;
      };

    const statusNoWebhook = await metaIntegrationService.getStatus("agency_1");
    assert.deepEqual(capturedWhere, {
      agencyId: "agency_1",
      rawPayloadJson: { path: ["ingestionSource"], equals: "WEBHOOK" },
    });
    assert.equal(statusNoWebhook.stats.lastWebhookReceivedAt, null);
    assert.equal(
      statusNoWebhook.stats.lastWorkerSyncAt?.toISOString(),
      "2026-12-31T09:05:16.000Z"
    );
    console.log("PASS: reconciliation & historical events excluded from Last Webhook; Last Worker Sync independent");

    // 5. Genuine WEBHOOK event updates Last Webhook
    mockEvents.push({
      agencyId: "agency_1",
      receivedAt: new Date("2026-12-31T09:10:00Z"),
      rawPayloadJson: { ingestionSource: "WEBHOOK" },
    });
    const statusWithWebhook = await metaIntegrationService.getStatus("agency_1");
    assert.equal(
      statusWithWebhook.stats.lastWebhookReceivedAt?.toISOString(),
      "2026-12-31T09:10:00.000Z"
    );
    console.log("PASS: confirmed WEBHOOK event updates Last Webhook");

    // 6. Both callers pass explicit source & retries never overwrite rawPayloadJson
    const routeSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/app/api/webhooks/meta/lead-ads/route.ts"),
      "utf8"
    );
    const ingestSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/lib/services/meta-lead-ingestion-service.ts"),
      "utf8"
    );
    assert.ok(routeSrc.includes('source: "WEBHOOK"'));
    assert.ok(ingestSrc.includes('source: "RECONCILIATION"'));
    // Retry update only touches status, nextRetryAt, lastError — never rawPayloadJson
    const retryUpdateIdx = ingestSrc.indexOf("status: shouldRetry ? MetaLeadEventStatus.PENDING");
    assert.ok(retryUpdateIdx > 0);
    const retryBlock = ingestSrc.slice(retryUpdateIdx, retryUpdateIdx + 160);
    assert.ok(!retryBlock.includes("rawPayloadJson"));
    console.log("PASS: callers pass explicit source and retries preserve rawPayloadJson");

    console.log("META_INGESTION_SOURCE_TESTS: PASS (6/6)");
  } finally {
    (prisma.metaLeadEvent as unknown as { findUnique: typeof origEventFindUnique }).findUnique = origEventFindUnique;
    (prisma.metaLeadEvent as unknown as { create: typeof origEventCreate }).create = origEventCreate;
    (prisma.metaLeadEvent as unknown as { count: typeof origEventCount }).count = origEventCount;
    (prisma.metaLeadEvent as unknown as { findFirst: typeof origEventFindFirst }).findFirst = origEventFindFirst;
    (prisma.metaLeadEvent as unknown as { findMany: typeof origEventFindMany }).findMany = origEventFindMany;
    (prisma.metaConnectedPage as unknown as { findFirst: typeof origPageFindFirst }).findFirst = origPageFindFirst;
    (prisma.metaLeadForm as unknown as { findUnique: typeof origFormFindUnique }).findUnique = origFormFindUnique;
    (prisma.metaIntegration as unknown as { findFirst: typeof origIntFindFirst }).findFirst = origIntFindFirst;
    (prisma.metaLeadImport as unknown as { findFirst: typeof origImportFindFirst }).findFirst = origImportFindFirst;
    (prisma.metaLeadImport as unknown as { findMany: typeof origImportFindMany }).findMany = origImportFindMany;
  }
}

run();
