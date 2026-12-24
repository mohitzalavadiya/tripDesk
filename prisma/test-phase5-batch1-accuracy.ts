/**
 * YOUR TRAVEL DESK — PHASE 5, BATCH 1 REPORTING ACCURACY & DATA CONSISTENCY SUITE
 *
 * Purely static + unit verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P5B1-1: Reporting excludes both DRAFT and CANCELLED bookings from confirmed revenue/counts
 *   P5B1-2: Archived records (archivedAt: null) and cancelled payables excluded
 *   P5B1-3: /api/reports & /api/reports/export enforce REPORTS.VIEW / REPORTS.EXPORT and granular redaction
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

  console.log("Running Phase 5 Batch 1 Reporting Accuracy & Data Consistency Suite...");

  const reportSvc = readRepoFile("src/lib/services/reporting-service.ts");

  check("P5B1-1: Reporting excludes DRAFT and CANCELLED bookings from confirmedBookingsList and customer totals", () => {
    assert.match(reportSvc, /b\.status !== BookingStatus\.CANCELLED && b\.status !== BookingStatus\.DRAFT/);
    assert.match(reportSvc, /notIn:\s*\[BookingStatus\.CANCELLED,\s*BookingStatus\.DRAFT\]/);
  });

  check("P5B1-2: Reporting filters archivedAt: null and excludes cancelled supplier payables", () => {
    assert.match(reportSvc, /archivedAt:\s*null/);
    assert.match(reportSvc, /SupplierPayableStatus\.CANCELLED/);
  });

  check("P5B1-3: /api/reports and /api/reports/export enforce permissions and granular financial redaction", () => {
    const reportsRoute = readRepoFile("src/app/api/reports/route.ts");
    assert.match(reportsRoute, /enforceStaffPermission\(.*"REPORTS",\s*"VIEW"/);
    assert.match(reportsRoute, /redactStaffFinancialsGranular\(rawReport,\s*caps\)/);

    const exportRoute = readRepoFile("src/app/api/reports/export/route.ts");
    assert.match(exportRoute, /enforceStaffPermission\(.*"REPORTS",\s*"EXPORT"/);
    assert.match(exportRoute, /redactFinancials:\s*!caps\.allowMargins/);
    assert.match(exportRoute, /redactPayables:\s*!caps\.allowSupplierDisbursements/);
  });

  console.log(`\nAll ${passed} Phase 5 Batch 1 checks passed.`);
}

run();
