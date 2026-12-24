/**
 * YOUR TRAVEL DESK — PHASE 6 UX CONSISTENCY, RESPONSIVENESS & ACCESSIBILITY SUITE
 *
 * Purely static + component-pattern verification (zero DB writes, zero production/staging access).
 * Covers Batches 1-4:
 *   P6B1: ConfirmDialog used instead of window.confirm / window.alert across dashboard
 *   P6B2: Responsive overflow-x-hidden on key form pages
 *   P6B3: Duplicate-submission protection & consistent currency formatting
 *   P6B4: Accessible dialog/button patterns and brand consistency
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

  console.log("Running Phase 6 UX Consistency, Responsiveness & Accessibility Suite...");

  check("P6B1: ConfirmDialog used instead of window.confirm/alert on enquiry & quotation flows", () => {
    const enqDetail = readRepoFile("src/app/(dashboard)/enquiries/[id]/page.tsx");
    assert.doesNotMatch(enqDetail, /window\.confirm|window\.alert/);
    assert.match(enqDetail, /ConfirmDialog/);

    const quoteStudio = readRepoFile("src/app/(dashboard)/trips/[id]/quotation/page.tsx");
    assert.doesNotMatch(quoteStudio, /window\.confirm|window\.alert/);
    assert.match(quoteStudio, /ConfirmDialog/);
  });

  check("P6B2: Responsive overflow-x-hidden applied on AppShell main and key form pages", () => {
    assert.match(readRepoFile("src/components/layout/app-shell.tsx"), /min-w-0 overflow-x-hidden/);
    assert.match(readRepoFile("src/app/(dashboard)/quotations/new/page.tsx"), /overflow-x-hidden/);
    assert.match(readRepoFile("src/app/(dashboard)/bookings/new/page.tsx"), /overflow-x-hidden/);
  });

  check("P6B3: Duplicate-submit protection & formatCurrency consistency", () => {
    const quoteStudio = readRepoFile("src/app/(dashboard)/trips/[id]/quotation/page.tsx");
    assert.match(quoteStudio, /loading=\{actionLoading\}/);
    assert.match(quoteStudio, /formatCurrency/);
  });

  check("P6B4: Accessible Dialog & ConfirmDialog components present", () => {
    const confirmDialog = readRepoFile("src/components/shared/confirm-dialog.tsx");
    assert.match(confirmDialog, /DialogTitle/);
    assert.match(confirmDialog, /DialogDescription/);
  });

  console.log(`\nAll ${passed} Phase 6 checks passed.`);
}

run();
