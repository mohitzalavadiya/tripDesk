import { NotFoundError,ValidationError } from "@/lib/api";
import prisma from "@/lib/prisma";
import {
CreateTripInput,
TripQueryParams,
UpdateTripInput,
} from "@/lib/validation/trip-schema";
import { Customer,Destination,ItineraryItem,Prisma,Traveler,Trip,TripDestination,TripStatus } from "@prisma/client";
import "server-only";
import { entitlementService } from "./entitlement-service";
import { syncFromTripStatus } from "./lifecycle-sync-service";

export interface TripWithRelations extends Trip {
  customer: Customer;
  travelers?: Traveler[];
  itineraryItems?: ItineraryItem[];
  tripDestinations?: (TripDestination & { destination: Destination })[];
  quotations?: any[];
  tripHotels?: any[];
  tripVehicles?: any[];
  tripActivities?: any[];
  publicShareLinks?: {
    id: string;
    tokenHash: string;
    status: string;
    createdAt: Date;
  }[];
  feedbacks?: {
    id: string;
    rating: number;
    comments?: string | null;
    serviceRecoveryStatus: string | null;
    createdAt: Date;
  }[];
  _count?: {
    travelers: number;
    itineraryItems: number;
    quotations: number;
    bookings: number;
  };
}

export interface PaginatedTripsResult {
  items: any[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/**
 * Generates a unique trip number for an agency (e.g. TRP-202608-1234).
 */
async function generateUniqueTripNumber(agencyId: string, tx?: Prisma.TransactionClient): Promise<string> {
  const db = tx || prisma;
  const dateStr = new Date().toISOString().slice(0, 7).replace("-", ""); // YYYYMM
  for (let attempt = 0; attempt < 5; attempt++) {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const candidate = `TRP-${dateStr}-${randomSuffix}`;
    const existing = await db.trip.findUnique({
      where: {
        agencyId_tripNumber: {
          agencyId,
          tripNumber: candidate,
        },
      },
      select: { id: true },
    });
    if (!existing) {
      return candidate;
    }
  }
  return `TRP-${Date.now()}`;
}

export const tripService = {
  /**
   * Retrieves a paginated list of trips strictly scoped to the authenticated agency.
   * Excludes soft-deleted/archived trips by default.
   */
  async listTrips(
    agencyId: string,
    params: TripQueryParams
  ): Promise<PaginatedTripsResult> {
    const { page, limit, search, status, customerId, startDate, endDate, includeArchived } = params;
    const skip = (page - 1) * limit;

    // Search filter across trip title, trip number, or associated customer name/phone
    const searchFilter = search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" as const } },
            { tripNumber: { contains: search, mode: "insensitive" as const } },
            { notes: { contains: search, mode: "insensitive" as const } },
            {
              customer: {
                name: { contains: search, mode: "insensitive" as const },
              },
            },
          ],
        }
      : {};

    const where: any = {
      agencyId,
      ...(includeArchived ? {} : { archivedAt: null }),
      ...(status ? { status } : {}),
      ...(customerId ? { customerId } : {}),
      ...(startDate || endDate
        ? {
            startDate: {
              ...(startDate ? { gte: startDate } : {}),
              ...(endDate ? { lte: endDate } : {}),
            },
          }
        : {}),
      ...searchFilter,
    };

    const [items, total] = await Promise.all([
      prisma.trip.findMany({
        where,
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
              email: true,
            },
          },
          _count: {
            select: {
              travelers: true,
              itineraryItems: true,
              quotations: true,
              bookings: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.trip.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      items,
      total,
      page,
      limit,
      totalPages,
    };
  },

  /**
   * Retrieves a single trip record by ID, strictly enforcing agency tenancy.
   * Returns null if not found or if the record belongs to another agency.
   */
  async getTripById(agencyId: string, tripId: string): Promise<TripWithRelations | null> {
    const trip = await prisma.trip.findFirst({
      where: {
        id: tripId,
        agencyId,
      },
      include: {
        customer: true,
        tripDestinations: {
          include: {
            destination: true,
          },
          orderBy: { sequence: "asc" },
        },
        travelers: {
          orderBy: { createdAt: "asc" },
        },
        itineraryItems: {
          orderBy: [{ dayNumber: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
        },
        quotations: {
          where: { archivedAt: null },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            quotationNumber: true,
            version: true,
            title: true,
            status: true,
            validUntil: true,
            currency: true,
            subtotal: true,
            markupAmount: true,
            discountAmount: true,
            taxAmount: true,
            finalAmount: true,
            shareToken: true,
            acceptedAt: true,
            customerFeedback: true,
            customerFeedbackAt: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        publicShareLinks: {
          where: { status: "ACTIVE", revokedAt: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            tokenHash: true,
            status: true,
            createdAt: true,
          },
        },
        feedbacks: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            rating: true,
            comments: true,
            serviceRecoveryStatus: true,
            createdAt: true,
          },
        },
        _count: {
          select: {
            travelers: true,
            itineraryItems: true,
            quotations: true,
            bookings: true,
          },
        },
      },
    });

    if (!trip) {
      return null;
    }

    return trip as TripWithRelations;
  },

  /**
   * Explicitly retrieves or creates an active PublicShareLink for customer feedback link sharing.
   * Strictly enforces:
   * - Authenticated agency tenancy
   * - Trip status must be COMPLETED
   * - Reuses existing active link (status: ACTIVE, revokedAt: null)
   * - Rejects if an existing link was REVOKED (does not silently recreate)
   * - Race condition & duplicate prevention via transactional check and creation
   */
  async getOrCreateFeedbackLink(
    agencyId: string,
    tripId: string
  ): Promise<{ id: string; tokenHash: string; status: string; createdAt: Date }> {
    return await prisma.$transaction(async (tx) => {
      // 1. Acquire trip-level row lock inside transaction to serialize concurrent requests for this trip
      const lockedTrips = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT "id", "status" FROM "trips" WHERE "id" = ${tripId} AND "agencyId" = ${agencyId} FOR UPDATE
      `;

      const lockedTrip = lockedTrips[0];

      if (!lockedTrip) {
        throw new NotFoundError("Trip");
      }

      if (lockedTrip.status !== "COMPLETED") {
        throw new ValidationError("Feedback links can only be generated for completed trips.");
      }

      // 2. Re-check for existing active share link AFTER lock acquisition
      const activeLink = await tx.publicShareLink.findFirst({
        where: {
          agencyId,
          tripId,
          status: "ACTIVE",
          revokedAt: null,
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          tokenHash: true,
          status: true,
          createdAt: true,
        },
      });

      if (activeLink) {
        return activeLink;
      }

      // 3. Check if a revoked share link exists for this trip
      const revokedLink = await tx.publicShareLink.findFirst({
        where: {
          agencyId,
          tripId,
          OR: [{ status: "REVOKED" }, { revokedAt: { not: null } }],
        },
        select: { id: true },
      });

      if (revokedLink) {
        throw new ValidationError("Customer feedback link for this trip was explicitly revoked.");
      }

      // 4. Create new active share link safely
      const tokenHash = `psl_${crypto.randomUUID().replace(/-/g, "")}`;
      const newShareLink = await tx.publicShareLink.create({
        data: {
          agencyId,
          tripId,
          tokenHash,
          status: "ACTIVE",
        },
        select: {
          id: true,
          tokenHash: true,
          status: true,
          createdAt: true,
        },
      });

      return newShareLink;
    });
  },

  /**
   * Creates a new trip record under the authenticated agency.
   * Verifies the referenced customer belongs to the same agency and is active.
   * If destinationIds are provided, verifies all exist under agency and creates TripDestination records.
   */
  async createTrip(agencyId: string, data: CreateTripInput, txClient?: Prisma.TransactionClient): Promise<Trip> {
    const execute = async (tx: Prisma.TransactionClient) => {
      // Verify customer exists under this agency and is not archived
      const customer = await tx.customer.findFirst({
        where: {
          id: data.customerId,
          agencyId,
          archivedAt: null,
        },
      });

      if (!customer) {
        throw new NotFoundError("Customer");
      }

      // 4. Validate destination IDs if provided
      if (data.destinationIds && data.destinationIds.length > 0) {
        const uniqueDestIds = Array.from(new Set(data.destinationIds));
        const foundDests = await tx.destination.findMany({
          where: {
            id: { in: uniqueDestIds },
            agencyId,
            status: "ACTIVE",
          },
          select: { id: true },
        });

        if (foundDests.length !== uniqueDestIds.length) {
          throw new ValidationError("One or more selected destinations do not exist, are inactive, or belong to another agency.");
        }
      }

      // 5. Determine or generate unique trip number
      const tripNumber = data.tripNumber?.trim() || (await generateUniqueTripNumber(agencyId, tx));

      // 6. Create trip with optional nested trip destinations inside transaction
      return tx.trip.create({
        data: {
          agencyId,
          customerId: data.customerId,
          tripNumber,
          title: data.title,
          startDate: data.startDate,
          endDate: data.endDate,
          status: data.status || "DRAFT",
          notes: data.notes || null,
          ...(data.destinationIds && data.destinationIds.length > 0
            ? {
                tripDestinations: {
                  create: data.destinationIds.map((destId, idx) => ({
                    destinationId: destId,
                    sequence: idx + 1,
                  })),
                },
              }
            : {}),
        },
        include: {
          customer: true,
          tripDestinations: {
            include: {
              destination: true,
            },
            orderBy: { sequence: "asc" },
          },
        },
      });
    };

    return txClient ? execute(txClient) : prisma.$transaction(execute);
  },

  /**
   * Updates an existing trip record after verifying agency ownership.
   * Prevents modifying archived records or attaching foreign/archived customers.
   */
  async updateTrip(agencyId: string, tripId: string, data: UpdateTripInput): Promise<Trip> {
    // 1. Verify trip exists and belongs to agency
    const existing = await prisma.trip.findFirst({
      where: {
        id: tripId,
        agencyId,
      },
    });

    if (!existing) {
      throw new NotFoundError("Trip");
    }

    if (existing.archivedAt) {
      throw new NotFoundError("Active trip");
    }

    // 2. If customerId is changing, verify new customer belongs to agency and is active
    if (data.customerId && data.customerId !== existing.customerId) {
      const newCustomer = await prisma.customer.findFirst({
        where: {
          id: data.customerId,
          agencyId,
          archivedAt: null,
        },
      });

      if (!newCustomer) {
        throw new NotFoundError("Customer");
      }
    }

    // 2b. Trip completion lifecycle guard: reject cancelled, future, or currently active trips
    if (data.status === "COMPLETED" && existing.status !== "COMPLETED") {
      if (existing.status === "CANCELLED") {
        throw new ValidationError("Cancelled trips cannot be marked completed.");
      }
      const effectiveEndDate = data.endDate !== undefined ? new Date(data.endDate) : new Date(existing.endDate);
      if (effectiveEndDate.getTime() > Date.now()) {
        throw new ValidationError("Future or currently active trips cannot be marked completed before their end date.");
      }
    }

    // 3. Perform scoped update and lifecycle synchronization
    return prisma.$transaction(async (tx) => {
      const updated = await tx.trip.update({
        where: { id: tripId },
        data: {
          ...(data.customerId !== undefined ? { customerId: data.customerId } : {}),
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.tripNumber !== undefined ? { tripNumber: data.tripNumber } : {}),
          ...(data.startDate !== undefined ? { startDate: data.startDate } : {}),
          ...(data.endDate !== undefined ? { endDate: data.endDate } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
        },
        include: {
          customer: true,
        },
      });

      if (data.status !== undefined) {
        await syncFromTripStatus(tx, {
          agencyId,
          tripId,
          tripStatus: data.status as TripStatus,
        });
      }

      return updated;
    });
  },

  /**
   * Performs a soft delete by marking archivedAt with the current timestamp.
   * Preserves historical references for quotations, bookings, and operations.
   */
  async archiveTrip(agencyId: string, tripId: string): Promise<Trip> {
    // 1. Verify existence and tenant ownership
    const existing = await prisma.trip.findFirst({
      where: {
        id: tripId,
        agencyId,
      },
    });

    if (!existing) {
      throw new NotFoundError("Trip");
    }

    if (existing.archivedAt) {
      return existing;
    }

    // 2. Perform soft delete
    return prisma.trip.update({
      where: { id: tripId },
      data: {
        archivedAt: new Date(),
      },
    });
  },
};
