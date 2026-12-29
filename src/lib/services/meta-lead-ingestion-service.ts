import { logger } from "@/lib/logger";
import { createMetaGraphClient } from "@/lib/meta/meta-graph-client";
import {
  calculateMetaRetryDelayMs,
  classifyMetaProcessingError,
  type ExtractedMetaLeadgenNotification,
  getMetaRawPayloadRetentionDays,
  META_LEAD_MAX_ATTEMPTS,
  normalizeMetaLeadFields,
} from "@/lib/meta/meta-webhook-security";
import prisma from "@/lib/prisma";
import { decryptMetaToken, getMetaTokenKeyRingFromEnv } from "@/lib/security/token-crypto";
import { agencyAuditService } from "@/lib/services/agency-audit-service";
import { customerService } from "@/lib/services/customer-service";
import { enquiryService } from "@/lib/services/enquiry-service";
import { buildPageTokenAad } from "@/lib/services/meta-integration-service";
import {
  EnquiryPriority,
  EnquiryStatus,
  MetaIntegrationStatus,
  MetaLeadEventStatus,
  Prisma,
  UserRole,
} from "@prisma/client";
import "server-only";

class MetaPermanentLeadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MetaPermanentLeadError";
  }
}

export interface RecordWebhookEventsSummary {
  received: number;
  queued: number;
  ignored: number;
  duplicates: number;
}

export interface ProcessBatchSummary {
  claimed: number;
  processed: number;
  retried: number;
  failed: number;
  skippedDuplicates: number;
  prunedPayloads: number;
}

