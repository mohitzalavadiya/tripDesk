/**
 * YOUR TRAVEL DESK — PHASE 2, BATCH 2 QUOTATIONS, BOOKINGS & CATALOGUE VERIFICATION SUITE
 *
 * Purely in-memory + schema-validation verification (zero DB writes, zero production/staging access).
 * Covers all Section 9 Batch 2 requirements:
 *   B2-1: PackageOptionType enum & schema uniqueness (Deluxe, Premium, Luxury max 3; rejects Standard)
 *   B2-2: Quotation redirect preserves ?quotationId= and studio Preview passes ?quotationId=
 *   B2-3: Hook-ordering safety on /quotations/new and overflow-x-hidden on /quotations/new & /bookings/new
 *   B2-4: Studio package options UI, snapshot lock, tripDivergence alert, and customer-safe comparison
 *   B2-5: Public quotation, PDF, and toStaffSafeQuotationDTO redaction across packageOptions
 *   B2-6: Bookings Draft filter tab, Draft detail banner, and /bookings/new accepted-unbooked filter
 *   B2-7: Accepted-option booking conversion (packageOptionId, composite FK, FOR UPDATE, DRAFT init, enquiryId)
 *   B2-8: RateSheet active/date-range lookup and 403-safe trip hotel lookup fallback
 *   B2-9: Quotation revision cloning of packageOptions & option items + common markup/discount/tax recalc
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PackageOptionType } from "@prisma/client";
import { toStaffSafeQuotationDTO } from "../src/lib/auth/permissions";
import {
  acceptQuotationSchema,
  quotationTierSchema,
  upsertPackageOptionSchema,
} from "../src/lib/validation/quotation-schema";
import { convertQuotationToBookingSchema } from "../src/lib/validation/booking-schema";

const ROOT = path.resolve(__dirname, "..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function run() {
  let passed = 0;
  const check = (name: string, fn: () => void) => {
    fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  };

  console.log("Running Phase 2 Batch 2 Verification Suite...");

  check("B2-1: PackageOptionType & quotationTierSchema enforce Deluxe/Premium/Luxury (+ legacy Ultra Deluxe)", () => {
    assert.deepEqual(Object.values(PackageOptionType).sort(), ["DELUXE", "LUXURY", "PREMIUM"]);
    assert.equal(upsertPackageOptionSchema.safeParse({ packageType: "DELUXE" }).success, true);
    assert.equal(upsertPackageOptionSchema.safeParse({ packageType: "PREMIUM" }).success, true);
    assert.equal(upsertPackageOptionSchema.safeParse({ packageType: "LUXURY" }).success, true);
    assert.equal(upsertPackageOptionSchema.safeParse({ packageType: "STANDARD" }).success, false);
    assert.equal(quotationTierSchema.safeParse("Ultra Deluxe").success, true);
    assert.equal(quotationTierSchema.safeParse("Standard").success, false);

    const schemaSrc = readRepoFile("prisma/schema.prisma");
    assert.match(schemaSrc, /@@unique\(\[quotationId, packageType\]\)/);
    assert.match(schemaSrc, /@@unique\(\[id, quotationId, agencyId\]\)/);
    assert.match(schemaSrc, /fields: \[packageOptionId, quotationId, agencyId\]/);
  });

  check("B2-2: /quotations/[id] redirect and studio Preview preserve ?quotationId=", () => {
    const redirectSrc = readRepoFile("src/app/(dashboard)/quotations/[id]/page.tsx");
    assert.match(redirectSrc, /\/trips\/\$\{quotation\.tripId\}\/quotation\?quotationId=\$\{encodeURIComponent\(quotation\.id\)\}/);

    const studioSrc = readRepoFile("src/app/(dashboard)/trips/[id]/quotation/page.tsx");
    assert.match(studioSrc, /\/trips\/\$\{tripId\}\/quotation\/preview\?quotationId=\$\{encodeURIComponent\(activeQuote\.id\)\}/);
  });

  check("B2-3: /quotations/new separates permission guard from hooks and both forms prevent horizontal overflow", () => {
    const newQuoteSrc = readRepoFile("src/app/(dashboard)/quotations/new/page.tsx");
    assert.match(newQuoteSrc, /function NewQuotationPageContent\(\)/);
    const guardIdx = newQuoteSrc.indexOf("<OwnerRestrictedCard");
    const contentDefIdx = newQuoteSrc.indexOf("function NewQuotationPageContent()");
    assert.ok(guardIdx !== -1 && contentDefIdx !== -1 && guardIdx < contentDefIdx);
    assert.match(newQuoteSrc, /return <NewQuotationPageContent \/>;/);
    assert.match(newQuoteSrc, /overflow-x-hidden/);

    const newBookingSrc = readRepoFile("src/app/(dashboard)/bookings/new/page.tsx");
    assert.match(newBookingSrc, /overflow-x-hidden/);
  });

  check("B2-4: Studio package options UI, snapshot lock, tripDivergence alert, and customer-safe comparison", () => {
    const studioSrc = readRepoFile("src/app/(dashboard)/trips/[id]/quotation/page.tsx");
    assert.match(studioSrc, /Package Options \(Max 3: Deluxe \/ Premium \/ Luxury\)/);
    assert.match(studioSrc, /quotationClient\.upsertPackageOption/);
    assert.match(studioSrc, /quotationClient\.deletePackageOption/);
    assert.match(studioSrc, /const isQuoteLocked = Boolean\(/);
    assert.match(studioSrc, /const isStudioEditLocked = isReadOnly \|\| isQuoteLocked;/);
    assert.match(studioSrc, /const tripDivergence = React\.useMemo\(/);
    assert.match(studioSrc, /Compare Proposals &amp; Versions/);
  });

  check("B2-5: Public quotation, PDF, and toStaffSafeQuotationDTO strip internal financials from packageOptions", () => {
    const redacted = toStaffSafeQuotationDTO({
      id: "q_1",
      finalAmount: 55000,
      subtotal: 45000,
      markupPercentage: 20,
      internalNotes: "Secret margin note",
      packageOptions: [
        {
          id: "opt_1",
          packageType: "DELUXE",
          title: "Deluxe Package",
          markupAmount: 8000,
          discountAmount: 1000,
          taxAmount: 2350,
          finalAmount: 49350,
          items: [
            {
              id: "item_1",
              name: "Taj Resort",
              costPrice: 40000,
              netRate: 10000,
              markupPercent: 20,
            },
          ],
        },
      ],
    }) as {
      id: string;
      finalAmount: number;
      markupPercentage?: number;
      internalNotes?: string;
      packageOptions: Array<{
        id: string;
        finalAmount: number;
        markupAmount?: number;
        items: Array<{
          name: string;
          costPrice?: number;
          netRate?: number;
          markupPercent?: number;
        }>;
      }>;
    };

    assert.equal(redacted.finalAmount, 55000);
    assert.equal(redacted.markupPercentage, undefined);
    assert.equal(redacted.internalNotes, undefined);
    assert.equal(redacted.packageOptions[0].finalAmount, 49350);
    assert.equal(redacted.packageOptions[0].markupAmount, undefined);
    assert.equal(redacted.packageOptions[0].items[0].name, "Taj Resort");
    assert.equal(redacted.packageOptions[0].items[0].costPrice, undefined);
    assert.equal(redacted.packageOptions[0].items[0].netRate, undefined);
    assert.equal(redacted.packageOptions[0].items[0].markupPercent, undefined);

    const quoteSvc = readRepoFile("src/lib/services/quotation-service.ts");
    const pubIdx = quoteSvc.indexOf("async getPublicQuotationByToken(");
    assert.ok(pubIdx !== -1);
    const pubSlice = quoteSvc.slice(pubIdx, pubIdx + 9500);
    assert.match(pubSlice, /packageOptions:/);
    assert.doesNotMatch(pubSlice, /markupPercentage:\s*Number/);
    assert.doesNotMatch(pubSlice, /internalNotes:\s*quotation\.internalNotes/);

    const pdfSvc = readRepoFile("src/lib/services/quotation-pdf-service.ts");
    assert.match(pdfSvc, /const effectiveFinalAmount = Number\(data\.finalAmount\);/);
    assert.match(pdfSvc, /PACKAGE OPTIONS/);
  });

  check("B2-6: Bookings Draft quick tab, Draft detail banner, and /bookings/new accepted-unbooked filter", () => {
    const bookingsListSrc = readRepoFile("src/app/(dashboard)/bookings/page.tsx");
    assert.match(bookingsListSrc, /label:\s*"Draft",\s*value:\s*BookingStatus\.DRAFT/);

    const bookingDetailSrc = readRepoFile("src/app/(dashboard)/bookings/[id]/page.tsx");
    assert.match(bookingDetailSrc, /Draft Booking — Confirmation Pending/);

    const newBookingSrc = readRepoFile("src/app/(dashboard)/bookings/new/page.tsx");
    assert.match(newBookingSrc, /q\.status === "ACCEPTED" && \(!q\.bookings \|\| q\.bookings\.length === 0\)/);
    assert.doesNotMatch(newBookingSrc, /router\.push\("\/subscription"\)/);
  });

  check("B2-7: Accepted-option booking conversion enforces isAccepted, tenant/quote match, FOR UPDATE, DRAFT, enquiryId", () => {
    assert.equal(acceptQuotationSchema.safeParse({ version: 1, packageOptionId: "opt_1" }).success, true);
    assert.equal(convertQuotationToBookingSchema.safeParse({ packageOptionId: "opt_1" }).success, true);

    const bookingSvc = readRepoFile("src/lib/services/booking-service.ts");
    const convIdx = bookingSvc.indexOf("async convertQuotationToBooking(");
    assert.ok(convIdx !== -1);
    const convSlice = bookingSvc.slice(convIdx, convIdx + 10000);
    assert.match(convSlice, /QuotationStatus\.ACCEPTED/);
    assert.match(convSlice, /Selected package option does not belong to this quotation\./);
    assert.match(convSlice, /Selected package option was not accepted by the customer\./);
    assert.match(convSlice, /FOR UPDATE/);
    assert.match(convSlice, /status:\s*BookingStatus\.DRAFT/);
    assert.match(convSlice, /packageOptionId,/);
    assert.match(convSlice, /enquiryId:\s*originatingEnquiry\?\.id \|\| null/);
  });

  check("B2-8: RateSheet active/date-range lookup and 403-safe trip hotel lookup fallback", () => {
    const rateSvc = readRepoFile("src/lib/services/rate-sheet-service.ts");
    assert.match(rateSvc, /status:\s*"ACTIVE"/);
    assert.match(rateSvc, /archivedAt:\s*null/);
    assert.match(rateSvc, /validFrom:\s*\{\s*lte:/);
    assert.match(rateSvc, /validTo:\s*\{\s*gte:/);

    const tripPageSrc = readRepoFile("src/app/(dashboard)/trips/[id]/page.tsx");
    assert.match(tripPageSrc, /err\?\.statusCode === 403/);
    assert.match(tripPageSrc, /Rate sheet auto-lookup requires Rate Sheets permission; enter rate manually\./);
  });

  check("B2-9: Quotation revision cloning and common markup/discount/tax recalculation across package options", () => {
    const quoteSvc = readRepoFile("src/lib/services/quotation-service.ts");
    assert.match(quoteSvc, /packageOptions:\s*\{\s*orderBy:/);
    const recalcIdx = quoteSvc.indexOf("async recalculateQuotationTotals(");
    const recalcSlice = quoteSvc.slice(recalcIdx, recalcIdx + 4000);
    assert.match(recalcSlice, /packageOptionId:\s*null/);
    assert.match(recalcSlice, /tx\.quotationPackageOption\.update|db\.quotationPackageOption\.update/);
    assert.match(quoteSvc, /Clone package options & their option-scoped items/);
  });

  check("B2-10: Studio page waits for authLoading/isAuthReady, fails closed on denied/failed auth, and hydrates ?quotationId=", () => {
    const studioSrc = readRepoFile("src/app/(dashboard)/trips/[id]/quotation/page.tsx");
    assert.match(studioSrc, /const isAuthReady = !authLoading && Boolean\(currentUser\?\.id\);/);
    assert.match(studioSrc, /if\s*\(authLoading\)\s*\{\s*return;\s*\}/);
    assert.match(studioSrc, /isAuthReady\s*&&\s*\(isAgencyOwner\s*\|\|\s*\(isAgencyStaff/);
    assert.match(studioSrc, /\[tripId,\s*queryQuotationId,\s*authLoading,\s*isAuthReady,\s*isAgencyOwner,\s*isAgencyStaff,\s*hasStaffPermission\]/);
    assert.match(studioSrc, /\[authLoading,\s*isAuthReady,\s*isAgencyOwner,\s*isAgencyStaff,\s*hasStaffPermission\]/);
    assert.match(studioSrc, /if\s*\(queryQuotationId\s*&&\s*list\.some\(\(q\)\s*=>\s*q\.id\s*===\s*queryQuotationId\)\)/);
  });

  console.log(`\nAll ${passed} Phase 2 Batch 2 checks passed.`);
}

run();
