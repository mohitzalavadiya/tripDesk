/**
 * YOUR TRAVEL DESK — PHASE 4, BATCH 3 POST-TRIP CLOSURE, RETENTION & FOLLOW-THROUGH SUITE
 *
 * Purely static + unit verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P4B3-1: Post-trip closure finalize route enforces OPERATIONS.UPDATE and agencyId scoping
 *   P4B3-2: Repeat-customer evaluation requires COMPLETED trip or >= 2 confirmed bookings (excludes DRAFT/CANCELLED)
 *   P4B3-3: Follow-up & Feedback routes enforce server-side permissions and agencyId isolation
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

  console.log("Running Phase 4 Batch 3 Post-Trip Closure & Retention Suite...");

  check("P4B3-1: Closure finalize route enforces OPERATIONS.UPDATE and agencyId", () => {
    const finalizeRoute = readRepoFile("src/app/api/operations/[id]/closure/finalize/route.ts");
    assert.match(finalizeRoute, /requireWriteAccess\(\)/);
    assert.match(finalizeRoute, /context\.agencyId/);
  });

  check("P4B3-2: Repeat-customer evaluation excludes DRAFT/CANCELLED bookings and non-COMPLETED trips", () => {
    const custSvc = readRepoFile("src/lib/services/customer-service.ts");
    assert.match(custSvc, /evaluateRepeatCustomerStatus/);
    assert.match(custSvc, /t\.status === "COMPLETED"/);
    assert.match(custSvc, /"DRAFT"/);
    assert.match(custSvc, /"CANCELLED"/);
  });

  check("P4B3-3: Follow-up and Feedback routes enforce permissions and agencyId", () => {
    const fbRoute = readRepoFile("src/app/api/feedback/route.ts");
    assert.match(fbRoute, /enforceStaffPermission\(.*"FEEDBACK",\s*"VIEW"/);
    assert.match(fbRoute, /enforceStaffPermission\(.*"FEEDBACK",\s*"CREATE"/);

    const fuRoute = readRepoFile("src/app/api/follow-ups/route.ts");
    assert.match(fuRoute, /requireReadAccess\(\)/);
    assert.match(fuRoute, /requireWriteAccess\(\)/);
  });

  console.log(`\nAll ${passed} Phase 4 Batch 3 checks passed.`);
}

run();
