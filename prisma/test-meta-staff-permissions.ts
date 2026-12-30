import assert from "node:assert/strict";
import {
  DEFAULT_STAFF_PERMISSIONS,
  evaluateStaffPermission,
  PAGE_PERMISSIONS_REGISTRY,
} from "../src/lib/auth/permissions";
import { adminNavigationConfig, agencyNavigationConfig } from "../src/lib/navigation";

function run() {
  // 1. INTEGRATIONS is registered under Settings & Admin with strict least-privilege defaults
  const integrationsConfig = PAGE_PERMISSIONS_REGISTRY.find(
    (entry) => entry.moduleKey === "INTEGRATIONS"
  );
  assert.ok(integrationsConfig, "INTEGRATIONS must exist in PAGE_PERMISSIONS_REGISTRY");
  assert.equal(integrationsConfig.category, "Settings & Admin");
  assert.equal(integrationsConfig.route, "/settings?tab=integrations");
  assert.equal(integrationsConfig.isOwnerOnly, false);
  assert.deepEqual(integrationsConfig.delegableActions, ["view", "update", "delete"]);
  assert.deepEqual(integrationsConfig.defaultPermissions, {
    view: false,
    create: false,
    update: false,
    delete: false,
  });

  // 2. Default staff permissions strictly deny INTEGRATIONS (backward-compatible)
  assert.equal(DEFAULT_STAFF_PERMISSIONS.INTEGRATIONS?.view, false);
  assert.equal(DEFAULT_STAFF_PERMISSIONS.INTEGRATIONS?.update, false);
  assert.equal(DEFAULT_STAFF_PERMISSIONS.INTEGRATIONS?.delete, false);

  // 3. AGENCY_OWNER always retains full access
  assert.equal(evaluateStaffPermission("AGENCY_OWNER", null, "INTEGRATIONS", "view"), true);
  assert.equal(evaluateStaffPermission("AGENCY_OWNER", null, "INTEGRATIONS", "update"), true);
  assert.equal(evaluateStaffPermission("AGENCY_OWNER", null, "INTEGRATIONS", "delete"), true);

  // 4. Unauthorized AGENCY_STAFF is denied every action
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", null, "INTEGRATIONS", "view"), false);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", null, "INTEGRATIONS", "update"), false);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", null, "INTEGRATIONS", "delete"), false);

  // 5. View-only staff cannot connect/select pages/forms or disconnect
  const viewOnly = { INTEGRATIONS: { view: true, create: false, update: false, delete: false } };
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", viewOnly, "INTEGRATIONS", "view"), true);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", viewOnly, "INTEGRATIONS", "update"), false);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", viewOnly, "INTEGRATIONS", "delete"), false);

  // 6. View + Update staff can connect/manage Pages & Forms, cannot disconnect
  const manageOnly = { INTEGRATIONS: { view: true, create: false, update: true, delete: false } };
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", manageOnly, "INTEGRATIONS", "view"), true);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", manageOnly, "INTEGRATIONS", "update"), true);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", manageOnly, "INTEGRATIONS", "delete"), false);

  // 7. Full delegated staff can view, manage, and disconnect — without gaining SETTINGS/TEAM access
  const fullMeta = { INTEGRATIONS: { view: true, create: false, update: true, delete: true } };
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", fullMeta, "INTEGRATIONS", "view"), true);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", fullMeta, "INTEGRATIONS", "update"), true);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", fullMeta, "INTEGRATIONS", "delete"), true);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", fullMeta, "SETTINGS", "view"), false);
  assert.equal(evaluateStaffPermission("AGENCY_STAFF", fullMeta, "TEAM", "view"), false);

  // 8. Integrations must NEVER appear in sidebar or mobile navigation for ANY role
  const allAgencyNavItems = agencyNavigationConfig.flatMap((s) => s.items);
  const allAdminNavItems = adminNavigationConfig.flatMap((s) => s.items);
  assert.ok(
    !allAgencyNavItems.some((i) => i.moduleKey === "INTEGRATIONS" || i.href.includes("tab=integrations")),
    "Integrations must not appear in agency navigation"
  );
  assert.ok(
    !allAdminNavItems.some((i) => i.moduleKey === "INTEGRATIONS" || i.href.includes("tab=integrations")),
    "Integrations must not appear in admin navigation"
  );

  // 9. Existing SETTINGS navigation items remain intact
  const settingsSection = agencyNavigationConfig.find((s) => s.title === "SETTINGS");
  assert.ok(settingsSection, "SETTINGS nav section must exist");
  assert.ok(settingsSection.items.some((i) => i.moduleKey === "SETTINGS"));
  assert.ok(settingsSection.items.some((i) => i.moduleKey === "SUPPORT_CHAT"));

  console.log("META_STAFF_PERMISSION_TESTS: PASS (9/9 groups)");
}

run();
