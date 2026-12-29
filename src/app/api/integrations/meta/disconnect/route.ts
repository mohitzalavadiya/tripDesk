import { apiSuccess, ForbiddenError, handleApiError, requireMemberWriteAccess } from "@/lib/api";
import { metaIntegrationService } from "@/lib/services/meta-integration-service";

export const dynamic = "force-dynamic";

/**
 * POST /api/integrations/meta/disconnect
 * Safely disconnects the agency's Meta account, revokes permissions (best-effort),
 * clears encrypted credentials, deactivates Pages, and preserves CRM history.
 */
export async function POST() {
  try {
    const context = await requireMemberWriteAccess();
    if (!context.isAgencyOwner) {
      throw new ForbiddenError("Only the Agency Owner can disconnect the Meta account.");
    }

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
