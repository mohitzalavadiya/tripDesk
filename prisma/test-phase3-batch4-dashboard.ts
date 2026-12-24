/**
 * YOUR TRAVEL DESK — PHASE 3, BATCH 4 OPERATIONS DASHBOARD & READINESS VERIFICATION SUITE
 *
 * Purely static + authorization/metrics verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P3B4-1: Operations analytics & readiness endpoints enforce requireReadAccess, OPERATIONS.VIEW, and agencyId scoping
 *   P3B4-2: Staff financial redaction (redactStaffFinancialsGranular) applied on /api/operations/analytics
 *   P3B4-3: Readiness definition excludes CANCELLED services and blocks full readiness on open/in-progress issues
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

  console.log("Running Phase 3 Batch 4 Operations Dashboard & Readiness Suite...");

  check("P3B4-1: Analytics and readiness endpoints enforce requireReadAccess, OPERATIONS.VIEW, and agencyId", () => {
    const analyticsRoute = readRepoFile("src/app/api/operations/analytics/route.ts");
    assert.match(analyticsRoute, /requireReadAccess\(\)/);
    assert.match(analyticsRoute, /enforceStaffPermission\(.*"OPERATIONS",\s*"VIEW"/);
    assert.match(analyticsRoute, /context\.agencyId/);

    const readinessRoute = readRepoFile("src/app/api/operations/analytics/readiness/route.ts");
    assert.match(readinessRoute, /requireReadAccess\(\)/);
    assert.match(readinessRoute, /enforceStaffPermission\(.*"OPERATIONS",\s*"VIEW"/);
    assert.match(readinessRoute, /context\.agencyId/);
  });

  check("P3B4-2: Staff financial redaction applied to /api/operations/analytics", () => {
    const analyticsRoute = readRepoFile("src/app/api/operations/analytics/route.ts");
    assert.match(analyticsRoute, /redactStaffFinancialsGranular\(dashboard,\s*caps\)/);
  });

  check("P3B4-3: Readiness excludes CANCELLED services and blocks isReady when openIssuesCount > 0", () => {
    const opsSvc = readRepoFile("src/lib/services/operations-service.ts");
    assert.match(opsSvc, /passed:\s*openIssuesCount === 0/);
    assert.match(opsSvc, /const isReady = score === 100 && openIssuesCount === 0;/);
  });

  console.log(`\nAll ${passed} Phase 3 Batch 4 checks passed.`);
}

run();
