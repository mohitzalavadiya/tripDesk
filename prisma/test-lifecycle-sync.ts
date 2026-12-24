import assert from "node:assert/strict";
import { BookingStatus, EnquiryStatus, TripStatus } from "@prisma/client";
import {
  syncFromBookingStatus,
  syncFromEnquiryStatus,
  syncFromTripStatus,
} from "../src/lib/services/lifecycle-sync-service";

function createMockTx(initial: {
  trip: { id: string; agencyId: string; status: TripStatus; enquiryId: string | null };
  enquiry?: { id: string; agencyId: string; status: EnquiryStatus } | null;
  bookings?: Array<{ id: string; agencyId: string; tripId: string; status: BookingStatus }>;
}) {
  const state = {
    trip: { ...initial.trip },
    enquiry: initial.enquiry ? { ...initial.enquiry } : null,
    bookings: (initial.bookings || []).map((b) => ({ ...b })),
    updates: [] as Array<{ model: string; id: string; status: string }>,
  };

  const tx: any = {
    trip: {
      findFirst: async ({ where }: any) => {
        if (where.id === state.trip.id && where.agencyId === state.trip.agencyId) {
          return {
            ...state.trip,
            bookings: state.bookings.filter((b) => b.agencyId === where.agencyId),
          };
        }
        return null;
      },
      findMany: async ({ where }: any) => {
        if (where.enquiryId === state.trip.enquiryId && where.agencyId === state.trip.agencyId) {
          return [
            {
              ...state.trip,
              bookings: state.bookings.filter((b) => b.agencyId === where.agencyId),
            },
          ];
        }
        return [];
      },
      update: async ({ where, data }: any) => {
        assert.equal(where.id, state.trip.id);
        state.trip.status = data.status;
        state.updates.push({ model: "trip", id: where.id, status: data.status });
        return { ...state.trip };
      },
    },
    enquiry: {
      findFirst: async ({ where }: any) => {
        if (!state.enquiry || where.agencyId !== state.enquiry.agencyId) return null;
        if (where.id && where.id === state.enquiry.id) {
          return { ...state.enquiry, convertedTripId: state.trip.id };
        }
        if (where.convertedTripId && where.convertedTripId === state.trip.id) {
          return { ...state.enquiry, convertedTripId: state.trip.id };
        }
        return null;
      },
      update: async ({ where, data }: any) => {
        assert.ok(state.enquiry && where.id === state.enquiry.id);
        state.enquiry.status = data.status;
        state.updates.push({ model: "enquiry", id: where.id, status: data.status });
        return { ...state.enquiry };
      },
    },
    booking: {
      findMany: async ({ where }: any) => {
        return state.bookings.filter(
          (b) => b.tripId === where.tripId && b.agencyId === where.agencyId
        );
      },
      update: async ({ where, data }: any) => {
        const target = state.bookings.find((b) => b.id === where.id);
        assert.ok(target);
        target.status = data.status;
        state.updates.push({ model: "booking", id: where.id, status: data.status });
        return { ...target };
      },
    },
  };

  return { tx, state };
}

