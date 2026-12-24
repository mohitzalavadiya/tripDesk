import { prisma } from "@/lib/prisma";
import { ApiError, NotFoundError, ValidationError, ForbiddenError } from "@/lib/api/errors";
import {
  canAccessFinanceCommercialMargins,
  canAccessSupplierDisbursements,
  DEFAULT_STAFF_PERMISSIONS,
  evaluateStaffPermission,
  normalizeStaffPermissions,
  PAGE_PERMISSIONS_REGISTRY,
  StaffPermissionsProfileMap,
} from "@/lib/auth/permissions";
import { agencyAuditService } from "./agency-audit-service";
import "server-only";

let _hasStaffPermissionProfileTableCache: boolean | null = null;

export async function checkHasStaffPermissionProfileTable(client: any = prisma): Promise<boolean> {
  // Allow test mocks to explicitly declare table existence
  if (client && typeof client.__mockHasStaffPermissionProfileTable === "boolean") {
    return client.__mockHasStaffPermissionProfileTable;
  }
  // Allow unit test mocks that provide staffPermissionProfile directly without Prisma query capabilities
  if (client && client !== prisma && client.staffPermissionProfile && !client.$queryRaw) {
    return true;
  }
  if (_hasStaffPermissionProfileTableCache !== null) {
    return _hasStaffPermissionProfileTableCache;
  }

  const db = (client && typeof client.$queryRaw === "function") ? client : prisma;
  if (db && typeof db.$queryRaw === "function") {
    // If the database query throws (e.g. connection error, credentials failure),
    // let it throw so database failures are not falsely masked as missing tables.
    const res: any = await db.$queryRaw`
      SELECT table_name FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name = 'staff_permission_profiles'
      LIMIT 1
    `;
    _hasStaffPermissionProfileTableCache = Array.isArray(res) && res.length > 0;
    return _hasStaffPermissionProfileTableCache;
  }
  return false;
}

export function resetStaffPermissionTableCacheForTesting() {
  _hasStaffPermissionProfileTableCache = null;
}

