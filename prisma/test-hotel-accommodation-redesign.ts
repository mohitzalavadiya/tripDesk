import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computeNightSellingTotal } from "../src/components/quotation/accommodation-builder";

function main() {
  console.log("Running Hotel Accommodation Selection Redesign Suite...");

  // 1. Night-wise pricing calculation (Room + AWEB + CWEB + CNB)
  const nightTotal = computeNightSellingTotal(
    {
      nightNumber: 1,
      dateLabel: "Night 1 · 18 Dec",
      pricingSource: "MANUAL",
      roomRate: 5000,
      awebRate: 1200,
      cwebRate: 800,
      cnbRate: 400,
      costPrice: 0,
      sellingPrice: 0,
    },
    2,
    1,
    1,
    1
  );
  assert.equal(nightTotal, 2 * 5000 + 1200 + 800 + 400);
  console.log("  [PASS] 1. Night-wise pricing calculation (Room + AWEB + CWEB + CNB)");

  // 2. Verify AccommodationBuilder features in source
  const builderPath = path.resolve(process.cwd(), "src/components/quotation/accommodation-builder.tsx");
  const builderSrc = fs.readFileSync(builderPath, "utf8");
  assert.match(builderSrc, /ACCOMMODATION_V2/);
  assert.match(builderSrc, /\/api\/hotels/);
  assert.match(builderSrc, /\/api\/trips\/\$\{tripId\}\/hotels/);
  assert.match(builderSrc, /\/api\/rate-sheets\/lookup/);
  assert.match(builderSrc, /sm:max-w-4xl/);
  assert.match(builderSrc, /assignedNightMap/);
  assert.match(builderSrc, /canViewMargins/);
  assert.match(builderSrc, /destinationId:\s*destId/);
  assert.match(builderSrc, /hotelDropdownOpen/);
  assert.match(builderSrc, /absolute z-50/);
  assert.match(builderSrc, /inventoryId:\s*selectedHotel\.id/);
  assert.match(builderSrc, /date:\s*checkIn/);
  assert.match(builderSrc, /roomType/);
  console.log("  [PASS] 2. AccommodationBuilder supports destination filtering, overlay dropdown, and RateSheet lookup params");

  // 3. Verify Quotation Studio no longer mounts AccommodationBuilder
  const studioPath = path.resolve(process.cwd(), "src/app/(dashboard)/trips/[id]/quotation/page.tsx");
  const studioSrc = fs.readFileSync(studioPath, "utf8");
  assert.doesNotMatch(studioSrc, /<AccommodationBuilder/);
  console.log("  [PASS] 3. Quotation Studio no longer renders AccommodationBuilder");

  // 4. Verify Trip Details Hotel tab mounts AccommodationBuilder
  const tripDetailsPath = path.resolve(process.cwd(), "src/app/(dashboard)/trips/[id]/page.tsx");
  const tripDetailsSrc = fs.readFileSync(tripDetailsPath, "utf8");
  assert.match(tripDetailsSrc, /<AccommodationBuilder/);
  console.log("  [PASS] 4. Trip Details Hotel tab integrates AccommodationBuilder");

  console.log("\nAll 4 Hotel Accommodation Redesign checks passed.");
}

main();
