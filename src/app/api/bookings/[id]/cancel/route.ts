import {
  enforceStaffPermission,
apiSuccess,
handleApiError,
requireWriteAccess,
validateJson,
} from "@/lib/api";
import { bookingService } from "@/lib/services/booking-service";
import { NextRequest } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const cancelBookingSchema = z.object({
  reason: z.string().min(1, "Cancellation reason is required"),
});

/**
 * POST /api/bookings/[id]/cancel
 * Cancels a booking with reason, enforces finalization lock, and triggers audit event & notification.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "BOOKING_DETAIL", "UPDATE");
    const { id } = await params;
    const body = await validateJson(cancelBookingSchema, request);

    const cancelled = await bookingService.cancelBooking(
      context.agencyId,
      id,
      body.reason,
      {
        userId: context.dbUser.id,
        userName: context.dbUser.name || context.dbUser.email || (context.isAgencyOwner ? "Agency Owner" : "Staff Member"),
        role: context.dbUser.role,
      }
    );

    return apiSuccess(cancelled);
  } catch (error) {
    return handleApiError(error);
  }
}
