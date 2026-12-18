import { apiSuccess, enforceStaffPermission, handleApiError, requireReadAccess } from "@/lib/api";
import { operationsAnalyticsService } from "@/lib/services/operations-analytics-service";
import { analyticsFilterSchema } from "@/lib/validation/operations-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/operations/analytics/financial
 * Returns internal supplier cost reconciliation analytics & variance breakdown.
 */
export async function GET(request: NextRequest) {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "FINANCE",
      "VIEW",
      "You do not have permission to view operations financial metrics."
    );
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "FINANCE",
      "commercialMargins",
      "You do not have permission to view operations financial margins."
    );
    const { searchParams } = new URL(request.url);

    const rawFilters = {
      preset: searchParams.get("preset") || "LAST_30_DAYS",
      startDate: searchParams.get("startDate") || undefined,
      endDate: searchParams.get("endDate") || undefined,
    };

    const filters = analyticsFilterSchema.parse(rawFilters);
    const dashboard = await operationsAnalyticsService.getOperationsAnalyticsDashboard(
      context.agencyId,
      filters
    );

    return apiSuccess({
      financial: dashboard.financial,
      overview: dashboard.overview.financialOverview,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
