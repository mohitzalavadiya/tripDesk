import {
  apiSuccess,
  ForbiddenError,
  handleApiError,
  requireReadAccess,
  validateQueryParams,
} from "@/lib/api";
import { evaluateStaffPermission, redactStaffFinancials } from "@/lib/auth/permissions";
import { rateSheetService } from "@/lib/services/rate-sheet-service";
import { getMemberStaffGrants } from "@/lib/services/staff-permission-service";
import { rateLookupQuerySchema } from "@/lib/validation/rate-sheet-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/rate-sheets/lookup
 * Dynamic rate resolution engine endpoint: resolves applicable hotel purchase rate for a travel date.
 */
export async function GET(request: NextRequest) {
  try {
    const context = await requireReadAccess();

    const grants = await getMemberStaffGrants(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id
    ).catch(() => null);

    if (context.isAgencyStaff) {
      const canViewRates = evaluateStaffPermission(
        context.dbUser.role,
        grants,
        "RATE_SHEETS",
        "VIEW"
      );
      const canViewCosting = evaluateStaffPermission(
        context.dbUser.role,
        grants,
        "TRIP_COSTING",
        "VIEW"
      );
      if (!canViewRates && !canViewCosting) {
        throw new ForbiddenError("You do not have permission to look up rate sheets.");
      }
    }

    const query = validateQueryParams(rateLookupQuerySchema, request.nextUrl.searchParams);

    const result = await rateSheetService.getApplicableHotelRate(
      context.agencyId,
      query.inventoryId,
      query.date,
      query.roomType,
      query.mealPlan
    );

    return apiSuccess(redactStaffFinancials(result, context.dbUser.role, grants));
  } catch (error) {
    return handleApiError(error);
  }
}
