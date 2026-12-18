import {
  enforceStaffPermission,
apiCreated,
handleApiError,
requireWriteAccess,
validateJson,
} from "@/lib/api";
import { bookingService } from "@/lib/services/booking-service";
import { NextRequest } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const convertQuotationSchema = z.object({
  quotationId: z.string().min(1, "Quotation ID is required"),
  packageOptionId: z.string().trim().min(1).optional().nullable(),
  notes: z.string().optional(),
  internalNotes: z.string().optional(),
});

/**
 * POST /api/bookings/from-quotation
 * Converts an accepted quotation proposal into a booking idempotently.
 */
export async function POST(request: NextRequest) {
  try {
    const context = await requireWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "BOOKINGS", "CREATE");
    const body = await validateJson(convertQuotationSchema, request);

    const booking = await bookingService.convertQuotationToBooking(
      context.agencyId,
      body.quotationId,
      {
        packageOptionId: body.packageOptionId,
        notes: body.notes,
        internalNotes: body.internalNotes,
      }
    );

    return apiCreated(booking);
  } catch (error) {
    return handleApiError(error);
  }
}
