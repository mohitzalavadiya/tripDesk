import { ConflictError, NotFoundError, ValidationError } from "@/lib/api";
import {
  deriveMetaPageConnectionState,
  evaluateMetaPermissions,
  extractAuthorizedMetaPageIds,
  isAppSubscribedToLeadgen,
  type MetaPageConnectionState,
} from "@/lib/meta/meta-connection-state";
import {
  classifyMetaImportStatus,
  type MetaLeadImportStatus,
} from "@/lib/meta/meta-import-status";
import { createMetaGraphClient, MetaGraphApiError, type MetaPageAccount } from "@/lib/meta/meta-graph-client";
import { hashOAuthStateNonce } from "@/lib/meta/meta-oauth-state";
import prisma from "@/lib/prisma";
import {
  decryptMetaToken,
  encryptMetaToken,
  getMetaTokenKeyRingFromEnv,
} from "@/lib/security/token-crypto";
import { agencyAuditService } from "@/lib/services/agency-audit-service";
import { MetaIntegrationStatus, Prisma } from "@prisma/client";
import "server-only";

export function buildUserTokenAad(agencyId: string, metaUserId: string): string {
  return `agency:${agencyId}:meta_user:${metaUserId}`;
}

export function buildPageTokenAad(agencyId: string, pageId: string): string {
  return `agency:${agencyId}:meta_page:${pageId}`;
}

export interface MetaActor {
  userId: string;
  userName?: string;
  role?: string;
}

export interface SanitizedMetaLeadForm {
  id: string;
  formId: string;
  formName: string;
  metaStatus: string | null;
  locale: string | null;
  isEnabled: boolean;
  lastLeadAt: Date | null;
  lastSyncedAt: Date | null;
}

export interface SanitizedMetaConnectedPage {
  id: string;
  pageId: string;
  pageName: string;
  instagramBusinessId: string | null;
  instagramUsername: string | null;
  isSubscribed: boolean;
  subscribedFields: string[];
  isActive: boolean;
  hasPageToken: boolean;
  connectionState: MetaPageConnectionState;
  lastSyncAt: Date | null;
  lastError: string | null;
  leadForms: SanitizedMetaLeadForm[];
}

export interface SanitizedMetaOperationalStats {
  lastWebhookReceivedAt: Date | null;
  lastSuccessfulImportAt: Date | null;
  lastWorkerSyncAt: Date | null;
  pendingEventsCount: number;
  failedEventsCount: number;
}

export interface SanitizedMetaRecentImport {
  id: string;
  platform: string;
  campaignName: string | null;
  adName: string | null;
  customerId: string | null;
  enquiryId: string | null;
  importStatus: MetaLeadImportStatus;
  importedAt: Date;
}

export interface SanitizedMetaFailedEvent {
  id: string;
  leadgenId: string;
  pageId: string;
  formId: string | null;
  attemptCount: number;
  lastError: string | null;
  receivedAt: Date;
  updatedAt: Date;
}

export interface SanitizedMetaIntegrationStatus {
  connected: boolean;
  integration: {
    id: string;
    metaUserId: string;
    metaUserName: string | null;
    status: MetaIntegrationStatus;
    scopes: string[];
    tokenExpiresAt: Date | null;
    lastCheckedAt: Date | null;
    lastError: string | null;
    disconnectedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  } | null;
  pages: SanitizedMetaConnectedPage[];
  stats: SanitizedMetaOperationalStats;
  recentImports: SanitizedMetaRecentImport[];
  failedEvents: SanitizedMetaFailedEvent[];
}