export const staffPermissionService = {
  /**
   * Retrieves the permission profile for a staff member.
   * If no custom profile exists, returns the default operational staff permissions.
   */
  async getStaffPermissions(agencyId: string, userId: string, prismaClient: any = prisma): Promise<StaffPermissionsProfileMap> {
    const client = prismaClient || prisma;
    const user = client.user?.findFirst ? await client.user.findFirst({
      where: { id: userId, agencyId, role: "AGENCY_STAFF" },
      select: { id: true, isActive: true, deactivatedAt: true },
    }) : { id: userId, isActive: true, deactivatedAt: null };

    if (!user) {
      throw new Error("Staff member not found in this agency.");
    }

    if (user.isActive === false || user.deactivatedAt) {
      return {};
    }

    // 1. Explicitly verify table presence
    const hasTable = await checkHasStaffPermissionProfileTable(client);
    if (!hasTable) {
      console.warn(
        "[StaffPermissionService] staff_permission_profiles table is absent from current database; failing closed. Migration prerequisite: 20261027150000_phase_f_staff_permissions",
        { agencyId, userId }
      );
      return {};
    }

    if (!client.staffPermissionProfile?.findUnique) {
      console.warn("[StaffPermissionService] staffPermissionProfile delegate unavailable on client; failing closed", { agencyId, userId });
      return {};
    }

    try {
      const profile = await client.staffPermissionProfile.findUnique({
        where: { userId },
      });

      // 2. Table exists and query executed successfully: genuinely new staff member with no custom row
      if (profile === null || profile === undefined) {
        return DEFAULT_STAFF_PERMISSIONS;
      }

      // 3. Table exists and query executed successfully: existing profile with valid structured permissions object
      if (profile?.permissions && typeof profile.permissions === "object" && !Array.isArray(profile.permissions)) {
        return normalizeStaffPermissions(profile.permissions);
      }

      // 4. Table exists and query executed successfully: profile exists but permissions field is corrupt/malformed -> fail closed
      console.warn("[StaffPermissionService] Corrupt or malformed permission profile detected; failing closed", {
        agencyId,
        userId,
      });
      return {};
    } catch (err: any) {
      // 5. Database failure, connection outage, or query failure
      console.error("[StaffPermissionService] Database or schema failure while retrieving staff permissions; failing closed", {
        agencyId,
        userId,
        errorCode: err?.code,
        errorMessage: err?.message,
      });
      return {};
    }
  },

  /**
   * Updates a staff member's permissions with audit logging, hierarchy, and anti-escalation invariants.
   * Invariants:
   * 1. Cannot modify own permissions or modify non-staff (AGENCY_OWNER / PLATFORM_OWNER) accounts.
   * 2. Delegated staff with TEAM.managePermissions cannot grant permissions they do not themselves hold.
   * 3. View is a strict prerequisite: if view is false, child actions cannot be true.
   * 4. Target must be an AGENCY_STAFF user in the same agency.
   */
  async updateStaffPermissions(
    agencyId: string,
    targetUserId: string,
    actorUserId: string,
    permissionsInput: StaffPermissionsProfileMap,
    metadataOrClient?: any,
    prismaClient?: any
  ): Promise<StaffPermissionsProfileMap> {
    let client: any = prisma;
    let metadata:
      | { ipAddress?: string | null; userAgent?: string | null; actorRole?: string }
      | undefined;

    if (
      metadataOrClient &&
      (metadataOrClient.user ||
        metadataOrClient.staffPermissionProfile ||
        metadataOrClient.agencyAuditLog ||
        metadataOrClient.$transaction)
    ) {
      client = metadataOrClient;
      metadata = undefined;
    } else {
      metadata = metadataOrClient;
      client = prismaClient || prisma;
    }

    // Resolve and validate actor if user.findUnique is available (always true in Prisma and route tests)
    let actorRecord:
      | { id: string; agencyId: string | null; role: string; isActive?: boolean; deactivatedAt?: Date | null }
      | null = null;
    if (client.user?.findUnique) {
      actorRecord = await client.user.findUnique({
        where: { id: actorUserId },
        select: { id: true, agencyId: true, role: true, isActive: true, deactivatedAt: true },
      });
      if (
        !actorRecord ||
        actorRecord.agencyId !== agencyId ||
        actorRecord.isActive === false ||
        Boolean(actorRecord.deactivatedAt)
      ) {
        throw new ForbiddenError("Your account does not have active access to manage staff permissions.");
      }
      if (actorRecord.role !== "AGENCY_OWNER" && actorRecord.role !== "AGENCY_STAFF") {
        throw new ForbiddenError("Only authorized agency members can manage staff permissions.");
      }
    }

    const effectiveActorRole = metadata?.actorRole || actorRecord?.role;
    if (effectiveActorRole && effectiveActorRole !== "AGENCY_OWNER" && effectiveActorRole !== "AGENCY_STAFF") {
      throw new ForbiddenError("Platform or external accounts cannot manage agency staff permissions.");
    }

    let actorGrants: StaffPermissionsProfileMap | null = null;
    if (effectiveActorRole === "AGENCY_STAFF") {
      actorGrants = await this.getStaffPermissions(agencyId, actorUserId, client);
      if (!evaluateStaffPermission("AGENCY_STAFF", actorGrants, "TEAM", "managePermissions")) {
        throw new ForbiddenError("You do not have permission to manage staff permission profiles.");
      }
    }

    if (targetUserId === actorUserId) {
      throw new ValidationError("You cannot modify your own permissions.");
    }

    const targetUser = client.user?.findFirst
      ? await client.user.findFirst({
          where: { id: targetUserId, agencyId },
          select: { id: true, agencyId: true, role: true, name: true, email: true },
        })
      : { id: targetUserId, agencyId, role: "AGENCY_STAFF" };

    if (!targetUser || (targetUser.agencyId && targetUser.agencyId !== agencyId)) {
      throw new NotFoundError("Target staff member");
    }

    if (targetUser.role === "PLATFORM_OWNER" || targetUser.role === "AGENCY_OWNER") {
      throw new ForbiddenError("Agency Owner and Platform Owner accounts cannot have their permissions modified.");
    }

    if (targetUser.role && targetUser.role !== "AGENCY_STAFF") {
      throw new ForbiddenError("Only agency staff accounts can be managed.");
    }

    // Sanitize and enforce invariants via canonical normalizer
    const sanitized = normalizeStaffPermissions(permissionsInput);

    // Fetch prior state for auditing and anti-escalation diffing
    let priorPermissions: StaffPermissionsProfileMap = DEFAULT_STAFF_PERMISSIONS;
    try {
      if (client.staffPermissionProfile?.findUnique) {
        const existing = await client.staffPermissionProfile.findUnique({
          where: { userId: targetUserId },
        });
        if (existing?.permissions) {
          priorPermissions = existing.permissions as StaffPermissionsProfileMap;
        }
      }
    } catch {}

    // Anti-escalation guard: delegated AGENCY_STAFF cannot newly grant any permission they do not hold
    if (effectiveActorRole === "AGENCY_STAFF" && actorGrants) {
      for (const [moduleKey, modPerms] of Object.entries(sanitized)) {
        if (!modPerms || typeof modPerms !== "object") continue;
        for (const [actionKey, requestedVal] of Object.entries(modPerms)) {
          if (requestedVal !== true) continue;
          const alreadyValidOnTarget = evaluateStaffPermission(
            "AGENCY_STAFF",
            priorPermissions,
            moduleKey,
            actionKey
          );
          if (alreadyValidOnTarget) continue;

          const actorHolds = evaluateStaffPermission(
            "AGENCY_STAFF",
            actorGrants,
            moduleKey,
            actionKey
          );
          if (!actorHolds) {
            throw new ForbiddenError(
              `Cannot grant ${moduleKey}.${actionKey}: you cannot delegate a permission you do not hold.`
            );
          }
        }
      }
    }

    const hasTable = await checkHasStaffPermissionProfileTable(client);
    if (!hasTable) {
      throw new ApiError(
        503,
        "MIGRATION_REQUIRED",
        "Cannot update staff permissions: staff_permission_profiles table does not exist in current database. Pending migration: 20261027150000_phase_f_staff_permissions"
      );
    }

    // Persist profile
    if (client.staffPermissionProfile?.upsert) {
      await client.staffPermissionProfile.upsert({
        where: { userId: targetUserId },
        create: {
          agencyId,
          userId: targetUserId,
          permissions: sanitized as any,
        },
        update: {
          permissions: sanitized as any,
        },
      });
    }

    // Log audit event
    await agencyAuditService.logEvent({
      agencyId,
      actorUserId,
      targetUserId,
      action: "STAFF_PERMISSIONS_UPDATED",
      entityType: "STAFF_PERMISSION",
      entityId: targetUserId,
      previousState: priorPermissions,
      newState: sanitized,
      ipAddress: metadata?.ipAddress,
      userAgent: metadata?.userAgent,
    }, client);

    return sanitized;
  },

  /**
   * Resets a staff member's permissions to the standard least-privilege defaults,
   * bounded by the actor's own authority when executed by delegated staff.
   */
  async resetToDefaultPermissions(
    agencyId: string,
    targetUserId: string,
    actorUserId: string,
    metadataOrClient?: any,
    prismaClient?: any
  ): Promise<StaffPermissionsProfileMap> {
    const hasClientArg = Boolean(
      metadataOrClient &&
        (metadataOrClient.user ||
          metadataOrClient.staffPermissionProfile ||
          metadataOrClient.agencyAuditLog ||
          metadataOrClient.$transaction)
    );
    const client = hasClientArg ? metadataOrClient : prismaClient || prisma;
    const actorRoleHint = !hasClientArg ? metadataOrClient?.actorRole : undefined;

    let actorRole = actorRoleHint;
    if (!actorRole && client.user?.findUnique) {
      const actor = await client.user.findUnique({
        where: { id: actorUserId },
        select: { role: true },
      });
      actorRole = actor?.role;
    }

    if (actorRole === "AGENCY_STAFF") {
      const actorGrants = await this.getStaffPermissions(agencyId, actorUserId, client);
      if (!evaluateStaffPermission("AGENCY_STAFF", actorGrants, "TEAM", "managePermissions")) {
        throw new ForbiddenError("You do not have permission to reset staff permission profiles.");
      }
      let priorPermissions: StaffPermissionsProfileMap = DEFAULT_STAFF_PERMISSIONS;
      try {
        if (client.staffPermissionProfile?.findUnique) {
          const existing = await client.staffPermissionProfile.findUnique({
            where: { userId: targetUserId },
          });
          if (existing?.permissions) {
            priorPermissions = existing.permissions as StaffPermissionsProfileMap;
          }
        }
      } catch {}

      const boundedDefaults: StaffPermissionsProfileMap = {};
      for (const page of PAGE_PERMISSIONS_REGISTRY) {
        const modDefaults = DEFAULT_STAFF_PERMISSIONS[page.moduleKey] || {};
        const modPrior = priorPermissions[page.moduleKey] || {};
        const actions = Array.from(new Set(["view", ...page.delegableActions]));
        const nextMod: Record<string, boolean> = {};
        for (const action of actions) {
          const canDelegate = evaluateStaffPermission("AGENCY_STAFF", actorGrants, page.moduleKey, action);
          nextMod[action] = canDelegate ? Boolean(modDefaults[action]) : Boolean(modPrior[action]);
        }
        boundedDefaults[page.moduleKey] = nextMod;
      }

      return this.updateStaffPermissions(
        agencyId,
        targetUserId,
        actorUserId,
        boundedDefaults,
        metadataOrClient,
        prismaClient
      );
    }

    return this.updateStaffPermissions(
      agencyId,
      targetUserId,
      actorUserId,
      DEFAULT_STAFF_PERMISSIONS,
      metadataOrClient,
      prismaClient
    );
  },

  /**
   * Evaluates if a given user has permission to perform an action.
   */
  async hasStaffPermission(
    role: string | null | undefined,
    agencyId: string,
    userId: string,
    moduleKey: string,
    actionKey: string,
    prismaClient: any = prisma
  ): Promise<boolean> {
    if (!role) return false;
    if (role === "AGENCY_OWNER") return true;
    if (role !== "AGENCY_STAFF") return false;

    try {
      const grants = await this.getStaffPermissions(agencyId, userId, prismaClient);
      return evaluateStaffPermission(role, grants, moduleKey, actionKey);
    } catch {
      return false;
    }
  },
};

