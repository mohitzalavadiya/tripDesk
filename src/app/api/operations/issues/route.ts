import {
apiSuccess,
handleApiError,
requireReadAccess,
  enforceStaffPermission,
} from "@/lib/api";
import { operationsService } from "@/lib/services/operations-service";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/operations/issues
 * Lists all operational issues for the authenticated agency with KPI summary and filters.
 */
export async function GET(request: NextRequest) {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "OPERATIONS_ISSUES", "VIEW");
    const { searchParams } = new URL(request.url);

    const status = searchParams.get("status") || undefined;
    const priority = searchParams.get("priority") || undefined;
    const assignedTo = searchParams.get("assignedTo") || undefined;
    const search = searchParams.get("search") || undefined;
    const tripId = searchParams.get("tripId") || undefined;
    const page = searchParams.get("page")
      ? parseInt(searchParams.get("page")!, 10)
      : undefined;
    const limit = searchParams.get("limit")
      ? parseInt(searchParams.get("limit")!, 10)
      : undefined;

    const result = await operationsService.listAgencyIssues(context.agencyId, {
      status,
      priority,
      assignedTo,
      search,
      tripId,
      page,
      limit,
    });

    return apiSuccess(result.issues, 200, {
      pagination: result.pagination,
      summary: result.summary,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
