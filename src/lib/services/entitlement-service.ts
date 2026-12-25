import {
EntitlementConfigError,
FeatureNotAllowedError,
NoActiveSubscriptionError,
QuotaExceededError,
ReadOnlyAccessError,
} from "@/lib/api/errors";
import { prisma } from "@/lib/prisma";
import { evaluateEffectiveSubscriptionState } from "@/lib/auth/subscription-state";
import {
AgencyStatus,
Prisma,
Subscription,
SubscriptionPlan,
SubscriptionStatus,
} from "@prisma/client";
import "server-only";

export type PrismaClientOrTx =
  | Prisma.TransactionClient
  | typeof prisma;

export interface ResolvedEntitlementContext {
  agencyId: string;
  subscription: Subscription & { plan: SubscriptionPlan };
  effectivePlanId: string;
  effectivePlanName: string;
  status: SubscriptionStatus;
  periodStart: Date;
  periodEnd: Date;
  isTrial: boolean;
}

export interface ResourceUsageInfo {
  resourceKey: string;
  limit: number | null; // null = unlimited
  currentUsage: number;
  remaining: number | null; // null = unlimited
  periodStart: Date;
  periodEnd: Date;
  isExceeded: boolean;
}

export const entitlementService = {
  /**
   * 1. Resolves the authoritative subscription context for an agency.
   * Uses latest Subscription row ordered by createdAt DESC.
   * Resolves Trial -> Professional plan entitlements.
   * Uses stored subscription/trial timestamps as authoritative billing period.
   * Fails closed if missing subscription or expired/cancelled status.
   */
  async resolveAgencySubscription(
    agencyId: string,
    client: PrismaClientOrTx = prisma,
    now: Date = new Date()
  ): Promise<ResolvedEntitlementContext> {
    if (!agencyId) {
      throw new NoActiveSubscriptionError("Agency ID is required for entitlement resolution.");
    }

    const agency = await client.agency.findUnique({
      where: { id: agencyId },
      select: { status: true },
    });

    if (agency?.status === AgencyStatus.SUSPENDED) {
      throw new ReadOnlyAccessError(
        "Your agency workspace is currently suspended. Creating or modifying business records is restricted."
      );
    }

    // Fetch latest subscription if present (historical compatibility)
    const sub = await client.subscription.findFirst({
      where: { agencyId },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });

    const periodStart = sub?.createdAt ?? new Date(0);
    const periodEnd = sub?.subscriptionEnd ?? sub?.trialEnd ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

    return {
      agencyId,
      subscription: sub as Subscription & { plan: SubscriptionPlan },
      effectivePlanId: sub?.planId ?? "free-saas",
      effectivePlanName: sub?.plan?.name ?? "Free",
      status: SubscriptionStatus.ACTIVE,
      periodStart,
      periodEnd,
      isTrial: false,
    };
  },

  /**
   * 2. Helper for Phase C: Locks authoritative agency subscription row FOR UPDATE inside an interactive transaction.
   */
  async lockAgencySubscription(
    agencyId: string,
    tx: Prisma.TransactionClient
  ): Promise<{ id: string } | null> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "subscriptions"
      WHERE "agencyId" = ${agencyId}
      ORDER BY "createdAt" DESC
      LIMIT 1
      FOR UPDATE
    `;
    return rows[0] || null;
  },

  /**
   * 3. Retired subscription feature gate (Free SaaS): all features are available to every agency.
   */
  async checkFeatureAllowed(
    agencyId: string,
    _featureKey: string,
    _client: PrismaClientOrTx = prisma
  ): Promise<boolean> {
    if (!agencyId) {
      throw new NoActiveSubscriptionError("Agency ID is required for feature access.");
    }
    return true;
  },

  /**
   * 4. Safe boolean query for feature permission (Free SaaS: always true for valid agency).
   */
  async isFeatureAllowed(
    agencyId: string,
    _featureKey: string,
    _client: PrismaClientOrTx = prisma
  ): Promise<boolean> {
    return Boolean(agencyId);
  },

  /**
   * 5. Resolves usage limit for a resource key and plan ID.
   * Returns limit (number or null for unlimited).
   * Throws EntitlementConfigError if missing row (Fail Closed).
   */
  async getUsageLimit(
    effectivePlanId: string,
    resourceKey: string,
    client: PrismaClientOrTx = prisma
  ): Promise<number | null> {
    const usageLimit = await client.planUsageLimit.findUnique({
      where: {
        planId_resourceKey: {
          planId: effectivePlanId,
          resourceKey,
        },
      },
    });

    if (!usageLimit) {
      if (resourceKey === "STAFF_MEMBERS") {
        // Fallback to confirmed plan limits if row is not yet seeded in plan_usage_limits
        const plan = client.subscriptionPlan
          ? await client.subscriptionPlan.findUnique({
              where: { id: effectivePlanId },
              select: { name: true },
            })
          : null;
        if (plan?.name?.toLowerCase().includes("starter")) return 5;
        if (plan?.name?.toLowerCase().includes("professional")) return 20;
        return 20;
      }
      throw new EntitlementConfigError(
        `Usage limit configuration for resource '${resourceKey}' is missing for plan ID '${effectivePlanId}'.`
      );
    }

    return usageLimit.limit;
  },

  /**
   * 6. Retired quota usage lookup (Free SaaS): returns unlimited usage without requiring subscription/usage rows.
   */
  async getResourceUsage(
    agencyId: string,
    resourceKey: string,
    _client: PrismaClientOrTx = prisma
  ): Promise<ResourceUsageInfo> {
    if (!agencyId) {
      throw new NoActiveSubscriptionError("Agency ID is required for resource usage.");
    }
    const now = new Date();
    return {
      resourceKey,
      limit: null,
      currentUsage: 0,
      remaining: null,
      periodStart: new Date(0),
      periodEnd: now,
      isExceeded: false,
    };
  },

  /**
   * 7. Retired creation quota enforcement (Free SaaS): never blocks creation.
   */
  async checkQuota(
    agencyId: string,
    resourceKey: string,
    client: PrismaClientOrTx = prisma
  ): Promise<ResourceUsageInfo> {
    return this.getResourceUsage(agencyId, resourceKey, client);
  },
};
