import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function main() {
  console.log("Running Phase 8 P2-1 / P2-2 Regression Suite...");

  const financePath = path.resolve(process.cwd(), "src/app/(dashboard)/finance/page.tsx");
  const reportsPath = path.resolve(process.cwd(), "src/app/(dashboard)/reports/page.tsx");
  const dashboardPath = path.resolve(process.cwd(), "src/app/(dashboard)/dashboard/page.tsx");

  const financeSrc = fs.readFileSync(financePath, "utf8");
  const reportsSrc = fs.readFileSync(reportsPath, "utf8");
  const dashboardSrc = fs.readFileSync(dashboardPath, "utf8");

  // 1. Finance page waits for isLoading before permission check
  assert.match(financeSrc, /const\s*\{\s*isLoading,\s*isAgencyOwner,\s*isAgencyStaff,\s*hasStaffPermission\s*\}\s*=\s*useAuth\(\)/);
  assert.match(financeSrc, /if\s*\(isLoading\)/);
  assert.match(financeSrc, /hasStaffPermission\("FINANCE",\s*"view"\)/);
  assert.match(financeSrc, /<OwnerRestrictedCard/);
  console.log("  [PASS] P2-1/P2-2: FinanceDashboardPage gates on isLoading and FINANCE.view");

  // 2. Reports page waits for isLoading before permission check
  assert.match(reportsSrc, /const\s*\{\s*isLoading,\s*isAgencyOwner,\s*isAgencyStaff,\s*hasStaffPermission\s*\}\s*=\s*useAuth\(\)/);
  assert.match(reportsSrc, /if\s*\(isLoading\)/);
  assert.match(reportsSrc, /hasStaffPermission\("REPORTS",\s*"view"\)/);
  assert.match(reportsSrc, /<OwnerRestrictedCard/);
  console.log("  [PASS] P2-1/P2-2: ReportsPage gates on isLoading and REPORTS.view");

  // 3. Dashboard greeting uses Asia/Kolkata timezone (prevents UTC vs IST hydration mismatch #418)
  assert.doesNotMatch(dashboardSrc, /new Date\(\)\.getHours\(\)/);
  assert.match(dashboardSrc, /timeZone:\s*"Asia\/Kolkata",\s*hour:\s*"numeric"/);
  console.log("  [PASS] P2-2: Dashboard greeting uses Asia/Kolkata timezone consistently");

  console.log("\nAll 3 Phase 8 P2-1/P2-2 checks passed.");
}

main();
