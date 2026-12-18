import {
  apiSuccess,
  enforceStaffPermission,
  handleApiError,
  requireReadAccess,
  requireWriteAccess,
  validateJson,
} from "@/lib/api";
import { taxProfileService } from "@/lib/services/tax-profile-service";
import { updateAgencyTaxProfileSchema } from "@/lib/validation/tax-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/agency/tax-profile
 * Retrieve authenticated agency's tax & GST profile
 */
export async function GET() {
  try {
    const context = await requireReadAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "SETTINGS",
      "VIEW",
      "You do not have permission to view agency settings."
    );
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "SETTINGS",
      "legalTaxProfile",
      "You do not have permission to view the agency legal tax profile."
    );
    const profile = await taxProfileService.getAgencyTaxProfile(context.agencyId);

    return apiSuccess(profile);
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * PUT /api/agency/tax-profile
 * Upsert authenticated agency's tax & GST profile defaults
 */
export async function PUT(request: NextRequest) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "SETTINGS",
      "UPDATE",
      "You do not have permission to update agency settings."
    );
    await enforceStaffPermission(
      context.dbUser.role,
      context.agencyId,
      context.dbUser.id,
      "SETTINGS",
      "legalTaxProfile",
      "You do not have permission to update the agency legal tax profile."
    );
    const body = await validateJson(updateAgencyTaxProfileSchema, request);

    const updated = await taxProfileService.updateAgencyTaxProfile(
      context.agencyId,
      body
    );

    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
