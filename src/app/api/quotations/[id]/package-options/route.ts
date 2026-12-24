import {
  apiSuccess,
  enforceStaffPermission,
  handleApiError,
  requireWriteAccess,
  validateJson,
} from "@/lib/api";
import { toStaffSafeQuotationDTO } from "@/lib/auth/permissions";
import { quotationService } from "@/lib/services/quotation-service";
import { hasFinancialMarginsAccess } from "@/lib/services/staff-permission-service";
import { upsertPackageOptionSchema } from "@/lib/validation/quotation-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/quotations/[id]/package-options
 * Create or update a DELUXE / PREMIUM / LUXURY package option within a single quotation.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "QUOTATION_DETAIL",
      "UPDATE"
    );

    const { id: quotationId } = await params;
    const body = await validateJson(upsertPackageOptionSchema, request);

    const [updated, hasMarginAccess] = await Promise.all([
      quotationService.upsertPackageOption(context.agencyId, quotationId, body),
      hasFinancialMarginsAccess(context.dbUser.role, context.agencyId, context.dbUser.id),
    ]);

    return apiSuccess(hasMarginAccess ? updated : toStaffSafeQuotationDTO(updated));
  } catch (error) {
    return handleApiError(error);
  }
}
