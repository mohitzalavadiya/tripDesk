import { apiSuccess, handleApiError, requireMemberWriteAccess } from "@/lib/api";
import { metaIntegrationService } from "@/lib/services/meta-integration-service";
import { enforceStaffPermission } from "@/lib/services/staff-permission-service";

export const dynamic = "force-dynamic";

/**
 * POST /api/integrations/meta/disconnect
 * Safely disconnects the agency's Meta account, revokes permissions (best-effort),
 * clears encrypted credentials, deactivates Pages, and preserves CRM history.
 */
export async function POST() {
  try {
    const context = await requireMemberWriteAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "INTEGRATIONS",
      "delete",
      "You do not have permission to disconnect the Meta account."
    );

    const result = await metaIntegrationService.disconnectIntegration({
      agencyId: context.agencyId,
      actor: {
        userId: context.dbUser.id,
        userName: context.dbUser.name || undefined,
        role: context.dbUser.role,
      },
    });

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