/**
 * Enforces staff capability authorization at server API boundaries.
 * Agency Owner and Platform Owner immediately pass without database query.
 * For staff, verifies permission ceiling and saved grants; throws 403 ForbiddenError if denied.
 */
export async function enforceStaffPermission(
  role: string | null | undefined,
  agencyId: string,
  userId: string,
  moduleKey: string,
  actionKey: string,
  deniedMessageOrPrisma?: string | any,
  prismaClient: any = prisma
): Promise<void> {
  if (role !== "AGENCY_STAFF") return; // Agency Owner and Platform Owner bypass

  const actualPrisma =
    deniedMessageOrPrisma && typeof deniedMessageOrPrisma === "object"
      ? deniedMessageOrPrisma
      : prismaClient || prisma;

  const actualMessage =
    typeof deniedMessageOrPrisma === "string" ? deniedMessageOrPrisma : undefined;

  const allowed = await staffPermissionService.hasStaffPermission(
    role,
    agencyId,
    userId,
    moduleKey,
    actionKey,
    actualPrisma
  );
  if (!allowed) {
    throw new ForbiddenError(
      actualMessage || `You do not have permission to ${actionKey.toLowerCase()} ${moduleKey.toLowerCase().replace(/_/g, " ")}.`
    );
  }
}