export const metaIntegrationService = {
  /**
   * Returns sanitized connection status for an agency.
   * Never returns encrypted or decrypted tokens.
   */
  async getStatus(agencyId: string): Promise<SanitizedMetaIntegrationStatus> {
    const integration = await prisma.metaIntegration.findFirst({
      where: {
        agencyId,
        status: { not: MetaIntegrationStatus.DISCONNECTED },
      },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        metaUserId: true,
        metaUserName: true,
        status: true,
        scopes: true,
        tokenExpiresAt: true,
        lastCheckedAt: true,
        lastError: true,
        disconnectedAt: true,
        createdAt: true,
        updatedAt: true,
        connectedPages: {
          orderBy: [{ isActive: "desc" }, { pageName: "asc" }],
          select: {
            id: true,
            pageId: true,
            pageName: true,
            instagramBusinessId: true,
            instagramUsername: true,
            isSubscribed: true,
            subscribedFields: true,
            isActive: true,
            encryptedPageToken: true,
            lastSyncAt: true,
            lastError: true,
            leadForms: {
              orderBy: { formName: "asc" },
              select: {
                id: true,
                formId: true,
                formName: true,
                metaStatus: true,
                locale: true,
                isEnabled: true,
                lastLeadAt: true,
                lastSyncedAt: true,
              },
            },
          },
        },
      },
    });

    const [
      pendingEventsCount,
      failedEventsCount,
      lastWebhook,
      lastImport,
      rawRecentImports,
      failedEvents,
    ] = await Promise.all([
      prisma.metaLeadEvent.count({
        where: { agencyId, status: { in: ["PENDING", "PROCESSING"] } },
      }),
      prisma.metaLeadEvent.count({
        where: { agencyId, status: "FAILED" },
      }),
      prisma.metaLeadEvent.findFirst({
        where: {
          agencyId,
          rawPayloadJson: {
            path: ["ingestionSource"],
            equals: "WEBHOOK",
          },
        },
        orderBy: { receivedAt: "desc" },
        select: { receivedAt: true },
      }),
      prisma.metaLeadImport.findFirst({
        where: { agencyId },
        orderBy: { importedAt: "desc" },
        select: { importedAt: true },
      }),
      prisma.metaLeadImport.findMany({
        where: { agencyId },
        orderBy: { importedAt: "desc" },
        take: 5,
        select: {
          id: true,
          platform: true,
          campaignName: true,
          adName: true,
          customerId: true,
          enquiryId: true,
          importedAt: true,
        },
      }),
      prisma.metaLeadEvent.findMany({
        where: { agencyId, status: "FAILED" },
        orderBy: { updatedAt: "desc" },
        take: 5,
        select: {
          id: true,
          leadgenId: true,
          pageId: true,
          formId: true,
          attemptCount: true,
          lastError: true,
          receivedAt: true,
          updatedAt: true,
        },
      }),
    ]);

    const recentImports: SanitizedMetaRecentImport[] = rawRecentImports.map((item) => ({
      ...item,
      importStatus: classifyMetaImportStatus(item),
    }));

    const latestPageSyncAt = integration
      ? integration.connectedPages.reduce<Date | null>((latest, page) => {
          if (!page.lastSyncAt) return latest;
          if (!latest || page.lastSyncAt.getTime() > latest.getTime()) return page.lastSyncAt;
          return latest;
        }, null)
      : null;

    const lastWorkerSyncAt =
      latestPageSyncAt && integration?.lastCheckedAt
        ? latestPageSyncAt.getTime() >= integration.lastCheckedAt.getTime()
          ? latestPageSyncAt
          : integration.lastCheckedAt
        : latestPageSyncAt ?? integration?.lastCheckedAt ?? null;

    const stats: SanitizedMetaOperationalStats = {
      lastWebhookReceivedAt: lastWebhook?.receivedAt ?? null,
      lastSuccessfulImportAt: lastImport?.importedAt ?? null,
      lastWorkerSyncAt,
      pendingEventsCount,
      failedEventsCount,
    };

    if (!integration) {
      return { connected: false, integration: null, pages: [], stats, recentImports, failedEvents };
    }

    const { connectedPages, ...summary } = integration;
    const sanitizedPages: SanitizedMetaConnectedPage[] = connectedPages.map(
      ({ encryptedPageToken, ...page }) => {
        const hasPageToken = Boolean(encryptedPageToken);
        return {
          ...page,
          hasPageToken,
          connectionState: deriveMetaPageConnectionState({
            isActive: page.isActive,
            hasPageToken,
            isSubscribed: page.isSubscribed,
            subscribedFields: page.subscribedFields,
            lastError: page.lastError,
          }),
        };
      }
    );

    return {
      connected: summary.status === MetaIntegrationStatus.CONNECTED,
      integration: summary,
      pages: sanitizedPages,
      stats,
      recentImports,
      failedEvents,
    };
  },

  /**
   * Atomically consumes an OAuth state nonce to prevent replay attacks across serverless instances.
   * Uses a transaction-scoped PostgreSQL advisory lock + AgencyAuditLog (stores only SHA-256 hash).
   * Returns true if this call consumed the nonce (first use), false if it was already used (replay).
   */
  async consumeOAuthStateNonce(params: {
    agencyId: string;
    userId: string;
    nonce: string;
  }): Promise<boolean> {
    const nonceHash = hashOAuthStateNonce(params.nonce);

    return prisma.$transaction(async (tx) => {
      // Serialize concurrent replay attempts for the same nonce hash
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${nonceHash}))`;

      const existing = await tx.agencyAuditLog.findFirst({
        where: {
          agencyId: params.agencyId,
          action: "META_OAUTH_STATE_CONSUMED",
          entityType: "META_OAUTH_STATE",
          entityId: nonceHash,
        },
        select: { id: true },
      });

      if (existing) {
        return false;
      }

      await tx.agencyAuditLog.create({
        data: {
          agencyId: params.agencyId,
          actorUserId: params.userId,
          action: "META_OAUTH_STATE_CONSUMED",
          entityType: "META_OAUTH_STATE",
          entityId: nonceHash,
          metadata: {
            source: "meta_oauth_callback",
          },
        },
      });

      return true;
    });
  },

  /**
   * Validates and persists a newly completed Meta OAuth connection.
   * Does NOT overwrite an existing working connection until the new token and identity
   * are verified via Meta Graph API.
   */
  async completeOAuthConnection(params: {
    agencyId: string;
    actor: MetaActor;
    shortLivedUserToken: string;
    appId: string;
    appSecret: string;
    apiVersion?: string;
    expiresIn?: number;
    graphClient?: ReturnType<typeof createMetaGraphClient>;
  }): Promise<SanitizedMetaIntegrationStatus> {
    const keyRing = getMetaTokenKeyRingFromEnv();
    const graph = params.graphClient ?? createMetaGraphClient({ apiVersion: params.apiVersion });

    // 1. Exchange for long-lived user token (gracefully fallback to short-lived if rejected)
    let activeUserToken = params.shortLivedUserToken;
    let expiresInSeconds = params.expiresIn;
    try {
      const longLived = await graph.exchangeForLongLivedToken({
        appId: params.appId,
        appSecret: params.appSecret,
        shortLivedUserToken: params.shortLivedUserToken,
      });
      if (longLived?.access_token) {
        activeUserToken = longLived.access_token;
        expiresInSeconds = longLived.expires_in ?? expiresInSeconds;
      }
    } catch {
      // Keep validated short-lived token if long-lived exchange fails
    }

    // 2. Verify identity, ACTUAL granted permissions, and managed pages BEFORE mutating database.
    //    If any check fails, abort without overwriting existing working credentials.
    const me = await graph.getMe(activeUserToken);
    if (!me?.id) {
      throw new ValidationError("Unable to verify Meta account identity.");
    }

    let grantedPermissionsRes;
    try {
      grantedPermissionsRes = await graph.getGrantedPermissions(activeUserToken);
    } catch (err) {
      if (err instanceof MetaGraphApiError && err.isAuthError) {
        throw err;
      }
      throw new ValidationError(
        "Unable to verify granted Meta permissions right now. Please try reconnecting."
      );
    }

    const permEval = evaluateMetaPermissions(grantedPermissionsRes?.data);
    if (!permEval.valid) {
      throw new ValidationError(
        permEval.message || "Required Meta Lead Ads permissions were not granted."
      );
    }

    let managedPages: MetaPageAccount[] = [];
    try {
      const pageRes = await graph.getManagedPages(activeUserToken);
      if (!Array.isArray(pageRes?.data)) {
        throw new ValidationError("Meta returned an invalid managed Pages response.");
      }
      managedPages = pageRes.data;
    } catch (err) {
      if (err instanceof ValidationError || err instanceof MetaGraphApiError) {
        throw err;
      }
      throw new ValidationError(
        "Unable to retrieve your managed Facebook Pages from Meta. Please reconnect."
      );
    }

    // Fallback for Facebook Login for Business: `/me/accounts` may return `[]` or omit
    // Page access tokens even when `debug_token.granular_scopes` explicitly authorizes Pages.
    const discoveredPageIdsWithToken = new Set(
      managedPages
        .filter((p) => p?.id && typeof p.access_token === "string" && p.access_token.trim().length > 0)
        .map((p) => String(p.id).trim())
    );

    if (discoveredPageIdsWithToken.size === 0 || managedPages.length === 0) {
      try {
        const debugRes = await graph.debugToken(activeUserToken, params.appId, params.appSecret);
        const authorizedPageIds = extractAuthorizedMetaPageIds(debugRes?.data, params.appId);

        for (const authorizedPageId of authorizedPageIds) {
          if (discoveredPageIdsWithToken.has(authorizedPageId)) continue;
          try {
            const directPage = await graph.getPageById(authorizedPageId, activeUserToken);
            if (!directPage?.id || String(directPage.id).trim() !== authorizedPageId) {
              continue;
            }
            const existingIdx = managedPages.findIndex(
              (p) => String(p?.id || "").trim() === authorizedPageId
            );
            if (existingIdx >= 0) {
              managedPages[existingIdx] = directPage;
            } else {
              managedPages.push(directPage);
            }
            if (typeof directPage.access_token === "string" && directPage.access_token.trim().length > 0) {
              discoveredPageIdsWithToken.add(authorizedPageId);
            }
          } catch (err) {
            if (err instanceof MetaGraphApiError && err.isAuthError) {
              throw err;
            }
            // Fail closed for this Page; never fabricate a token
          }
        }
      } catch (err) {
        if (err instanceof MetaGraphApiError && err.isAuthError) {
          throw err;
        }
        // Fail closed: keep whatever /me/accounts returned without corrupting existing tokens
      }
    }

    const tokenExpiresAt =
      typeof expiresInSeconds === "number" && expiresInSeconds > 0
        ? new Date(Date.now() + expiresInSeconds * 1000)
        : null;

    const encryptedUserToken = encryptMetaToken(activeUserToken, {
      aad: buildUserTokenAad(params.agencyId, me.id),
      keyRing,
    });

    const now = new Date();

    // 3. Persist atomically inside a transaction
    await prisma.$transaction(async (tx) => {
      const integration = await tx.metaIntegration.upsert({
        where: {
          agencyId_metaUserId: {
            agencyId: params.agencyId,
            metaUserId: me.id,
          },
        },
        create: {
          agencyId: params.agencyId,
          metaUserId: me.id,
          metaUserName: me.name || null,
          encryptedUserToken,
          tokenKeyVersion: keyRing.currentVersion,
          tokenExpiresAt,
          scopes: permEval.granted,
          status: MetaIntegrationStatus.CONNECTED,
          connectedByUserId: params.actor.userId,
          lastError: null,
          lastCheckedAt: now,
          disconnectedAt: null,
          disconnectedBy: null,
        },
        update: {
          metaUserName: me.name || null,
          encryptedUserToken,
          tokenKeyVersion: keyRing.currentVersion,
          tokenExpiresAt,
          scopes: permEval.granted,
          status: MetaIntegrationStatus.CONNECTED,
          connectedByUserId: params.actor.userId,
          lastError: null,
          lastCheckedAt: now,
          disconnectedAt: null,
          disconnectedBy: null,
        },
        select: { id: true },
      });

      // Upsert discovered pages as INACTIVE by default unless already active for THIS agency
      for (const page of managedPages) {
        if (!page?.id || !page?.name) continue;

        const existingForAgency = await tx.metaConnectedPage.findUnique({
          where: {
            agencyId_pageId: {
              agencyId: params.agencyId,
              pageId: page.id,
            },
          },
          select: { id: true, isActive: true },
        });

        const rawPageToken =
          typeof page.access_token === "string" ? page.access_token.trim() : "";
        const encryptedPageToken = rawPageToken
          ? encryptMetaToken(rawPageToken, {
              aad: buildPageTokenAad(params.agencyId, page.id),
              keyRing,
            })
          : null;
        const missingTokenError = encryptedPageToken
          ? null
          : "Meta did not return a Page access token for this Page. Please reconnect and grant full Page access.";

        if (existingForAgency) {
          await tx.metaConnectedPage.update({
            where: { id: existingForAgency.id },
            data: {
              integrationId: integration.id,
              pageName: page.name,
              // Never overwrite an existing valid encrypted Page token with null
              ...(encryptedPageToken
                ? {
                    encryptedPageToken,
                    tokenKeyVersion: keyRing.currentVersion,
                    lastError: null,
                  }
                : {
                    lastError: missingTokenError,
                  }),
              instagramBusinessId: page.instagram_business_account?.id ?? null,
              instagramUsername: page.instagram_business_account?.username ?? null,
              lastSyncAt: now,
            },
          });
        } else {
          // Do not auto-activate during OAuth callback; avoids colliding with another agency
          // until the owner explicitly selects the Page.
          await tx.metaConnectedPage.create({
            data: {
              agencyId: params.agencyId,
              integrationId: integration.id,
              pageId: page.id,
              pageName: page.name,
              encryptedPageToken,
              tokenKeyVersion: keyRing.currentVersion,
              instagramBusinessId: page.instagram_business_account?.id ?? null,
              instagramUsername: page.instagram_business_account?.username ?? null,
              isActive: false,
              isSubscribed: false,
              lastSyncAt: now,
              lastError: missingTokenError,
            },
          });
        }
      }

      await agencyAuditService
        .logEvent(
          {
            agencyId: params.agencyId,
            actorUserId: params.actor.userId,
            action: "META_ACCOUNT_CONNECTED",
            entityType: "META_INTEGRATION",
            entityId: integration.id,
            metadata: {
              actorName: params.actor.userName || "Agency Owner",
              actorRole: params.actor.role,
              metaUserId: me.id,
              pagesDiscovered: managedPages.length,
            },
          },
          tx
        )
        .catch(() => {});
    });

    return this.getStatus(params.agencyId);
  },

  /**
   * Select/activate or deselect/deactivate a Facebook Page for this agency.
   * Enforces single active agency owner per Meta Page without leaking the other agency's identity.
   */
  async setPageSelection(params: {
    agencyId: string;
    pageRecordId: string;
    isActive: boolean;
    actor: MetaActor;
    graphClient?: ReturnType<typeof createMetaGraphClient>;
  }): Promise<SanitizedMetaIntegrationStatus> {
    const page = await prisma.metaConnectedPage.findFirst({
      where: {
        id: params.pageRecordId,
        agencyId: params.agencyId,
      },
      include: {
        integration: {
          select: {
            id: true,
            metaUserId: true,
            encryptedUserToken: true,
            status: true,
          },
        },
      },
    });

    if (!page) {
      throw new NotFoundError("Meta Page not found for this agency.");
    }

    if (params.isActive && page.integration.status !== MetaIntegrationStatus.CONNECTED) {
      throw new ValidationError("Please reconnect your Meta account before enabling Pages.");
    }

    const now = new Date();
    const keyRing = getMetaTokenKeyRingFromEnv();
    const graph = params.graphClient ?? createMetaGraphClient();

    if (params.isActive) {
      // Check if another agency currently holds an active connection for this Page
      const otherActiveOwner = await prisma.metaConnectedPage.findFirst({
        where: {
          pageId: page.pageId,
          isActive: true,
          agencyId: { not: params.agencyId },
        },
        select: { id: true },
      });

      if (otherActiveOwner) {
        throw new ConflictError(
          "This Facebook Page is currently connected to another workspace. Please disconnect it there first before connecting it here."
        );
      }

      // Safe recovery: if encryptedPageToken is missing, try recovering via stored user token
      // strictly restricted to Page IDs authorized in `debug_token.granular_scopes`.
      let activeEncryptedPageToken = page.encryptedPageToken;
      if (!activeEncryptedPageToken) {
        const appId = process.env.META_APP_ID?.trim();
        const appSecret = process.env.META_APP_SECRET?.trim();
        let recoveryError: string | null = null;

        if (page.integration.encryptedUserToken && appId && appSecret) {
          try {
            const userToken = decryptMetaToken(page.integration.encryptedUserToken, {
              aad: buildUserTokenAad(params.agencyId, page.integration.metaUserId),
              keyRing,
            });
            const debugRes = await graph.debugToken(userToken, appId, appSecret);
            const authorizedIds = extractAuthorizedMetaPageIds(debugRes?.data, appId);

            if (!authorizedIds.includes(page.pageId)) {
              recoveryError =
                "This Facebook Page is not authorized for the required Lead Ads permissions. Please reconnect and grant access to this Page.";
            } else {
              const directPage = await graph.getPageById(page.pageId, userToken);
              const returnedId = String(directPage?.id || "").trim();
              const rawPageToken =
                typeof directPage?.access_token === "string"
                  ? directPage.access_token.trim()
                  : "";

              if (returnedId !== page.pageId || !rawPageToken) {
                recoveryError =
                  "Meta did not return a valid Page access token for this Page. Please reconnect your Meta account.";
              } else {
                const newlyEncrypted = encryptMetaToken(rawPageToken, {
                  aad: buildPageTokenAad(params.agencyId, page.pageId),
                  keyRing,
                });
                // Idempotent conditional write: never overwrite a concurrently persisted token
                await prisma.metaConnectedPage.updateMany({
                  where: {
                    id: page.id,
                    agencyId: params.agencyId,
                    encryptedPageToken: null,
                  },
                  data: {
                    encryptedPageToken: newlyEncrypted,
                    tokenKeyVersion: keyRing.currentVersion,
                    pageName: directPage.name || page.pageName,
                    lastError: null,
                  },
                });
                const refreshed = await prisma.metaConnectedPage.findFirst({
                  where: { id: page.id, agencyId: params.agencyId },
                  select: { encryptedPageToken: true },
                });
                activeEncryptedPageToken = refreshed?.encryptedPageToken ?? newlyEncrypted;
              }
            }
          } catch (err) {
            if (err instanceof MetaGraphApiError && err.isAuthError) {
              await prisma.metaIntegration
                .update({
                  where: { id: page.integration.id },
                  data: {
                    status: MetaIntegrationStatus.EXPIRED,
                    lastError: err.message,
                    lastCheckedAt: now,
                  },
                })
                .catch(() => {});
              recoveryError =
                "Meta authorization has expired or been revoked. Please reconnect your Meta account.";
            } else {
              recoveryError =
                "Page access token is missing and could not be recovered right now. Please reconnect your Meta account.";
            }
          }
        }

        if (!activeEncryptedPageToken) {
          const missingMsg =
            recoveryError ||
            "Page access token is missing. Please reconnect your Meta account before enabling this Page.";
          await prisma.metaConnectedPage
            .update({
              where: { id: page.id },
              data: {
                isActive: false,
                isSubscribed: false,
                subscribedFields: [],
                lastError: missingMsg,
              },
            })
            .catch(() => {});
          throw new ValidationError(missingMsg);
        }
      }

      let pageToken: string;
      try {
        pageToken = decryptMetaToken(activeEncryptedPageToken, {
          aad: buildPageTokenAad(params.agencyId, page.pageId),
          keyRing,
        });
      } catch {
        const decryptMsg =
          "Unable to read the stored Page access token. Please reconnect your Meta account.";
        await prisma.metaConnectedPage
          .update({
            where: { id: page.id },
            data: {
              isActive: false,
              isSubscribed: false,
              subscribedFields: [],
              lastError: decryptMsg,
            },
          })
          .catch(() => {});
        throw new ValidationError(decryptMsg);
      }

      // Verify existing subscription BEFORE mutating, then subscribe if needed and re-verify.
      // Never assume subscription succeeded without verified `GET /{pageId}/subscribed_apps` confirmation.
      const configuredAppId = process.env.META_APP_ID?.trim() || undefined;
      let isSubscribed = false;
      let syncError: string | null = null;
      let syncedForms: Array<{
        id: string;
        name: string;
        status?: string;
        locale?: string;
      }> = [];

      try {
        const existingSubs = await graph.getPageSubscribedApps(page.pageId, pageToken);
        if (isAppSubscribedToLeadgen(existingSubs?.data, configuredAppId)) {
          isSubscribed = true;
        } else {
          await graph.subscribePageToLeadgen(page.pageId, pageToken);
          const verifiedSubs = await graph.getPageSubscribedApps(page.pageId, pageToken);
          isSubscribed = isAppSubscribedToLeadgen(verifiedSubs?.data, configuredAppId);
          if (!isSubscribed) {
            syncError =
              "Page webhook subscription could not be verified for leadgen. Please re-select the Page to retry.";
          }
        }
      } catch (err) {
        if (err instanceof MetaGraphApiError) {
          if (err.isAuthError) {
            await prisma.metaIntegration.update({
              where: { id: page.integration.id },
              data: { status: MetaIntegrationStatus.EXPIRED, lastError: err.message, lastCheckedAt: now },
            });
            await prisma.metaConnectedPage
              .update({
                where: { id: page.id },
                data: {
                  isActive: false,
                  isSubscribed: false,
                  subscribedFields: [],
                  lastError: "Meta authorization for this Page is expired or revoked. Please reconnect.",
                },
              })
              .catch(() => {});
            throw new ValidationError(
              "Meta authorization for this Page is expired or revoked. Please reconnect your Meta account."
            );
          }
          syncError = `Webhook subscription verification unavailable (${err.isRateLimit ? "rate limit" : "Meta API error"}). Please retry.`;
        } else {
          syncError = "Webhook subscription verification unavailable. Please retry.";
        }
      }

      try {
        const formsRes = await graph.getPageLeadForms(page.pageId, pageToken);
        syncedForms = Array.isArray(formsRes?.data) ? formsRes.data : [];
      } catch (err) {
        if (err instanceof MetaGraphApiError && err.isAuthError) {
          await prisma.metaIntegration.update({
            where: { id: page.integration.id },
            data: { status: MetaIntegrationStatus.EXPIRED, lastError: err.message, lastCheckedAt: now },
          });
          throw new ValidationError(
            "Meta authorization expired while syncing lead forms. Please reconnect your Meta account."
          );
        }
        if (!syncError) {
          syncError =
            err instanceof MetaGraphApiError
              ? err.message
              : "Unable to sync lead forms from Meta.";
        }
      }

      try {
        await prisma.$transaction(async (tx) => {
          await tx.metaConnectedPage.update({
            where: { id: page.id },
            data: {
              isActive: true,
              isSubscribed,
              subscribedFields: isSubscribed ? ["leadgen"] : [],
              disconnectedAt: null,
              lastSyncAt: now,
              lastError: syncError,
            },
          });

          for (const form of syncedForms) {
            if (!form?.id || !form?.name) continue;
            await tx.metaLeadForm.upsert({
              where: {
                connectedPageId_formId: {
                  connectedPageId: page.id,
                  formId: form.id,
                },
              },
              create: {
                agencyId: params.agencyId,
                connectedPageId: page.id,
                formId: form.id,
                formName: form.name,
                metaStatus: form.status || null,
                locale: form.locale || null,
                isEnabled: false,
                lastSyncedAt: now,
              },
              update: {
                formName: form.name,
                metaStatus: form.status || null,
                locale: form.locale || null,
                lastSyncedAt: now,
              },
            });
          }

          await agencyAuditService
            .logEvent(
              {
                agencyId: params.agencyId,
                actorUserId: params.actor.userId,
                action: "META_PAGE_SELECTED",
                entityType: "META_CONNECTED_PAGE",
                entityId: page.id,
                metadata: {
                  actorName: params.actor.userName || "Agency Owner",
                  actorRole: params.actor.role,
                  pageId: page.pageId,
                  pageName: page.pageName,
                  isSubscribed,
                  formsSynced: syncedForms.length,
                },
              },
              tx
            )
            .catch(() => {});
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          throw new ConflictError(
            "This Facebook Page is currently connected to another workspace. Please disconnect it there first."
          );
        }
        throw err;
      }
    } else {
      // Deselect / deactivate Page
      if (page.encryptedPageToken && page.isSubscribed) {
        try {
          const pageToken = decryptMetaToken(page.encryptedPageToken, {
            aad: buildPageTokenAad(params.agencyId, page.pageId),
            keyRing,
          });
          await graph.unsubscribePageFromLeadgen(page.pageId, pageToken);
        } catch {
          // Proceed with local deactivation even if remote unsubscribe fails
        }
      }

      await prisma.$transaction(async (tx) => {
        await tx.metaConnectedPage.update({
          where: { id: page.id },
          data: {
            isActive: false,
            isSubscribed: false,
            subscribedFields: [],
            disconnectedAt: now,
            lastError: null,
          },
        });

        await agencyAuditService
          .logEvent(
            {
              agencyId: params.agencyId,
              actorUserId: params.actor.userId,
              action: "META_PAGE_DESELECTED",
              entityType: "META_CONNECTED_PAGE",
              entityId: page.id,
              metadata: {
                actorName: params.actor.userName || "Agency Owner",
                actorRole: params.actor.role,
                pageId: page.pageId,
                pageName: page.pageName,
              },
            },
            tx
          )
          .catch(() => {});
      });
    }

    return this.getStatus(params.agencyId);
  },

  /**
   * Enable or disable an individual Lead Form belonging to this agency.
   */
  async setLeadFormEnabled(params: {
    agencyId: string;
    leadFormRecordId: string;
    isEnabled: boolean;
    actor: MetaActor;
  }): Promise<SanitizedMetaIntegrationStatus> {
    const form = await prisma.metaLeadForm.findFirst({
      where: {
        id: params.leadFormRecordId,
        agencyId: params.agencyId,
      },
      select: { id: true, formId: true, formName: true, connectedPageId: true },
    });

    if (!form) {
      throw new NotFoundError("Meta Lead Form not found for this agency.");
    }

    await prisma.$transaction(async (tx) => {
      await tx.metaLeadForm.update({
        where: { id: form.id },
        data: { isEnabled: params.isEnabled },
      });

      await agencyAuditService
        .logEvent(
          {
            agencyId: params.agencyId,
            actorUserId: params.actor.userId,
            action: params.isEnabled ? "META_LEAD_FORM_ENABLED" : "META_LEAD_FORM_DISABLED",
            entityType: "META_LEAD_FORM",
            entityId: form.id,
            metadata: {
              actorName: params.actor.userName || "Agency Owner",
              actorRole: params.actor.role,
              formId: form.formId,
              formName: form.formName,
            },
          },
          tx
        )
        .catch(() => {});
    });

    return this.getStatus(params.agencyId);
  },

  /**
   * Safely disconnects the agency's Meta account:
   * - Best-effort remote unsubscribe & permission revocation
   * - Clears encrypted tokens locally
   * - Deactivates connected Pages (releases global partial unique index)
   * - Preserves all historical lead imports, customers, enquiries, and audit records
   */
  async disconnectIntegration(params: {
    agencyId: string;
    actor: MetaActor;
  }): Promise<{ disconnected: boolean; remoteRevoked: boolean }> {
    const integration = await prisma.metaIntegration.findFirst({
      where: {
        agencyId: params.agencyId,
        status: { not: MetaIntegrationStatus.DISCONNECTED },
      },
      include: {
        connectedPages: {
          where: { isActive: true },
        },
      },
    });

    if (!integration) {
      return { disconnected: false, remoteRevoked: false };
    }

    const graph = createMetaGraphClient();
    let keyRing;
    try {
      keyRing = getMetaTokenKeyRingFromEnv();
    } catch {
      keyRing = null;
    }

    let remoteRevoked = false;

    if (keyRing) {
      // Best-effort unsubscribe each active page
      for (const page of integration.connectedPages) {
        if (page.encryptedPageToken && page.isSubscribed) {
          try {
            const pageToken = decryptMetaToken(page.encryptedPageToken, {
              aad: buildPageTokenAad(params.agencyId, page.pageId),
              keyRing,
            });
            await graph.unsubscribePageFromLeadgen(page.pageId, pageToken);
          } catch {
            // Do not block local disconnect on remote failure
          }
        }
      }

      // Best-effort revoke Meta user permissions
      if (integration.encryptedUserToken) {
        try {
          const userToken = decryptMetaToken(integration.encryptedUserToken, {
            aad: buildUserTokenAad(params.agencyId, integration.metaUserId),
            keyRing,
          });
          const revokeRes = await graph.revokeAppPermissions(integration.metaUserId, userToken);
          remoteRevoked = Boolean(revokeRes?.success);
        } catch {
          // Do not block local disconnect on remote failure
        }
      }
    }

    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.metaConnectedPage.updateMany({
        where: { integrationId: integration.id, agencyId: params.agencyId },
        data: {
          isActive: false,
          isSubscribed: false,
          subscribedFields: [],
          encryptedPageToken: null,
          disconnectedAt: now,
          lastError: null,
        },
      });

      await tx.metaIntegration.update({
        where: { id: integration.id },
        data: {
          status: MetaIntegrationStatus.DISCONNECTED,
          encryptedUserToken: null,
          disconnectedAt: now,
          disconnectedBy: params.actor.userId,
          lastError: null,
        },
      });

      await agencyAuditService
        .logEvent(
          {
            agencyId: params.agencyId,
            actorUserId: params.actor.userId,
            action: "META_ACCOUNT_DISCONNECTED",
            entityType: "META_INTEGRATION",
            entityId: integration.id,
            metadata: {
              actorName: params.actor.userName || "Agency Owner",
              actorRole: params.actor.role,
              metaUserId: integration.metaUserId,
              remoteRevoked,
              pagesDeactivated: integration.connectedPages.length,
            },
          },
          tx
        )
        .catch(() => {});
    });

    return { disconnected: true, remoteRevoked };
  },
};
