import {
  apiSuccess,
  ForbiddenError,
  handleApiError,
  enforceStaffPermission,
  requireMemberReadAccess,
  requireMemberWriteAccess,
  validateJson,
} from "@/lib/api";
import { bookingService } from "@/lib/services/booking-service";
import { staffPermissionService } from "@/lib/services/staff-permission-service";
import { updateBookingSchema } from "@/lib/validation/booking-schema";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/bookings/[id]
 * Get single booking with customer, trip, quotation, and payments.
 * Evaluates requireReadAccess() via requireMemberReadAccess().
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireMemberReadAccess();

    if (context.isAgencyStaff) {
      const canView = await staffPermissionService.hasStaffPermission(
        context.dbUser.role,
        context.agencyId,
        context.dbUser.id,
        "BOOKING_DETAIL",
        "VIEW"
      );
      if (!canView) {
        throw new ForbiddenError("You do not have permission to view bookings.");
      }
    }

    const { id } = await params;

    const booking = await bookingService.getBooking(context.agencyId, id);
    if (!booking) {
      return handleApiError({
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Booking not found.",
      });
    }

    if (context.isAgencyStaff) {
      const canViewInvoices = await staffPermissionService.hasStaffPermission(
        context.dbUser.role,
        context.agencyId,
        context.dbUser.id,
        "INVOICES",
        "VIEW"
      );
      if (!canViewInvoices) {
        return apiSuccess({ ...booking, invoices: [] });
      }
    }

    return apiSuccess(booking);
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * PATCH /api/bookings/[id]
 * Update booking status, dates, financial total, or notes.
 */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireMemberWriteAccess();

    if (context.isAgencyStaff) {
      const canUpdate = await staffPermissionService.hasStaffPermission(
        context.dbUser.role,
        context.agencyId,
        context.dbUser.id,
        "BOOKING_DETAIL",
        "UPDATE"
      );
      if (!canUpdate) {
        throw new ForbiddenError("You do not have permission to update bookings.");
      }
    }

    const { id } = await params;
    const body = await validateJson(updateBookingSchema, request);

    const updated = await bookingService.updateBooking(context.agencyId, id, body);

    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * DELETE /api/bookings/[id]
 * Soft delete / archive booking and recalculate totals.
 * Agency Owner only. Destructive deletion is restricted to Agency Owners.
 */
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const context = await requireMemberWriteAccess();
    await enforceStaffPermission(context.dbUser.role, context.agencyId, context.dbUser.id, "BOOKING_DETAIL", "DELETE");
    const { id } = await params;

    await bookingService.archiveBooking(context.agencyId, id);

    return apiSuccess({ success: true, message: "Booking archived successfully." });
  } catch (error) {
    return handleApiError(error);
  }
}
