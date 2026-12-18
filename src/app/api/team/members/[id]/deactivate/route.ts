import { apiSuccess, enforceStaffPermission, handleApiError, requireWriteAccess } from "@/lib/api";
import { staffLifecycleService } from "@/lib/services/staff-lifecycle-service";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/team/members/[id]/deactivate
 * Safely deactivates an active AGENCY_STAFF member, revoking active sessions and blocking login
 * while preserving all historical records and saved permissions.
 * Requires Agency Owner or delegated TEAM: manageLifecycle permission.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "TEAM",
      "manageLifecycle",
      "You do not have permission to deactivate staff accounts."
    );
    const { id: targetUserId } = await params;

    const clientIp = request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip");
    const userAgent = request.headers.get("user-agent");

    const result = await staffLifecycleService.deactivateStaffMember(
      context.agencyId,
      targetUserId,
      context.dbUser.id,
      { ipAddress: clientIp, userAgent }
    );

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
