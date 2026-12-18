/**
 * YOUR TRAVEL DESK — PHASE 2, BATCH 2 DATABASE-BACKED INTEGRATION TESTS
 *
 * Runs against the verified Local + Staging PostgreSQL database using disposable
 * test agencies and cleans up all created records in `finally`.
 */

import "dotenv/config";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  BookingStatus,
  EnquiryStatus,
  PackageOptionType,
  QuotationStatus,
} from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { quotationService } from "../src/lib/services/quotation-service";
import { bookingService } from "../src/lib/services/booking-service";

async function main() {
  const ts = Date.now();
  const createdAgencyIds: string[] = [];
  let passed = 0;

  const check = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  };

  try {
    console.log("Running Phase 2 Batch 2 DB-Backed Integration Tests...");

    const agencyA = await prisma.agency.create({
      data: {
        name: `__B2_Test_Agency_A_${ts}`,
        email: `b2-a-${ts}@example.test`,
        phone: "9000000001",
      },
    });
    createdAgencyIds.push(agencyA.id);

    const agencyB = await prisma.agency.create({
      data: {
        name: `__B2_Test_Agency_B_${ts}`,
        email: `b2-b-${ts}@example.test`,
        phone: "9000000002",
      },
    });
    createdAgencyIds.push(agencyB.id);

    const customerA = await prisma.customer.create({
      data: {
        agencyId: agencyA.id,
        name: "B2 Test Customer",
        phone: `91${String(ts).slice(-8)}`,
        email: `b2-cust-${ts}@example.test`,
      },
    });

    const enquiryA = await prisma.enquiry.create({
      data: {
        agencyId: agencyA.id,
        customerId: customerA.id,
        enquiryNumber: `ENQ-B2-${ts}`,
        title: "Goa Trip Enquiry",
        destination: "Goa",
        status: EnquiryStatus.QUALIFIED,
      },
    });

    const startDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const endDate = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);

    const tripA = await prisma.trip.create({
      data: {
        agencyId: agencyA.id,
        customerId: customerA.id,
        tripNumber: `TRP-B2-${ts}`,
        title: "Goa Package Options Test",
        startDate,
        endDate,
      },
    });

    await prisma.enquiry.update({
      where: { id: enquiryA.id },
      data: { convertedTripId: tripA.id },
    });

    const hotel1 = await prisma.hotel.create({
      data: {
        agencyId: agencyA.id,
        name: "Deluxe Beach Resort",
        city: "Goa",
      },
    });
    const hotel2 = await prisma.hotel.create({
      data: {
        agencyId: agencyA.id,
        name: "Luxury Cliff Resort",
        city: "Goa",
      },
    });

    const tripHotel1 = await prisma.tripHotel.create({
      data: {
        tripId: tripA.id,
        hotelId: hotel1.id,
        roomType: "Deluxe Room",
        checkIn: startDate,
        checkOut: endDate,
        rooms: 1,
        nightlyRate: 4000,
        totalAmount: 12000,
      },
    });

    const tripHotel2 = await prisma.tripHotel.create({
      data: {
        tripId: tripA.id,
        hotelId: hotel2.id,
        roomType: "Luxury Suite",
        checkIn: startDate,
        checkOut: endDate,
        rooms: 1,
        nightlyRate: 10000,
        totalAmount: 30000,
      },
    });

    const shareToken = crypto.randomBytes(16).toString("hex");
    const quoteA = await prisma.quotation.create({
      data: {
        agencyId: agencyA.id,
        tripId: tripA.id,
        customerId: customerA.id,
        quotationNumber: `QT-B2-${ts}`,
        version: 1,
        status: QuotationStatus.SENT,
        markupPercentage: 10,
        discountPercentage: 0,
        taxRate: 0,
        taxPercentage: 0,
        shareToken,
      },
    });

    let deluxeId = "";
    let premiumId = "";
    let luxuryId = "";

    await check("1-4: Create Deluxe, Premium, Luxury options with independent items & common markup", async () => {
      const q1 = await quotationService.upsertPackageOption(agencyA.id, quoteA.id, {
        packageType: PackageOptionType.DELUXE,
        title: "Deluxe Stay",
        tripHotelIds: [tripHotel1.id],
      });
      const q2 = await quotationService.upsertPackageOption(agencyA.id, quoteA.id, {
        packageType: PackageOptionType.PREMIUM,
        title: "Premium Stay",
        tripHotelIds: [tripHotel1.id, tripHotel2.id],
      });
      const q3 = await quotationService.upsertPackageOption(agencyA.id, quoteA.id, {
        packageType: PackageOptionType.LUXURY,
        title: "Luxury Stay",
        tripHotelIds: [tripHotel2.id],
      });

      assert.equal(q3.packageOptions?.length, 3);
      const deluxe = q3.packageOptions!.find((o) => o.packageType === "DELUXE")!;
      const premium = q3.packageOptions!.find((o) => o.packageType === "PREMIUM")!;
      const luxury = q3.packageOptions!.find((o) => o.packageType === "LUXURY")!;

      deluxeId = deluxe.id;
      premiumId = premium.id;
      luxuryId = luxury.id;

      // 12000 + 10% = 13200; 42000 + 10% = 46200; 30000 + 10% = 33000
      assert.equal(Number(deluxe.finalAmount), 13200);
      assert.equal(Number(premium.finalAmount), 46200);
      assert.equal(Number(luxury.finalAmount), 33000);
      assert.equal(deluxe.items.length, 1);
      assert.equal(premium.items.length, 2);
      assert.equal(luxury.items.length, 1);
      assert.ok(q1 && q2);
    });

    await check("2 & 5: Unique (quotationId, packageType) upsert + safe delete", async () => {
      const updated = await quotationService.upsertPackageOption(agencyA.id, quoteA.id, {
        packageType: PackageOptionType.DELUXE,
        title: "Deluxe Stay Updated",
        tripHotelIds: [tripHotel1.id],
      });
      assert.equal(updated.packageOptions?.length, 3);
      assert.equal(
        updated.packageOptions!.find((o) => o.id === deluxeId)?.title,
        "Deluxe Stay Updated"
      );

      // Delete Premium, then re-add to verify delete + recreate
      const afterDel = await quotationService.deletePackageOption(agencyA.id, quoteA.id, premiumId);
      assert.equal(afterDel.packageOptions?.length, 2);

      const reAdded = await quotationService.upsertPackageOption(agencyA.id, quoteA.id, {
        packageType: PackageOptionType.PREMIUM,
        title: "Premium Stay",
        tripHotelIds: [tripHotel1.id, tripHotel2.id],
      });
      assert.equal(reAdded.packageOptions?.length, 3);
      premiumId = reAdded.packageOptions!.find((o) => o.packageType === "PREMIUM")!.id;
    });

    await check("6: Cloning options & option items on createQuotationVersion", async () => {
      const v2 = await quotationService.createQuotationVersion(agencyA.id, quoteA.id);
      assert.equal(v2.version, 2);
      assert.equal(v2.packageOptions?.length, 3);
      assert.ok(v2.packageOptions!.every((o) => o.isAccepted === false));
      assert.equal(
        v2.packageOptions!.find((o) => o.packageType === "PREMIUM")?.items.length,
        2
      );
      // Clean up v2 so v1 can be accepted as latest
      await prisma.quotation.delete({ where: { id: v2.id } });
    });

    await check("7: Accepting one option marks it accepted and syncs quotation total", async () => {
      const acc = await quotationService.acceptPublicQuotation(shareToken, {
        version: 1,
        packageOptionId: luxuryId,
        customerName: customerA.name,
      });
      assert.equal(acc.success, true);
      assert.equal(Number(acc.finalAmount), 33000);

      const refreshed = await quotationService.getQuotation(agencyA.id, quoteA.id);
      assert.equal(refreshed?.status, QuotationStatus.ACCEPTED);
      assert.equal(refreshed?.packageOptions?.find((o) => o.id === luxuryId)?.isAccepted, true);
      assert.equal(refreshed?.packageOptions?.find((o) => o.id === deluxeId)?.isAccepted, false);
    });

    await check("8 & 9: Convert accepted option to DRAFT booking with idempotency & relations", async () => {
      // Unaccepted option must be rejected
      await assert.rejects(
        () =>
          bookingService.convertQuotationToBooking(agencyA.id, quoteA.id, {
            packageOptionId: deluxeId,
          }),
        /was not accepted/
      );

      const booking1 = await bookingService.convertQuotationToBooking(agencyA.id, quoteA.id, {
        packageOptionId: luxuryId,
      });
      assert.equal(booking1.status, BookingStatus.DRAFT);
      assert.equal(booking1.quotationId, quoteA.id);
      assert.equal(booking1.agencyId, agencyA.id);
      assert.equal(booking1.enquiryId, enquiryA.id);
      assert.equal(Number(booking1.totalAmount), 33000);

      const dbBooking = await prisma.booking.findUniqueOrThrow({
        where: { id: booking1.id },
        select: { packageOptionId: true, packageOptionName: true },
      });
      assert.equal(dbBooking.packageOptionId, luxuryId);
      assert.equal(dbBooking.packageOptionName, "Luxury Stay");

      // Idempotent second call returns same booking
      const booking2 = await bookingService.convertQuotationToBooking(agencyA.id, quoteA.id, {
        packageOptionId: luxuryId,
      });
      assert.equal(booking2.id, booking1.id);
    });

    await check("10: Cross-tenant isolation rejects agencyB access", async () => {
      await assert.rejects(
        () =>
          quotationService.upsertPackageOption(agencyB.id, quoteA.id, {
            packageType: PackageOptionType.DELUXE,
          }),
        /not found/
      );
      await assert.rejects(
        () =>
          bookingService.convertQuotationToBooking(agencyB.id, quoteA.id, {
            packageOptionId: luxuryId,
          }),
        /not found/
      );
    });

    await check("11: Legacy quotation without packageOptions accepts & converts cleanly", async () => {
      const legacyToken = crypto.randomBytes(16).toString("hex");
      const legacyQuote = await prisma.quotation.create({
        data: {
          agencyId: agencyA.id,
          tripId: tripA.id,
          customerId: customerA.id,
          quotationNumber: `QT-LEG-${ts}`,
          version: 1,
          tier: "Ultra Deluxe",
          status: QuotationStatus.SENT,
          finalAmount: 25000,
          shareToken: legacyToken,
        },
      });

      const acc = await quotationService.acceptPublicQuotation(legacyToken, {
        version: 1,
      });
      assert.equal(acc.success, true);

      const legacyBooking = await bookingService.convertQuotationToBooking(agencyA.id, legacyQuote.id);
      assert.equal(legacyBooking.status, BookingStatus.DRAFT);
      assert.equal(Number(legacyBooking.totalAmount), 25000);
      assert.equal(legacyBooking.packageOptionName, "Ultra Deluxe");
    });

    await check("12: Zero-item trip generates valid draft quotation with zero totals", async () => {
      const emptyTrip = await prisma.trip.create({
        data: {
          agencyId: agencyA.id,
          customerId: customerA.id,
          tripNumber: `TRP-EMPTY-${ts}`,
          title: "Empty Trip",
          startDate,
          endDate,
        },
      });
      const emptyQuote = await quotationService.generateQuotationFromTrip(agencyA.id, emptyTrip.id, {
        tier: "Deluxe",
      });
      assert.equal(emptyQuote.status, QuotationStatus.DRAFT);
      assert.equal(Number(emptyQuote.finalAmount), 0);
      assert.equal(emptyQuote.items.length, 0);
    });

    console.log(`\nAll ${passed} Phase 2 Batch 2 DB-Backed Integration Tests passed.`);
  } finally {
    // Clean up all disposable test data
    for (const agencyId of createdAgencyIds) {
      await prisma.booking.deleteMany({ where: { agencyId } });
      await prisma.quotation.deleteMany({ where: { agencyId } });
      await prisma.trip.deleteMany({ where: { agencyId } });
      await prisma.enquiry.deleteMany({ where: { agencyId } });
      await prisma.hotel.deleteMany({ where: { agencyId } });
      await prisma.customer.deleteMany({ where: { agencyId } });
      await prisma.agency.deleteMany({ where: { id: agencyId } });
    }
    await prisma.$disconnect();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
