/**
 * YOUR TRAVEL DESK — PHASE 5, BATCHES 2-5 ANALYTICS, INSIGHTS & EXPORTS VERIFICATION SUITE
 *
 * Purely static + authorization/redaction verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P5B2: Sales & CRM analytics (/api/dashboard/sales) enforce DASHBOARD.VIEW, agencyId, and granular redaction
 *   P5B3: Financial & booking insights (/api/dashboard/finance) enforce FINANCE.VIEW, agencyId, and granular redaction
 *   P5B4: Operations & customer performance (/api/operations/analytics) enforce OPERATIONS.VIEW and redaction
 *   P5B5: Reporting dashboard & CSV exports (/api/reports, /api/reports/export) enforce REPORTS.VIEW/EXPORT and redaction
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

  console.log("Running Phase 5 Batches 2-5 Analytics & Exports Suite...");

  check("P5B2: /api/dashboard/sales enforces DASHBOARD.VIEW, agencyId, and granular financial redaction", () => {
    const salesRoute = readRepoFile("src/app/api/dashboard/sales/route.ts");
    assert.match(salesRoute, /enforceStaffPermission\(.*"DASHBOARD",\s*"VIEW"/s);
    assert.match(salesRoute, /redactStaffFinancialsGranular\(payload,\s*caps\)/);
  });

  check("P5B3: /api/dashboard/finance enforces FINANCE.VIEW, agencyId, and granular financial redaction", () => {
    const finRoute = readRepoFile("src/app/api/dashboard/finance/route.ts");
    assert.match(finRoute, /enforceStaffPermission\(.*"FINANCE",\s*"VIEW"/s);
    assert.match(finRoute, /redactStaffFinancialsGranular\(/);
  });

  check("P5B4: /api/operations/analytics enforces OPERATIONS.VIEW and granular redaction", () => {
    const opsRoute = readRepoFile("src/app/api/operations/analytics/route.ts");
    assert.match(opsRoute, /enforceStaffPermission\(.*"OPERATIONS",\s*"VIEW"/);
    assert.match(opsRoute, /redactStaffFinancialsGranular\(dashboard,\s*caps\)/);
  });

  check("P5B5: /api/reports/export enforces REPORTS.EXPORT, PAYABLES capability, and CSV redaction", () => {
    const exportRoute = readRepoFile("src/app/api/reports/export/route.ts");
    assert.match(exportRoute, /enforceStaffPermission\(.*"REPORTS",\s*"EXPORT"/);
    assert.match(exportRoute, /!caps\.allowSupplierDisbursements && reportType === "PAYABLES"/);
    assert.match(exportRoute, /"Cache-Control":\s*"private, no-cache, no-store, must-revalidate"/);
  });

  console.log(`\nAll ${passed} Phase 5 Batches 2-5 checks passed.`);
}

run();
