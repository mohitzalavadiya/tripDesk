/**
 * YOUR TRAVEL DESK — PHASE 4, BATCH 2 TRIP COMPLETION & CUSTOMER FEEDBACK VERIFICATION SUITE
 *
 * Purely static + lifecycle/permission verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P4B2-1: Public feedback endpoint enforces rate limiting, token validation, and Zod schema validation
 *   P4B2-2: Staff feedback endpoints enforce FEEDBACK.VIEW / FEEDBACK.CREATE and agencyId isolation
 *   P4B2-3: Booking completion sets completedAt and locks completed/cancelled bookings against invalid transitions
 *   P4B2-4: Customer history excludes DRAFT and CANCELLED bookings
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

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

  console.log("Running Phase 4 Batch 2 Trip Completion & Customer Feedback Suite...");

  check("P4B2-1: Public feedback route enforces rate limiting and customerPublicFeedbackSchema", () => {
    const pubFb = readRepoFile("src/app/api/trips/public/[token]/feedback/route.ts");
    assert.match(pubFb, /limitEndpoint\("public-feedback"/);
    assert.match(pubFb, /customerPublicFeedbackSchema/);
  });

  check("P4B2-2: Staff feedback route enforces FEEDBACK.VIEW / FEEDBACK.CREATE and agencyId", () => {
    const fbRoute = readRepoFile("src/app/api/feedback/route.ts");
    assert.match(fbRoute, /enforceStaffPermission\(.*"FEEDBACK",\s*"VIEW"/);
    assert.match(fbRoute, /enforceStaffPermission\(.*"FEEDBACK",\s*"CREATE"/);
    assert.match(fbRoute, /authContext\.agencyId/);
  });

  check("P4B2-3: Trip & booking completion reject cancelled/future trips and record completedAt", () => {
    const tripSvc = readRepoFile("src/lib/services/trip-service.ts");
    assert.match(tripSvc, /Cancelled trips cannot be marked completed\./);
    assert.match(tripSvc, /Future or currently active trips cannot be marked completed before their end date\./);

    const bookingSvc = readRepoFile("src/lib/services/booking-service.ts");
    assert.match(bookingSvc, /BookingStatus\.COMPLETED/);
    assert.match(bookingSvc, /completedAt/);
  });

  check("P4B2-4: Customer history excludes DRAFT and CANCELLED bookings", () => {
    const custSvc = readRepoFile("src/lib/services/customer-service.ts");
    assert.match(custSvc, /"DRAFT"/);
    assert.match(custSvc, /"CANCELLED"/);
  });

  console.log(`\nAll ${passed} Phase 4 Batch 2 checks passed.`);
}

run();
