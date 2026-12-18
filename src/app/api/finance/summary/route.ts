import {
  apiSuccess,
  handleApiError,
  requireReadAccess,
  enforceStaffPermission,
  validateQueryParams,
} from "@/lib/api";
import { redactStaffFinancialsGranular } from "@/lib/auth/permissions";
import { financeService } from "@/lib/services/finance-service";
import { getMemberFinanceCapabilities } from "@/lib/services/staff-permission-service";
import { financeFilterSchema } from "@/lib/validation/finance-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/finance/summary
 * Returns executive finance KPIs, profitability, and outstanding balances.
 */
export async function GET(request: NextRequest) {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "FINANCE",
      "VIEW"
    );
    const query = validateQueryParams(financeFilterSchema, request.nextUrl.searchParams);

    const summary = await financeService.getFinanceDashboard(context.agencyId, query);
    const caps = await getMemberFinanceCapabilities(context.dbUser.role, context.agencyId, context.dbUser.id);

    return apiSuccess(redactStaffFinancialsGranular(summary, caps));
  } catch (error) {
    return handleApiError(error);
  }
}