export const metaLeadIngestionService = {
  /**
   * Durably persists validated Meta `leadgen` webhook notifications before returning 200 OK.
   * Never trusts any agencyId supplied in the payload; resolves ownership strictly via
   * active `MetaConnectedPage` records in the database.
   * Never performs Graph API calls inside the webhook request.
   */
  async recordWebhookEvents(
    notifications: ExtractedMetaLeadgenNotification[]
  ): Promise<RecordWebhookEventsSummary> {
    const summary: RecordWebhookEventsSummary = {
      received: notifications.length,
      queued: 0,
      ignored: 0,
      duplicates: 0,
    };

    const now = new Date();

    for (const notification of notifications) {
      // Check if event already persisted (fast idempotency path)
      const existingEvent = await prisma.metaLeadEvent.findUnique({
        where: { leadgenId: notification.leadgenId },
        select: { id: true },
      });
      if (existingEvent) {
        summary.duplicates += 1;
        continue;
      }

      // Strictly resolve single active owning agency via partial unique index on (pageId) WHERE isActive = true
      const activePage = await prisma.metaConnectedPage.findFirst({
        where: {
          pageId: notification.pageId,
          isActive: true,
          integration: {
            status: { not: MetaIntegrationStatus.DISCONNECTED },
          },
        },
        select: {
          id: true,
          agencyId: true,
          integrationId: true,
        },
      });

      // Store minimal metadata only — no personal data, no untrusted fields
      const minimalPayload: Prisma.InputJsonObject = {
        pageId: notification.pageId,
        formId: notification.formId,
        leadgenId: notification.leadgenId,
        adId: notification.adId,
        adgroupId: notification.adgroupId,
        createdTime: notification.createdTime,
      };

      let agencyId: string | null = null;
      let status: MetaLeadEventStatus = MetaLeadEventStatus.IGNORED;
      let lastError: string | null = null;

      if (!activePage) {
        lastError = "No active workspace owns this Facebook Page.";
      } else {
        agencyId = activePage.agencyId;

        if (!notification.formId) {
          lastError = "Webhook event missing form_id.";
        } else {
          const leadForm = await prisma.metaLeadForm.findUnique({
            where: {
              connectedPageId_formId: {
                connectedPageId: activePage.id,
                formId: notification.formId,
              },
            },
            select: { id: true, isEnabled: true },
          });

          if (!leadForm || !leadForm.isEnabled) {
            lastError = "Lead form is disabled or not registered for this workspace.";
          } else {
            status = MetaLeadEventStatus.PENDING;
          }
        }
      }

      try {
        await prisma.metaLeadEvent.create({
          data: {
            agencyId,
            pageId: notification.pageId,
            formId: notification.formId,
            leadgenId: notification.leadgenId,
            rawPayloadJson: minimalPayload,
            status,
            attemptCount: 0,
            nextRetryAt: status === MetaLeadEventStatus.PENDING ? now : null,
            lastError,
            receivedAt: now,
          },
        });

        if (status === MetaLeadEventStatus.PENDING) {
          summary.queued += 1;
        } else {
          summary.ignored += 1;
        }
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          summary.duplicates += 1;
        } else {
          throw err;
        }
      }
    }

    return summary;
  },

  /**
   * Atomically claims a bounded batch of PENDING events using `FOR UPDATE SKIP LOCKED`.
   * Prevents concurrent workers from claiming or double-processing the same event.
   */
  async claimPendingEvents(batchSize: number = 20): Promise<string[]> {
    const safeLimit = Math.max(1, Math.min(batchSize, 50));

    return prisma.$transaction(async (tx) => {
      const claimedRows = await tx.$queryRaw<Array<{ id: string }>>`
        WITH next_events AS (
          SELECT id
          FROM meta_lead_events
          WHERE status = 'PENDING'::"MetaLeadEventStatus"
            AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= NOW())
            AND "attemptCount" < ${META_LEAD_MAX_ATTEMPTS}
          ORDER BY "receivedAt" ASC
          LIMIT ${safeLimit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE meta_lead_events AS e
        SET status = 'PROCESSING'::"MetaLeadEventStatus",
            "attemptCount" = e."attemptCount" + 1,
            "updatedAt" = NOW()
        FROM next_events
        WHERE e.id = next_events.id
        RETURNING e.id;
      `;

      return claimedRows.map((row) => row.id);
    });
  },

  /**
   * Processes a single claimed `MetaLeadEvent`:
   * 1. Guards against duplicate `MetaLeadImport` records.
   * 2. Decrypts tenant-bound Page token and fetches lead details from Meta Graph API.
   * 3. Normalizes fields and resolves/creates Customer via existing duplicate-safe service.
   * 4. Creates Enquiry via `enquiryService.createEnquiry()` assigned to Agency Owner.
   * 5. Records `MetaLeadImport`, updates event to PROCESSED, and logs audit event.
   */
  async processSingleEvent(
    eventId: string,
    options?: {
      graphClient?: ReturnType<typeof createMetaGraphClient>;
      apiVersion?: string;
    }
  ): Promise<"processed" | "retried" | "failed" | "duplicate"> {
    const event = await prisma.metaLeadEvent.findUnique({
      where: { id: eventId },
    });

    if (!event) {
      return "failed";
    }

    // 1. Idempotency check: if import already exists, reconcile status safely
    const existingImport = await prisma.metaLeadImport.findUnique({
      where: { leadgenId: event.leadgenId },
      select: { id: true },
    });
    if (existingImport) {
      await prisma.metaLeadEvent.update({
        where: { id: event.id },
        data: {
          status: MetaLeadEventStatus.PROCESSED,
          processedAt: new Date(),
          nextRetryAt: null,
          lastError: null,
        },
      });
      return "duplicate";
    }

    try {
      if (!event.agencyId) {
        throw new MetaPermanentLeadError("No workspace linked to this webhook event.");
      }

      const activePage = await prisma.metaConnectedPage.findFirst({
        where: {
          agencyId: event.agencyId,
          pageId: event.pageId,
          isActive: true,
        },
        include: {
          integration: {
            select: { id: true, status: true },
          },
        },
      });

      if (!activePage || activePage.integration.status !== MetaIntegrationStatus.CONNECTED) {
        throw new MetaPermanentLeadError("Facebook Page is disconnected or inactive.");
      }

      if (!activePage.encryptedPageToken) {
        throw new MetaPermanentLeadError("Missing encrypted Page access token.");
      }

      if (!event.formId) {
        throw new MetaPermanentLeadError("Webhook event is missing form_id.");
      }

      const leadForm = await prisma.metaLeadForm.findUnique({
        where: {
          connectedPageId_formId: {
            connectedPageId: activePage.id,
            formId: event.formId,
          },
        },
      });

      if (!leadForm || !leadForm.isEnabled) {
        throw new MetaPermanentLeadError("Lead form is disabled or not registered.");
      }

      // 2. Decrypt Page token with tenant-bound AAD and fetch lead details from Graph API
      const keyRing = getMetaTokenKeyRingFromEnv();
      const pageAccessToken = decryptMetaToken(activePage.encryptedPageToken, {
        aad: buildPageTokenAad(event.agencyId, activePage.pageId),
        keyRing,
      });

      const graph = options?.graphClient ?? createMetaGraphClient({ apiVersion: options?.apiVersion });
      const leadRecord = await graph.getLeadById(event.leadgenId, pageAccessToken);

      // 3. Normalize arbitrary Meta form fields
      const normalized = normalizeMetaLeadFields({
        fieldData: leadRecord.field_data,
        platform: leadRecord.platform,
        formName: leadForm.formName,
        campaignName: leadRecord.campaign_name,
        adName: leadRecord.ad_name,
      });

      // 4. Resolve Agency Owner for default enquiry assignment (respects membership & agency isolation)
      const ownerUser = await prisma.user.findFirst({
        where: {
          agencyId: event.agencyId,
          role: UserRole.AGENCY_OWNER,
          isActive: true,
        },
        select: { id: true, name: true, role: true },
      });

      const assigneeActor = ownerUser
        ? {
            userId: ownerUser.id,
            userName: ownerUser.name || undefined,
            role: ownerUser.role,
          }
        : undefined;

      // 5. Resolve or create customer using existing duplicate-safe customer service
      let resolvedCustomer;
      try {
        resolvedCustomer = await customerService.resolveOrCreateCustomerForEnquiry(event.agencyId, {
          name: normalized.name,
          phone: normalized.phone || "Not provided",
          email: normalized.email,
        });
      } catch (err) {
        if (err instanceof Error && err.name === "ConflictError") {
          throw new MetaPermanentLeadError(
            "Customer match conflict between submitted phone and email. Review manually."
          );
        }
        throw err;
      }

      // 6. Create enquiry via existing enquiryService (preserves numbering, rules, and assignment)
      const enquiry = await enquiryService.createEnquiry(
        event.agencyId,
        {
          customerId: resolvedCustomer.customer.id,
          title: `${normalized.destination} (${normalized.source === "INSTAGRAM" ? "Instagram" : "Facebook"} Lead)`,
          destination: normalized.destination,
          startDate: normalized.startDate ? new Date(normalized.startDate) : undefined,
          adults: normalized.adults,
          children: normalized.children,
          infants: 0,
          budget: normalized.budget ?? undefined,
          currency: "INR",
          source: normalized.source,
          priority: EnquiryPriority.MEDIUM,
          status: EnquiryStatus.NEW,
          notes: normalized.notes || undefined,
          internalNotes: `Imported from Meta Lead Ads (Lead ID: ${event.leadgenId})`,
          transportRequired: false,
        },
        assigneeActor
      );

      // 7. Record MetaLeadImport, mark event PROCESSED, update form lastLeadAt, and audit log atomically
      const metaCreatedAt = leadRecord.created_time ? new Date(leadRecord.created_time) : null;
      const validMetaCreatedAt =
        metaCreatedAt && !Number.isNaN(metaCreatedAt.getTime()) ? metaCreatedAt : null;
      const now = new Date();

      await prisma.$transaction(async (tx) => {
        await tx.metaLeadImport.create({
          data: {
            agencyId: event.agencyId!,
            leadEventId: event.id,
            connectedPageId: activePage.id,
            leadFormId: leadForm.id,
            leadgenId: event.leadgenId,
            customerId: resolvedCustomer.customer.id,
            enquiryId: enquiry.id,
            platform: normalized.platform,
            adId: leadRecord.ad_id || null,
            adName: leadRecord.ad_name || null,
            adsetId: leadRecord.adset_id || null,
            adsetName: leadRecord.adset_name || null,
            campaignId: leadRecord.campaign_id || null,
            campaignName: leadRecord.campaign_name || null,
            rawFieldDataJson: normalized.originalFields as Prisma.InputJsonObject,
            metaCreatedAt: validMetaCreatedAt,
            importedAt: now,
          },
        });

        await tx.metaLeadForm.update({
          where: { id: leadForm.id },
          data: { lastLeadAt: now },
        });

        await tx.metaLeadEvent.update({
          where: { id: event.id },
          data: {
            status: MetaLeadEventStatus.PROCESSED,
            processedAt: now,
            nextRetryAt: null,
            lastError: null,
          },
        });

        await agencyAuditService
          .logEvent(
            {
              agencyId: event.agencyId!,
              actorUserId: assigneeActor?.userId || "SYSTEM_META_WEBHOOK",
              action: "META_LEAD_IMPORTED",
              entityType: "ENQUIRY",
              entityId: enquiry.id,
              metadata: {
                leadgenId: event.leadgenId,
                platform: normalized.platform,
                formId: leadForm.formId,
                formName: leadForm.formName,
                campaignName: leadRecord.campaign_name || null,
                customerReused: resolvedCustomer.isExisting,
              },
            },
            tx
          )
          .catch(() => {});
      });

      return "processed";
    } catch (err) {
      // Catch P2002 race condition on MetaLeadImport creation
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        await prisma.metaLeadEvent.update({
          where: { id: event.id },
          data: {
            status: MetaLeadEventStatus.PROCESSED,
            processedAt: new Date(),
            nextRetryAt: null,
            lastError: null,
          },
        });
        return "duplicate";
      }

      const classified = classifyMetaProcessingError(err);
      const now = new Date();

      if (classified.markIntegrationExpired && event.agencyId) {
        await prisma.metaIntegration
          .updateMany({
            where: {
              agencyId: event.agencyId,
              connectedPages: { some: { pageId: event.pageId } },
            },
            data: {
              status: MetaIntegrationStatus.EXPIRED,
              lastError: classified.sanitizedMessage,
              lastCheckedAt: now,
            },
          })
          .catch(() => {});
      }

      const shouldRetry = classified.retryable && event.attemptCount < META_LEAD_MAX_ATTEMPTS;
      const nextRetryAt = shouldRetry
        ? new Date(now.getTime() + calculateMetaRetryDelayMs(event.attemptCount))
        : null;

      await prisma.metaLeadEvent.update({
        where: { id: event.id },
        data: {
          status: shouldRetry ? MetaLeadEventStatus.PENDING : MetaLeadEventStatus.FAILED,
          nextRetryAt,
          lastError: classified.sanitizedMessage,
        },
      });

      const logContext = {
        agencyId: event.agencyId ?? undefined,
        entityType: "META_LEAD_EVENT",
        entityId: event.id,
        leadgenId: event.leadgenId,
        pageId: event.pageId,
        formId: event.formId ?? undefined,
        attemptCount: event.attemptCount,
        maxAttempts: META_LEAD_MAX_ATTEMPTS,
        retryable: classified.retryable,
        markIntegrationExpired: classified.markIntegrationExpired,
      };

      if (shouldRetry) {
        logger.warn("Meta lead event scheduled for retry", {
          ...logContext,
          nextRetryAt: nextRetryAt?.toISOString(),
          reason: classified.sanitizedMessage,
        });
      } else {
        logger.error("Meta lead event permanently failed", {
          ...logContext,
          reason: classified.sanitizedMessage,
        });
      }

      return shouldRetry ? "retried" : "failed";
    }
  },

  /**
   * Clears temporary webhook payload JSON for completed/ignored events past retention.
   * Preserves CRM records and attribution history.
   */
  async pruneExpiredWebhookPayloads(retentionDays?: number): Promise<number> {
    const days = retentionDays ?? getMetaRawPayloadRetentionDays();
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const result = await prisma.metaLeadEvent.updateMany({
      where: {
        status: { in: [MetaLeadEventStatus.PROCESSED, MetaLeadEventStatus.IGNORED] },
        receivedAt: { lt: cutoff },
      },
      data: {
        rawPayloadJson: { pruned: true } as Prisma.InputJsonObject,
      },
    });

    return result.count;
  },

  /**
   * Claims and processes a controlled batch of pending Meta Lead Ads webhook events.
   */
  async processPendingBatch(options?: {
    batchSize?: number;
    prunePayloads?: boolean;
  }): Promise<ProcessBatchSummary> {
    const summary: ProcessBatchSummary = {
      claimed: 0,
      processed: 0,
      retried: 0,
      failed: 0,
      skippedDuplicates: 0,
      prunedPayloads: 0,
    };

    const eventIds = await this.claimPendingEvents(options?.batchSize ?? 20);
    summary.claimed = eventIds.length;

    for (const eventId of eventIds) {
      const outcome = await this.processSingleEvent(eventId);
      if (outcome === "processed") summary.processed += 1;
      else if (outcome === "retried") summary.retried += 1;
      else if (outcome === "failed") summary.failed += 1;
      else summary.skippedDuplicates += 1;
    }

    if (options?.prunePayloads !== false) {
      summary.prunedPayloads = await this.pruneExpiredWebhookPayloads().catch(() => 0);
    }

    return summary;
  },
};
