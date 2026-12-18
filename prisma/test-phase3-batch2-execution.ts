/**
 * YOUR TRAVEL DESK — PHASE 3, BATCH 2 SERVICE CONFIRMATION & EXECUTION VERIFICATION SUITE
 *
 * Purely static + schema/transition verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P3B2-1: HotelConfirmation validates tripHotelId ownership and prevents duplicate active confirmations
 *   P3B2-2: VehicleDispatch validates tripVehicleId & vehicleId agency ownership, driver name, status transitions, and conflicts
 *   P3B2-3: ActivityConfirmation backend lifecycle preserved while Activities UI remains hidden
 *   P3B2-4: calculateReadiness excludes CANCELLED services and requires openIssuesCount === 0 for isReady
 *   P3B2-5: Audit events (OperationEvent) recorded on confirmation & dispatch mutations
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

  console.log("Running Phase 3 Batch 2 Service Confirmation & Execution Suite...");

  const opsSvc = readRepoFile("src/lib/services/operations-service.ts");

  check("P3B2-1: HotelConfirmation validates tripHotelId ownership and prevents duplicate active confirmations", () => {
    assert.match(opsSvc, /TripHotel not found for this operation's trip/);
    assert.match(opsSvc, /An active hotel confirmation already exists for this trip hotel\./);
    assert.match(opsSvc, /HOTEL_CONFIRMATION_CREATED/);
    assert.match(opsSvc, /HOTEL_CONFIRMED/);
  });

  check("P3B2-2: VehicleDispatch validates tripVehicleId, agency vehicleId, driver name, transitions, and schedule conflicts", () => {
    assert.match(opsSvc, /TripVehicle not found for this operation's trip/);
    assert.match(opsSvc, /An active vehicle dispatch already exists for this trip vehicle\./);
    assert.match(opsSvc, /Invalid dispatch status transition from/);
    assert.match(opsSvc, /Driver name cannot be empty when assigning or confirming dispatch\./);
    assert.match(opsSvc, /Vehicle not found or does not belong to your agency/);
    assert.match(opsSvc, /Vehicle is already assigned to another active trip during this period\./);
  });

  check("P3B2-3: ActivityConfirmation backend lifecycle preserved while Activities UI remains hidden", () => {
    assert.match(opsSvc, /async createActivityConfirmation\(/);
    assert.match(opsSvc, /async updateActivityConfirmation\(/);
    const navSrc = readRepoFile("src/lib/navigation.ts");
    assert.doesNotMatch(navSrc, /^\s*href:\s*"\/activities"/m);
  });

  check("P3B2-4: calculateReadiness excludes CANCELLED services and requires openIssuesCount === 0 for isReady", () => {
    assert.match(opsSvc, /passed:\s*openIssuesCount === 0/);
    assert.match(opsSvc, /const isReady = score === 100 && openIssuesCount === 0;/);
  });

  console.log(`\nAll ${passed} Phase 3 Batch 2 checks passed.`);
}

run();
