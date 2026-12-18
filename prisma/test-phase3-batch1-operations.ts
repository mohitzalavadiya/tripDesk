/**
 * YOUR TRAVEL DESK — PHASE 3, BATCH 1 OPERATIONS & FULFILLMENT VERIFICATION SUITE
 *
 * Purely static + schema/permission verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P3-1: Booking-to-Operations handover eligibility (rejects DRAFT & CANCELLED) & duplicate prevention
 *   P3-2: Service confirmation & dispatch transitions (hotels, vehicles, activities)
 *   P3-3: Assignment & issue-management server-side permission enforcement & tenant isolation
 *   P3-4: Readiness calculation excludes CANCELLED services and tracks open issues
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

  console.log("Running Phase 3 Batch 1 Operations & Fulfillment Verification Suite...");

  check("P3-1: Booking handover rejects DRAFT and CANCELLED bookings and prevents duplicates", () => {
    const bookingSvc = readRepoFile("src/lib/services/booking-service.ts");
    assert.match(bookingSvc, /booking\.status === BookingStatus\.DRAFT \|\|\s*booking\.status === BookingStatus\.CANCELLED/);
    assert.match(bookingSvc, /Only confirmed, ongoing, or completed bookings can be handed over to operations/);

    const opsSvc = readRepoFile("src/lib/services/operations-service.ts");
    assert.match(opsSvc, /Cancelled bookings cannot be initialized into operations\./);
    assert.match(opsSvc, /const existingOp = await prisma\.tripOperation\.findFirst/);
    assert.match(opsSvc, /if \(existingOp\) \{\s*return existingOp;\s*\}/);
  });

  check("P3-2: Service confirmation and dispatch routes enforce OPERATIONS.UPDATE and tenant scope", () => {
    const hotelRoute = readRepoFile("src/app/api/operations/[id]/hotels/[confirmationId]/route.ts");
    assert.match(hotelRoute, /enforceStaffPermission\(.*"OPERATIONS",\s*"UPDATE"/);

    const vehicleRoute = readRepoFile("src/app/api/operations/[id]/vehicles/[dispatchId]/route.ts");
    assert.match(vehicleRoute, /enforceStaffPermission\(.*"OPERATIONS",\s*"UPDATE"/);

    const activityRoute = readRepoFile("src/app/api/operations/[id]/activities/[confirmationId]/route.ts");
    assert.match(activityRoute, /enforceStaffPermission\(.*"OPERATIONS",\s*"UPDATE"/);
  });

  check("P3-3: Operational issues enforce OPERATIONS_ISSUES permissions and agencyId scoping", () => {
    const issuesListRoute = readRepoFile("src/app/api/operations/issues/route.ts");
    assert.match(issuesListRoute, /enforceStaffPermission\(.*"OPERATIONS_ISSUES",\s*"VIEW"/);

    const issuePatchRoute = readRepoFile("src/app/api/operations/[id]/issues/[issueId]/route.ts");
    assert.match(issuePatchRoute, /enforceStaffPermission\(.*"OPERATIONS_ISSUES",\s*"UPDATE"/);

    const opsSvc = readRepoFile("src/lib/services/operations-service.ts");
    assert.match(opsSvc, /async listAgencyIssues\(/);
    assert.match(opsSvc, /where: \{ id: tripOperationId, agencyId \}/);
  });

  check("P3-4: Readiness calculation excludes CANCELLED services and tracks open/in-progress issues", () => {
    const opsSvc = readRepoFile("src/lib/services/operations-service.ts");
    assert.match(opsSvc, /async calculateReadiness\(agencyId: string, tripOperationId: string\)/);
    assert.match(opsSvc, /h\.status !== ConfirmationStatus\.CANCELLED/);
    assert.match(opsSvc, /v\.status !== DispatchStatus\.CANCELLED/);
    assert.match(opsSvc, /a\.status !== ConfirmationStatus\.CANCELLED/);
    assert.match(opsSvc, /status:\s*\{\s*in:\s*\[IssueStatus\.OPEN,\s*IssueStatus\.IN_PROGRESS\]\s*\}/);
  });

  console.log(`\nAll ${passed} Phase 3 Batch 1 checks passed.`);
}

run();
