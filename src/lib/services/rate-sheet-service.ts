import { NotFoundError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import {
CreateRateSheetInput,
RateSheetQueryParams,
UpdateRateSheetInput,
} from "@/lib/validation/rate-sheet-schema";
import { Prisma,RateInventoryType,RateSheet } from "@prisma/client";
import "server-only";

export interface RateSheetWithRelations extends RateSheet {
  supplier?: { id: string; name: string; supplierCode?: string | null } | null;
  hotel?: { id: string; name: string; city?: string | null } | null;
}

export interface MatchedRateResult {
  matched: boolean;
  rateSheetId?: string;
  rateSheetNumber?: string | null;
  rateName?: string;
  seasonName?: string | null;
  supplierId?: string | null;
  supplierName?: string | null;
  currency: string;
  costPrice: number;
  extraAdultRate?: number | null;
  extraChildRate?: number | null;
  taxPercentage?: number | null;
  priority: number;
  validFrom?: Date;
  validTo?: Date;
}

export const rateSheetService = {
  /**
   * Generates sequential rate sheet number scoped per agency per calendar year: RAT-YYYY-XXXXX
   */
  async generateNextRateSheetNumber(agencyId: string): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `RAT-${year}-`;

    const lastRate = await prisma.rateSheet.findFirst({
      where: {
        agencyId,
        rateSheetNumber: { startsWith: prefix },
      },
      orderBy: { rateSheetNumber: "desc" },
      select: { rateSheetNumber: true },
    });

    let nextNumber = 1;
    if (lastRate?.rateSheetNumber) {
      const parts = lastRate.rateSheetNumber.split("-");
      if (parts.length === 3) {
        const lastNum = parseInt(parts[2], 10);
        if (!isNaN(lastNum)) {
          nextNumber = lastNum + 1;
        }
      }
    }

    return `${prefix}${nextNumber.toString().padStart(5, "0")}`;
  },

  /**
   * Lists rate sheets with hotel filters and search.
   */
  async listRateSheets(
    agencyId: string,
    params: Partial<RateSheetQueryParams> = {}
  ): Promise<{
    items: RateSheetWithRelations[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.max(1, Math.min(100, params.limit || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.RateSheetWhereInput = {
      agencyId,
      ...(params.includeArchived ? {} : { archivedAt: null }),
      ...(params.inventoryType ? { inventoryType: params.inventoryType } : {}),
      ...(params.supplierId ? { supplierId: params.supplierId } : {}),
      ...(params.hotelId ? { hotelId: params.hotelId } : {}),
      ...(params.status ? { status: params.status } : {}),
      ...(params.seasonName
        ? { seasonName: { contains: params.seasonName, mode: "insensitive" } }
        : {}),
    };

    if (params.validDate) {
      where.validFrom = { lte: new Date(params.validDate) };
      where.validTo = { gte: new Date(params.validDate) };
    }

    if (params.search?.trim()) {
      const term = params.search.trim();
      where.OR = [
        { name: { contains: term, mode: "insensitive" } },
        { rateSheetNumber: { contains: term, mode: "insensitive" } },
        { seasonName: { contains: term, mode: "insensitive" } },
        { roomType: { contains: term, mode: "insensitive" } },
        { mealPlan: { contains: term, mode: "insensitive" } },
        { hotel: { name: { contains: term, mode: "insensitive" } } },
        { supplier: { name: { contains: term, mode: "insensitive" } } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.rateSheet.findMany({
        where,
        skip,
        take: limit,
        orderBy: {
          [params.sortBy || "createdAt"]: params.sortOrder || "desc",
        },
        include: {
          supplier: { select: { id: true, name: true, supplierCode: true } },
          hotel: { select: { id: true, name: true, city: true } },
        },
      }),
      prisma.rateSheet.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  },

  /**
   * Retrieves single rate sheet with hotel and supplier relations.
   */
  async getRateSheetById(agencyId: string, id: string): Promise<RateSheetWithRelations | null> {
    return prisma.rateSheet.findFirst({
      where: { id, agencyId },
      include: {
        supplier: { select: { id: true, name: true, supplierCode: true } },
        hotel: { select: { id: true, name: true, city: true } },
      },
    });
  },

  /**
   * Validates if there's any conflicting overlapping rate with identical priority.
   */
  async validateRateOverlap(
    agencyId: string,
    data: {
      inventoryType?: RateInventoryType;
      hotelId?: string | null;
      roomType?: string | null;
      mealPlan?: string | null;
      validFrom: Date;
      validTo: Date;
      priority?: number;
    },
    excludeId?: string
  ): Promise<{ hasOverlap: boolean; overlappingRates: RateSheet[] }> {
    const where: Prisma.RateSheetWhereInput = {
      agencyId,
      inventoryType: data.inventoryType || "HOTEL",
      archivedAt: null,
      status: "ACTIVE",
      ...(excludeId ? { id: { not: excludeId } } : {}),
      ...(data.hotelId ? { hotelId: data.hotelId } : {}),
      ...(data.roomType ? { roomType: data.roomType } : {}),
      ...(data.mealPlan ? { mealPlan: data.mealPlan } : {}),
      ...(data.priority !== undefined ? { priority: data.priority } : {}),
      // Overlap condition: (StartA <= EndB) and (EndA >= StartB)
      validFrom: { lte: new Date(data.validTo) },
      validTo: { gte: new Date(data.validFrom) },
    };

    const overlappingRates = await prisma.rateSheet.findMany({
      where,
      take: 5,
    });

    return {
      hasOverlap: overlappingRates.length > 0,
      overlappingRates,
    };
  },

  /**
   * Creates a new Rate Sheet record (Hotel only).
   */
  async createRateSheet(agencyId: string, data: CreateRateSheetInput): Promise<RateSheet> {
    const rateSheetNumber = await this.generateNextRateSheetNumber(agencyId);

    return prisma.rateSheet.create({
      data: {
        agencyId,
        rateSheetNumber,
        name: data.name,
        inventoryType: "HOTEL",
        supplierId: data.supplierId || null,
        hotelId: data.hotelId || null,
        roomType: data.roomType || null,
        mealPlan: data.mealPlan || null,
        seasonName: data.seasonName || null,
        validFrom: new Date(data.validFrom),
        validTo: new Date(data.validTo),
        currency: data.currency || "INR",
        costPrice: new Prisma.Decimal(data.costPrice ?? 0),
        extraAdultRate: data.extraAdultRate !== undefined && data.extraAdultRate !== null ? new Prisma.Decimal(data.extraAdultRate) : null,
        extraChildRate: data.extraChildRate !== undefined && data.extraChildRate !== null ? new Prisma.Decimal(data.extraChildRate) : null,
        taxPercentage: data.taxPercentage !== undefined && data.taxPercentage !== null ? new Prisma.Decimal(data.taxPercentage) : new Prisma.Decimal(0),
        priority: data.priority ?? 0,
        status: data.status || "ACTIVE",
        sourceType: data.sourceType || "MANUAL",
        notes: data.notes || null,
        internalNotes: data.internalNotes || null,
      },
    });
  },

  /**
   * Updates an existing Rate Sheet.
   */
  async updateRateSheet(
    agencyId: string,
    id: string,
    data: UpdateRateSheetInput
  ): Promise<RateSheet> {
    const existing = await prisma.rateSheet.findFirst({
      where: { id, agencyId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundError("Rate Sheet");
    }

    return prisma.rateSheet.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.inventoryType !== undefined ? { inventoryType: data.inventoryType } : {}),
        ...(data.supplierId !== undefined ? { supplierId: data.supplierId || null } : {}),
        ...(data.hotelId !== undefined ? { hotelId: data.hotelId || null } : {}),
        ...(data.roomType !== undefined ? { roomType: data.roomType || null } : {}),
        ...(data.mealPlan !== undefined ? { mealPlan: data.mealPlan || null } : {}),
        ...(data.seasonName !== undefined ? { seasonName: data.seasonName || null } : {}),
        ...(data.validFrom !== undefined ? { validFrom: new Date(data.validFrom) } : {}),
        ...(data.validTo !== undefined ? { validTo: new Date(data.validTo) } : {}),
        ...(data.currency !== undefined ? { currency: data.currency } : {}),
        ...(data.costPrice !== undefined ? { costPrice: new Prisma.Decimal(data.costPrice) } : {}),
        ...(data.extraAdultRate !== undefined ? { extraAdultRate: data.extraAdultRate !== null ? new Prisma.Decimal(data.extraAdultRate) : null } : {}),
        ...(data.extraChildRate !== undefined ? { extraChildRate: data.extraChildRate !== null ? new Prisma.Decimal(data.extraChildRate) : null } : {}),
        ...(data.taxPercentage !== undefined ? { taxPercentage: new Prisma.Decimal(data.taxPercentage) } : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.sourceType !== undefined ? { sourceType: data.sourceType } : {}),
        ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
        ...(data.internalNotes !== undefined ? { internalNotes: data.internalNotes || null } : {}),
      },
    });
  },

  /**
   * Soft archives a Rate Sheet.
   */
  async archiveRateSheet(agencyId: string, id: string): Promise<RateSheet> {
    const existing = await prisma.rateSheet.findFirst({
      where: { id, agencyId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundError("Rate Sheet");
    }

    return prisma.rateSheet.update({
      where: { id },
      data: {
        archivedAt: new Date(),
        status: "INACTIVE",
      },
    });
  },

  // ═════════════════════════════════════════════════════════════════════
  // RATE LOOKUP ENGINE (DETERMINISTIC PRIORITY RESOLUTION - HOTEL ONLY)
  // ═════════════════════════════════════════════════════════════════════

  /**
   * Resolves applicable Hotel purchase rates in a single batch query.
   * Deterministic priority rule:
   * 1. Exact roomType (+2000) & mealPlan (+1000) match; non-matching specified roomType/mealPlan excluded
   * 2. Highest priority number
   * 3. Narrowest validity window (validTo - validFrom)
   * 4. Most recently created
   */
  async getApplicableHotelRatesBatch(
    agencyId: string,
    items: Array<{
      id: string;
      hotelId: string;
      travelDate: Date | string;
      roomType?: string | null;
      mealPlan?: string | null;
    }>
  ): Promise<Map<string, MatchedRateResult>> {
    const resultMap = new Map<string, MatchedRateResult>();
    if (!items || items.length === 0) return resultMap;

    const noMatchResult = (): MatchedRateResult => ({
      matched: false,
      currency: "INR",
      costPrice: 0,
      priority: 0,
    });

    const startOfUtcDay = (d: Date): number =>
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0);
    const endOfUtcDay = (d: Date): number =>
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999);

    const validHotelIds = Array.from(
      new Set(items.map((i) => i.hotelId?.trim()).filter((id): id is string => Boolean(id)))
    );
    const validTimestamps = items
      .map((i) => new Date(i.travelDate).getTime())
      .filter((t) => Number.isFinite(t));

    if (!agencyId || validHotelIds.length === 0 || validTimestamps.length === 0) {
      for (const item of items) {
        resultMap.set(item.id, noMatchResult());
      }
      return resultMap;
    }

    const minDateStart = new Date(startOfUtcDay(new Date(Math.min(...validTimestamps))));
    const maxDateEnd = new Date(endOfUtcDay(new Date(Math.max(...validTimestamps))));

    const candidates = await prisma.rateSheet.findMany({
      where: {
        agencyId,
        hotelId: { in: validHotelIds },
        inventoryType: "HOTEL",
        status: "ACTIVE",
        archivedAt: null,
        validFrom: { lte: maxDateEnd },
        validTo: { gte: minDateStart },
      },
      include: {
        supplier: { select: { id: true, name: true } },
      },
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
    });

    for (const item of items) {
      const hotelId = item.hotelId?.trim();
      const itemDate = new Date(item.travelDate);
      if (!hotelId || !Number.isFinite(itemDate.getTime())) {
        resultMap.set(item.id, noMatchResult());
        continue;
      }

      const itemDayStart = startOfUtcDay(itemDate);
      const itemDayEnd = endOfUtcDay(itemDate);
      const reqRoomType = item.roomType?.trim().toLowerCase() || "";
      const reqMealPlan = item.mealPlan?.trim().toLowerCase() || "";

      const itemCandidates = candidates.filter((c) => {
        if (c.hotelId !== hotelId) return false;

        const cFrom = new Date(c.validFrom);
        const cTo = new Date(c.validTo);
        if (!Number.isFinite(cFrom.getTime()) || !Number.isFinite(cTo.getTime())) {
          return false;
        }
        if (startOfUtcDay(cFrom) > itemDayEnd || endOfUtcDay(cTo) < itemDayStart) {
          return false;
        }

        const candRoomType = c.roomType?.trim().toLowerCase() || "";
        if (reqRoomType && candRoomType && candRoomType !== reqRoomType) {
          return false;
        }

        const candMealPlan = c.mealPlan?.trim().toLowerCase() || "";
        if (reqMealPlan && candMealPlan && candMealPlan !== reqMealPlan) {
          return false;
        }

        return true;
      });

      if (itemCandidates.length === 0) {
        resultMap.set(item.id, noMatchResult());
        continue;
      }

      const ranked = itemCandidates.map((c) => {
        let score = (c.priority || 0) * 10000;
        const candRoomType = c.roomType?.trim().toLowerCase() || "";
        const candMealPlan = c.mealPlan?.trim().toLowerCase() || "";

        if (reqRoomType && candRoomType && candRoomType === reqRoomType) {
          score += 2000;
        }
        if (reqMealPlan && candMealPlan && candMealPlan === reqMealPlan) {
          score += 1000;
        }
        const daysSpan = Math.max(
          1,
          (endOfUtcDay(new Date(c.validTo)) - startOfUtcDay(new Date(c.validFrom))) /
            (1000 * 60 * 60 * 24)
        );
        score -= Math.min(500, daysSpan);

        return { candidate: c, score };
      });

      ranked.sort((a, b) => b.score - a.score);
      const selected = ranked[0].candidate;

      const parsedCostPrice = Number(selected.costPrice);

      resultMap.set(item.id, {
        matched: true,
        rateSheetId: selected.id,
        rateSheetNumber: selected.rateSheetNumber,
        rateName: selected.name,
        seasonName: selected.seasonName,
        supplierId: selected.supplierId,
        supplierName: selected.supplier?.name,
        currency: selected.currency || "INR",
        costPrice: Number.isFinite(parsedCostPrice) ? parsedCostPrice : 0,
        extraAdultRate: selected.extraAdultRate !== null && selected.extraAdultRate !== undefined
          ? Number(selected.extraAdultRate)
          : null,
        extraChildRate: selected.extraChildRate !== null && selected.extraChildRate !== undefined
          ? Number(selected.extraChildRate)
          : null,
        taxPercentage: selected.taxPercentage !== null && selected.taxPercentage !== undefined
          ? Number(selected.taxPercentage)
          : null,
        priority: selected.priority ?? 0,
        validFrom: selected.validFrom,
        validTo: selected.validTo,
      });
    }

    return resultMap;
  },

  /**
   * Resolves non-financial room types and meal plan options defined in active RateSheets for a hotel.
   * Excludes all pricing, tax, and supplier cost columns.
   */
  async getHotelRateOptions(
    agencyId: string,
    hotelId: string
  ): Promise<{
    roomTypes: string[];
    mealPlans: string[];
    combinations: Array<{ roomType: string | null; mealPlan: string | null }>;
  }> {
    const trimmedHotelId = hotelId?.trim();
    if (!agencyId || !trimmedHotelId) {
      return { roomTypes: [], mealPlans: [], combinations: [] };
    }

    const rows = await prisma.rateSheet.findMany({
      where: {
        agencyId,
        hotelId: trimmedHotelId,
        inventoryType: "HOTEL",
        status: "ACTIVE",
        archivedAt: null,
      },
      select: {
        roomType: true,
        mealPlan: true,
      },
      orderBy: [{ priority: "desc" }, { roomType: "asc" }, { mealPlan: "asc" }],
    });

    const roomTypesSet = new Map<string, string>();
    const mealPlansSet = new Map<string, string>();
    const combosSet = new Map<string, { roomType: string | null; mealPlan: string | null }>();

    for (const row of rows) {
      const rt = row.roomType?.trim() || null;
      const mp = row.mealPlan?.trim() || null;
      if (rt && !roomTypesSet.has(rt.toLowerCase())) {
        roomTypesSet.set(rt.toLowerCase(), rt);
      }
      if (mp && !mealPlansSet.has(mp.toUpperCase())) {
        mealPlansSet.set(mp.toUpperCase(), mp);
      }
      const comboKey = `${rt?.toLowerCase() ?? ""}::${mp?.toUpperCase() ?? ""}`;
      if (!combosSet.has(comboKey)) {
        combosSet.set(comboKey, { roomType: rt, mealPlan: mp });
      }
    }

    return {
      roomTypes: Array.from(roomTypesSet.values()),
      mealPlans: Array.from(mealPlansSet.values()),
      combinations: Array.from(combosSet.values()),
    };
  },

  /**
   * Resolves the applicable Hotel purchase rate for a travel date.
   */
  async getApplicableHotelRate(
    agencyId: string,
    hotelId: string,
    travelDate: Date | string,
    roomType?: string | null,
    mealPlan?: string | null
  ): Promise<MatchedRateResult> {
    const map = await this.getApplicableHotelRatesBatch(agencyId, [
      { id: "single", hotelId, travelDate, roomType, mealPlan },
    ]);
    return map.get("single") || { matched: false, currency: "INR", costPrice: 0, priority: 0 };
  },
};
