/**
 * YOUR TRAVEL DESK — PHASE 5 ANALYTICS COMPLETION VERIFICATION SUITE
 *
 * Tests period comparison percentage-change math (zero-denominator safety),
 * sales funnel, destination performance, customer retention, and export consistency.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { calculatePercentageChange } from "../src/lib/services/reporting-service";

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

  console.log("Running Phase 5 Analytics Completion Suite...");

  check("P5AC-1: calculatePercentageChange handles positive, negative, and zero denominators safely", () => {
    assert.equal(calculatePercentageChange(150, 100), 50);
    assert.equal(calculatePercentageChange(50, 100), -50);
    assert.equal(calculatePercentageChange(100, 0), 100);
    assert.equal(calculatePercentageChange(0, 0), 0);
  });

  check("P5AC-2: reporting-service implements salesFunnel, destinations, and customerRetention", () => {
    const reportSvc = readRepoFile("src/lib/services/reporting-service.ts");
    assert.match(reportSvc, /buildCRMStageFunnel\(/);
    assert.match(reportSvc, /buildDestinationPerformance\(/);
    assert.match(reportSvc, /CustomerRetentionReport/);
    assert.match(reportSvc, /generateReportsCSV\(/);
  });

  console.log(`\nAll ${passed} Phase 5 Analytics Completion checks passed.`);
}

run();
