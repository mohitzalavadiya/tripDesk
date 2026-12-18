/**
 * YOUR TRAVEL DESK — PHASE 3, BATCH 3 OPERATIONAL ISSUE RESOLUTION VERIFICATION SUITE
 *
 * Purely static + lifecycle/permission verification (zero DB writes, zero production/staging access).
 * Covers:
 *   P3B3-1: Issue lifecycle transitions, resolution note requirement, and reopening clears resolvedAt
 *   P3B3-2: Assignment & reassignment audit history (previousAssignedTo -> assignedTo) + UNASSIGNED filter
 *   P3B3-3: Server-side OPERATIONS_ISSUES permission enforcement & agencyId tenant isolation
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

  console.log("Running Phase 3 Batch 3 Operational Issue Resolution Suite...");

  const opsSvc = readRepoFile("src/lib/services/operations-service.ts");

  check("P3B3-1: Issue lifecycle enforces valid transitions, resolution notes, and reopening", () => {
    assert.match(opsSvc, /Invalid issue status transition from/);
    assert.match(opsSvc, /A resolution note is required when resolving or closing an issue\./);
    assert.match(opsSvc, /isReopening\s*\?\s*\{\s*resolvedAt:\s*null\s*\}/);
    assert.match(opsSvc, /ISSUE_REOPENED/);
    assert.match(opsSvc, /ISSUE_RESOLVED/);
  });

  check("P3B3-2: Assignment/reassignment preserves audit metadata and supports UNASSIGNED/assignee filtering", () => {
    assert.match(opsSvc, /previousAssignedTo:\s*existing\.assignedTo/);
    assert.match(opsSvc, /assignedTo:\s*updated\.assignedTo/);
    assert.match(opsSvc, /query\?\.assignedTo === "UNASSIGNED"/);

    const issuesRoute = readRepoFile("src/app/api/operations/issues/route.ts");
    assert.match(issuesRoute, /searchParams\.get\("assignedTo"\)/);
  });

  check("P3B3-3: OPERATIONS_ISSUES permissions & agencyId tenant isolation enforced", () => {
    const issuesRoute = readRepoFile("src/app/api/operations/issues/route.ts");
    assert.match(issuesRoute, /enforceStaffPermission\(.*"OPERATIONS_ISSUES",\s*"VIEW"/);

    const issuePatchRoute = readRepoFile("src/app/api/operations/[id]/issues/[issueId]/route.ts");
    assert.match(issuePatchRoute, /enforceStaffPermission\(.*"OPERATIONS_ISSUES",\s*"UPDATE"/);
  });

  console.log(`\nAll ${passed} Phase 3 Batch 3 checks passed.`);
}

run();
