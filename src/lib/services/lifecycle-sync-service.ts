import { BookingStatus, EnquiryStatus, Prisma, TripStatus } from "@prisma/client";

type TxClient = Prisma.TransactionClient;

export const BOOKING_TO_TRIP_STATUS: Record<BookingStatus, TripStatus> = {
  DRAFT: TripStatus.PLANNING,
  CONFIRMED: TripStatus.BOOKED,
  ONGOING: TripStatus.ONGOING,
  COMPLETED: TripStatus.COMPLETED,
  CANCELLED: TripStatus.CANCELLED,
};

export const BOOKING_TO_ENQUIRY_STATUS: Record<BookingStatus, EnquiryStatus | null> = {
  DRAFT: null, // Preserve existing Enquiry status
  CONFIRMED: EnquiryStatus.CONVERTED,
  ONGOING: EnquiryStatus.CONVERTED,
  COMPLETED: EnquiryStatus.CONVERTED,
  CANCELLED: EnquiryStatus.CANCELLED,
};

export const TRIP_TO_BOOKING_STATUS: Partial<Record<TripStatus, BookingStatus>> = {
  PLANNING: BookingStatus.DRAFT,
  BOOKED: BookingStatus.CONFIRMED,
  ONGOING: BookingStatus.ONGOING,
  COMPLETED: BookingStatus.COMPLETED,
  CANCELLED: BookingStatus.CANCELLED,
};

export const TRIP_TO_ENQUIRY_STATUS: Partial<Record<TripStatus, EnquiryStatus | null>> = {
  PLANNING: null, // Preserve existing Enquiry status
  BOOKED: EnquiryStatus.CONVERTED,
  ONGOING: EnquiryStatus.CONVERTED,
  COMPLETED: EnquiryStatus.CONVERTED,
  CANCELLED: EnquiryStatus.CANCELLED,
};

/**
 * Synchronize Trip and Enquiry statuses when the main Booking status changes.
 * Idempotent, tenant-scoped, and never overwrites LOST enquiries.
 */
export async function syncFromBookingStatus(
  tx: TxClient,
  params: {
    agencyId: string;
    tripId?: string | null;
    bookingStatus: BookingStatus;
  }
): Promise<void> {
  const { agencyId, tripId, bookingStatus } = params;
  if (!tripId) return;

  const trip = await tx.trip.findFirst({
    where: { id: tripId, agencyId },
    select: { id: true, status: true },
  });
  if (!trip) return;

  const targetTripStatus = BOOKING_TO_TRIP_STATUS[bookingStatus];
  if (targetTripStatus && trip.status !== targetTripStatus) {
    await tx.trip.update({
      where: { id: trip.id },
      data: { status: targetTripStatus },
    });
  }

  const targetEnquiryStatus = BOOKING_TO_ENQUIRY_STATUS[bookingStatus];
  if (targetEnquiryStatus) {
    const enquiry = await tx.enquiry.findFirst({
      where: { convertedTripId: trip.id, agencyId },
      select: { id: true, status: true },
    });
    if (enquiry && enquiry.status !== EnquiryStatus.LOST && enquiry.status !== targetEnquiryStatus) {
      await tx.enquiry.update({
        where: { id: enquiry.id },
        data: { status: targetEnquiryStatus },
      });
    }
  }
}

/**
 * Synchronize main Booking and Enquiry statuses when Trip status is manually changed.
 * Never reinstates a CANCELLED Booking and never overwrites a LOST Enquiry.
 */
export async function syncFromTripStatus(
  tx: TxClient,
  params: {
    agencyId: string;
    tripId: string;
    tripStatus: TripStatus;
  }
): Promise<void> {
  const { agencyId, tripId, tripStatus } = params;

  const trip = await tx.trip.findFirst({
    where: { id: tripId, agencyId },
    select: { id: true },
  });
  if (!trip) return;

  const targetBookingStatus = TRIP_TO_BOOKING_STATUS[tripStatus];
  if (targetBookingStatus) {
    const bookings = await tx.booking.findMany({
      where: { tripId: trip.id, agencyId },
      select: { id: true, status: true },
    });
    for (const booking of bookings) {
      // Never reinstate a permanently cancelled booking
      if (booking.status === BookingStatus.CANCELLED) continue;
      if (booking.status !== targetBookingStatus) {
        await tx.booking.update({
          where: { id: booking.id },
          data: { status: targetBookingStatus },
        });
      }
    }
  }

  const targetEnquiryStatus = TRIP_TO_ENQUIRY_STATUS[tripStatus];
  if (targetEnquiryStatus) {
    const enquiry = await tx.enquiry.findFirst({
      where: { convertedTripId: trip.id, agencyId },
      select: { id: true, status: true },
    });
    if (enquiry && enquiry.status !== EnquiryStatus.LOST && enquiry.status !== targetEnquiryStatus) {
      await tx.enquiry.update({
        where: { id: enquiry.id },
        data: { status: targetEnquiryStatus },
      });
    }
  }
}

/**
 * Synchronize linked Trip and main Booking when Enquiry status changes.
 * Only applies safe, non-destructive transitions:
 * - LOST / CANCELLED never silently overwrite active CONFIRMED/ONGOING/COMPLETED bookings.
 * - Never recreates Trips or Bookings.
 */
export async function syncFromEnquiryStatus(
  tx: TxClient,
  params: {
    agencyId: string;
    enquiryId: string;
    enquiryStatus: EnquiryStatus;
  }
): Promise<void> {
  const { agencyId, enquiryId, enquiryStatus } = params;

  if (enquiryStatus !== EnquiryStatus.CANCELLED) {
    return;
  }

  const enquiry = await tx.enquiry.findFirst({
    where: { id: enquiryId, agencyId },
    select: { convertedTripId: true },
  });
  if (!enquiry?.convertedTripId) return;

  const trip = await tx.trip.findFirst({
    where: { id: enquiry.convertedTripId, agencyId },
    select: {
      id: true,
      status: true,
      bookings: {
        where: { agencyId },
        select: { id: true, status: true },
      },
    },
  });
  if (!trip) return;

  const hasActiveConfirmedBooking = trip.bookings.some(
    (b) =>
      b.status === BookingStatus.CONFIRMED ||
      b.status === BookingStatus.ONGOING ||
      b.status === BookingStatus.COMPLETED
  );
  if (hasActiveConfirmedBooking) {
    return;
  }

  for (const b of trip.bookings) {
    if (b.status === BookingStatus.DRAFT) {
      await tx.booking.update({
        where: { id: b.id },
        data: { status: BookingStatus.CANCELLED },
      });
    }
  }

  if (
    trip.status === TripStatus.DRAFT ||
    trip.status === TripStatus.PLANNING ||
    trip.status === TripStatus.QUOTED
  ) {
    await tx.trip.update({
      where: { id: trip.id },
      data: { status: TripStatus.CANCELLED },
    });
  }
}