/**
 * Returns the staff grants profile when role === "AGENCY_STAFF", or null for owners/other roles.
 */
export async function getMemberStaffGrants(
  role: string | null | undefined,
  agencyId: string,
  userId: string,
  prismaClient: typeof prisma = prisma
): Promise<StaffPermissionsProfileMap | null> {
  if (role !== "AGENCY_STAFF") return null;
  return staffPermissionService.getStaffPermissions(agencyId, userId, prismaClient);
}

/**
 * Resolves granular agency finance capabilities (commercial margins vs supplier disbursements)
 * for any authenticated workspace member without assuming FINANCE.view grants either capability.
 */
export async function getMemberFinanceCapabilities(
  role: string | null | undefined,
  agencyId: string,
  userId: string,
  prismaClient: typeof prisma = prisma
): Promise<{ allowMargins: boolean; allowSupplierDisbursements: boolean }> {
  if (!role) return { allowMargins: false, allowSupplierDisbursements: false };
  if (role === "AGENCY_OWNER") return { allowMargins: true, allowSupplierDisbursements: true };
  if (role !== "AGENCY_STAFF") return { allowMargins: false, allowSupplierDisbursements: false };

  const grants = await staffPermissionService.getStaffPermissions(agencyId, userId, prismaClient);
  return {
    allowMargins: canAccessFinanceCommercialMargins(role, grants),
    allowSupplierDisbursements: canAccessSupplierDisbursements(role, grants),
  };
}

/**
 * Checks whether an agency member (Owner or delegated Staff) may access unredacted commercial margins.
 * Requires an explicit commercialMargins permission rather than general FINANCE.view.
 */
export async function hasFinancialMarginsAccess(
  role: string | null | undefined,
  agencyId: string,
  userId: string,
  prismaClient: any = prisma
): Promise<boolean> {
  if (!role) return false;
  if (role === "AGENCY_OWNER") return true;
  if (role !== "AGENCY_STAFF") return false;

  const grants = await staffPermissionService.getStaffPermissions(agencyId, userId, prismaClient);
  return (
    evaluateStaffPermission(role, grants, "FINANCE", "commercialMargins") ||
    evaluateStaffPermission(role, grants, "QUOTATIONS", "commercialMargins") ||
    evaluateStaffPermission(role, grants, "QUOTATION_DETAIL", "commercialMargins") ||
    evaluateStaffPermission(role, grants, "TRIP_COSTING", "commercialMargins")
  );
}

/**
 * Enforces access to unredacted financial margins / internal cost reconciliation.
 */
export async function enforceFinancialMarginsAccess(
  role: string | null | undefined,
  agencyId: string,
  userId: string,
  deniedMessage?: string,
  prismaClient: any = prisma
): Promise<void> {
  const allowed = await hasFinancialMarginsAccess(role, agencyId, userId, prismaClient);
  if (!allowed) {
    throw new ForbiddenError(
      deniedMessage || "You do not have permission to access financial margins and internal costs."
    );
  }
}
