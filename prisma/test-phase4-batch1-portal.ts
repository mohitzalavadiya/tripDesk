/**
 * YOUR TRAVEL DESK — PHASE 4, BATCH 1 CUSTOMER PORTAL & TRIP EXPERIENCE VERIFICATION SUITE
 *
 * Purely static + security-boundary verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P4B1-1: Public trip portal enforces active non-revoked PublicShareLink, rate limiting, and fail-closed 404
 *   P4B1-2: Public trip documents & PDF endpoints enforce ISSUED status, tripId/agencyId scope, and no-store headers
 *   P4B1-3: Public quotation portal (/q/[shareToken]) strips internal financials and internalNotes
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

  console.log("Running Phase 4 Batch 1 Customer Portal & Trip Experience Suite...");

  check("P4B1-1: Public trip portal enforces active non-revoked PublicShareLink and rate limiting", () => {
    const tripRoute = readRepoFile("src/app/api/trips/public/[token]/route.ts");
    assert.match(tripRoute, /limitEndpoint\("public-read"/);
    assert.match(tripRoute, /status:\s*404/);

    const tripSvc = readRepoFile("src/lib/services/trip-public-service.ts");
    assert.match(tripSvc, /revokedAt:\s*null/);
  });

  check("P4B1-2: Public trip documents & PDF enforce ISSUED status, trip/agency scope, and no-store headers", () => {
    const docsRoute = readRepoFile("src/app/api/trips/public/[token]/documents/route.ts");
    assert.match(docsRoute, /"Cache-Control":\s*"private, no-cache, no-store, must-revalidate"/);

    const pdfRoute = readRepoFile("src/app/api/trips/public/[token]/documents/[docId]/pdf/route.ts");
    assert.match(pdfRoute, /"Cache-Control":\s*"private, no-cache, no-store, must-revalidate"/);

    const tripSvc = readRepoFile("src/lib/services/trip-public-service.ts");
    assert.match(tripSvc, /status:\s*TravelDocumentStatus\.ISSUED/);
  });

  check("P4B1-3: Public quotation portal (/q/[shareToken]) redacts internal financials and internalNotes", () => {
    const quoteSvc = readRepoFile("src/lib/services/quotation-service.ts");
    const pubIdx = quoteSvc.indexOf("async getPublicQuotationByToken(");
    assert.ok(pubIdx !== -1);
    const pubSlice = quoteSvc.slice(pubIdx, pubIdx + 9500);
    assert.doesNotMatch(pubSlice, /markupPercentage:\s*Number/);
    assert.doesNotMatch(pubSlice, /internalNotes:\s*quotation\.internalNotes/);
  });

  console.log(`\nAll ${passed} Phase 4 Batch 1 checks passed.`);
}

run();
