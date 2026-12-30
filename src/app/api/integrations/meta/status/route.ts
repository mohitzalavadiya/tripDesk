import { apiSuccess, handleApiError, requireMemberReadAccess } from "@/lib/api";
import { metaIntegrationService } from "@/lib/services/meta-integration-service";
import { enforceStaffPermission } from "@/lib/services/staff-permission-service";

export const dynamic = "force-dynamic";

/**
 * GET /api/integrations/meta/status
 * Returns sanitized Meta Lead Ads integration status, Pages, and Lead Forms.
 * Never returns access tokens.
 */
export async function GET() {
  try {
    const context = await requireMemberReadAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "INTEGRATIONS",
      "view",
      "You do not have permission to view Meta integration settings."
    );

    const status = await metaIntegrationService.getStatus(context.agencyId);
    return apiSuccess(status);
  } catch (error) {
    return handleApiError(error);
  }
}