async function main() {
  const agencyId = "agency-1";

  // 1. DRAFT Booking -> Trip PLANNING, Enquiry preserved
  {
    const { tx, state } = createMockTx({
      trip: { id: "trip-1", agencyId, status: TripStatus.QUOTED, enquiryId: "enq-1" },
      enquiry: { id: "enq-1", agencyId, status: EnquiryStatus.NEGOTIATION },
    });
    await syncFromBookingStatus(tx, { agencyId, tripId: "trip-1", bookingStatus: BookingStatus.DRAFT });
    assert.equal(state.trip.status, TripStatus.PLANNING);
    assert.equal(state.enquiry?.status, EnquiryStatus.NEGOTIATION);
  }

  // 2. CONFIRMED -> BOOKED / CONVERTED, ONGOING -> ONGOING / CONVERTED, COMPLETED -> COMPLETED / CONVERTED, CANCELLED -> CANCELLED / CANCELLED
  {
    const { tx, state } = createMockTx({
      trip: { id: "trip-1", agencyId, status: TripStatus.PLANNING, enquiryId: "enq-1" },
      enquiry: { id: "enq-1", agencyId, status: EnquiryStatus.NEGOTIATION },
    });
    await syncFromBookingStatus(tx, { agencyId, tripId: "trip-1", bookingStatus: BookingStatus.CONFIRMED });
    assert.equal(state.trip.status, TripStatus.BOOKED);
    assert.equal(state.enquiry?.status, EnquiryStatus.CONVERTED);

    // Idempotent repeat
    const countBefore = state.updates.length;
    await syncFromBookingStatus(tx, { agencyId, tripId: "trip-1", bookingStatus: BookingStatus.CONFIRMED });
    assert.equal(state.updates.length, countBefore);

    await syncFromBookingStatus(tx, { agencyId, tripId: "trip-1", bookingStatus: BookingStatus.ONGOING });
    assert.equal(state.trip.status, TripStatus.ONGOING);
    assert.equal(state.enquiry?.status, EnquiryStatus.CONVERTED);

    await syncFromBookingStatus(tx, { agencyId, tripId: "trip-1", bookingStatus: BookingStatus.COMPLETED });
    assert.equal(state.trip.status, TripStatus.COMPLETED);
    assert.equal(state.enquiry?.status, EnquiryStatus.CONVERTED);

    await syncFromBookingStatus(tx, { agencyId, tripId: "trip-1", bookingStatus: BookingStatus.CANCELLED });
    assert.equal(state.trip.status, TripStatus.CANCELLED);
    assert.equal(state.enquiry?.status, EnquiryStatus.CANCELLED);
  }

  // 3. LOST Enquiry is never overwritten
  {
    const { tx, state } = createMockTx({
      trip: { id: "trip-1", agencyId, status: TripStatus.PLANNING, enquiryId: "enq-1" },
      enquiry: { id: "enq-1", agencyId, status: EnquiryStatus.LOST },
    });
    await syncFromBookingStatus(tx, { agencyId, tripId: "trip-1", bookingStatus: BookingStatus.CONFIRMED });
    assert.equal(state.trip.status, TripStatus.BOOKED);
    assert.equal(state.enquiry?.status, EnquiryStatus.LOST);
  }

  // 4. Trip -> Booking & Enquiry, never reinstates CANCELLED Booking
  {
    const { tx, state } = createMockTx({
      trip: { id: "trip-1", agencyId, status: TripStatus.BOOKED, enquiryId: "enq-1" },
      enquiry: { id: "enq-1", agencyId, status: EnquiryStatus.NEGOTIATION },
      bookings: [
        { id: "bk-active", agencyId, tripId: "trip-1", status: BookingStatus.DRAFT },
        { id: "bk-cancelled", agencyId, tripId: "trip-1", status: BookingStatus.CANCELLED },
      ],
    });
    await syncFromTripStatus(tx, { agencyId, tripId: "trip-1", tripStatus: TripStatus.BOOKED });
    assert.equal(state.bookings[0].status, BookingStatus.CONFIRMED);
    assert.equal(state.bookings[1].status, BookingStatus.CANCELLED);
    assert.equal(state.enquiry?.status, EnquiryStatus.CONVERTED);
  }

  // 5. Enquiry -> CANCELLED cancels DRAFT booking + PLANNING trip, but preserves CONFIRMED booking
  {
    const { tx, state } = createMockTx({
      trip: { id: "trip-1", agencyId, status: TripStatus.PLANNING, enquiryId: "enq-1" },
      enquiry: { id: "enq-1", agencyId, status: EnquiryStatus.CANCELLED },
      bookings: [{ id: "bk-1", agencyId, tripId: "trip-1", status: BookingStatus.DRAFT }],
    });
    await syncFromEnquiryStatus(tx, { agencyId, enquiryId: "enq-1", enquiryStatus: EnquiryStatus.CANCELLED });
    assert.equal(state.bookings[0].status, BookingStatus.CANCELLED);
    assert.equal(state.trip.status, TripStatus.CANCELLED);

    const confirmedCase = createMockTx({
      trip: { id: "trip-2", agencyId, status: TripStatus.BOOKED, enquiryId: "enq-2" },
      enquiry: { id: "enq-2", agencyId, status: EnquiryStatus.CANCELLED },
      bookings: [{ id: "bk-2", agencyId, tripId: "trip-2", status: BookingStatus.CONFIRMED }],
    });
    await syncFromEnquiryStatus(confirmedCase.tx, {
      agencyId,
      enquiryId: "enq-2",
      enquiryStatus: EnquiryStatus.CANCELLED,
    });
    assert.equal(confirmedCase.state.bookings[0].status, BookingStatus.CONFIRMED);
    assert.equal(confirmedCase.state.trip.status, TripStatus.BOOKED);
  }

  console.log("PASS: all lifecycle synchronization tests passed");
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
