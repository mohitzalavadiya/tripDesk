import {
  apiSuccess,
  ForbiddenError,
  handleApiError,
  requireReadAccess,
  staffPermissionService,
} from "@/lib/api";
import { enquiryService } from "@/lib/services/enquiry-service";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/dashboard
 * Retrieve high-level CRM pipeline, sales conversion, follow-up telemetry, and sources summary.
 */
export async function GET() {
  try {
    const context = await requireReadAccess();
    let includeFollowUps = true;
    if (context.isAgencyStaff) {
      const [canViewDashboard, canViewEnquiries, canViewFollowUps] = await Promise.all([
        staffPermissionService.hasStaffPermission(
          context.dbUser.role,
          context.agencyId,
          context.dbUser.id,
          "DASHBOARD",
          "VIEW"
        ),
        staffPermissionService.hasStaffPermission(
          context.dbUser.role,
          context.agencyId,
          context.dbUser.id,
          "ENQUIRIES",
          "VIEW"
        ),
        staffPermissionService.hasStaffPermission(
          context.dbUser.role,
          context.agencyId,
          context.dbUser.id,
          "FOLLOW_UPS",
          "VIEW"
        ),
      ]);
      if (!canViewDashboard && !canViewEnquiries) {
        throw new ForbiddenError("You do not have permission to view CRM dashboard metrics.");
      }
      includeFollowUps = canViewFollowUps;
    }
    const stats = await enquiryService.getCrmDashboardStats(context.agencyId, { includeFollowUps });

    return apiSuccess(stats);
  } catch (error) {
    return handleApiError(error);
  }
}
