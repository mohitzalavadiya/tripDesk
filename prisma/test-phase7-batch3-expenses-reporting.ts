/**
 * YOUR TRAVEL DESK — PHASE 7, BATCH 2 VERIFICATION & BATCH 3 EXPENSE/REPORTING SUITE
 *
 * Purely static + service-contract verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P7B2-A: Supplier payment recording uses FOR UPDATE row locking on supplier_payables & agencyId scoping
 *   P7B3-1: Expense routes enforce FINANCE.VIEW / FINANCE.CREATE and agencyId scoping
 *   P7B3-2: Financial reporting excludes DRAFT/CANCELLED bookings and CANCELLED supplier payables
 *   P7B3-3: Granular financial redaction preserves FINANCE.view, commercialMargins, and supplierDisbursements boundaries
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

  console.log("Running Phase 7 Batch 2/3 Verification Suite...");

  check("P7B2-A: recordSupplierPayment locks supplier_payables FOR UPDATE scoped by agencyId", () => {
    const finSvc = readRepoFile("src/lib/services/finance-service.ts");
    assert.match(finSvc, /async recordSupplierPayment\(/);
    assert.match(finSvc, /SELECT "id" FROM "supplier_payables" WHERE "id" = \$\{input\.payableId\} AND "agencyId" = \$\{agencyId\} FOR UPDATE/);
  });

  check("P7B3-1: Expense routes enforce FINANCE.VIEW / FINANCE.CREATE and agencyId", () => {
    const expRoute = readRepoFile("src/app/api/finance/expenses/route.ts");
    assert.match(expRoute, /enforceStaffPermission\(.*"FINANCE",\s*"VIEW"/);
    assert.match(expRoute, /enforceStaffPermission\(.*"FINANCE",\s*"CREATE"/);
    assert.match(expRoute, /context\.agencyId/);
  });

  check("P7B3-2: Financial reporting excludes DRAFT/CANCELLED bookings and CANCELLED payables", () => {
    const reportSvc = readRepoFile("src/lib/services/reporting-service.ts");
    assert.match(reportSvc, /b\.status !== BookingStatus\.CANCELLED && b\.status !== BookingStatus\.DRAFT/);
    assert.match(reportSvc, /SupplierPayableStatus\.CANCELLED/);
  });

  check("P7B3-3: /api/reports and /api/reports/export enforce granular financial redaction", () => {
    const exportRoute = readRepoFile("src/app/api/reports/export/route.ts");
    assert.match(exportRoute, /redactFinancials:\s*!caps\.allowMargins/);
    assert.match(exportRoute, /redactPayables:\s*!caps\.allowSupplierDisbursements/);
  });

  console.log(`\nAll ${passed} Phase 7 Batch 2/3 checks passed.`);
}

run();
