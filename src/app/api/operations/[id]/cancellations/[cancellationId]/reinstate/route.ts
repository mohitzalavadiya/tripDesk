import {
  ConflictError,
  ForbiddenError,
  handleApiError,
  requireWriteAccess,
} from "@/lib/api";
import { getMemberStaffGrants } from "@/lib/services/staff-permission-service";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string; cancellationId: string }>;
}

export async function POST(_request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireWriteAccess();
    const ctx = context as any;
    const role = ctx.dbUser?.role ?? ctx.agencyRole ?? ctx.role;
    const memberId = ctx.memberId ?? ctx.dbUser?.id;

    const staffGrants = await getMemberStaffGrants(context.agencyId, memberId, role);
    if (role !== "AGENCY_OWNER" && !staffGrants?.OPERATIONS?.update) {
      throw new ForbiddenError("You do not have permission to manage cancelled bookings.");
    }

    await params;
    throw new ConflictError(
      "Cancelled bookings are permanent and cannot be reinstated. Create a new booking instead."
    );
  } catch (error) {
    return handleApiError(error);
  }
}
