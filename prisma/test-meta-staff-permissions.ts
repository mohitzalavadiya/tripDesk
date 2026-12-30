import assert from "node:assert/strict";
import {
  DEFAULT_STAFF_PERMISSIONS,
  evaluateStaffPermission,
  PAGE_PERMISSIONS_REGISTRY,
} from "../src/lib/auth/permissions";
import { agencyNavigationConfig, filterAgencyNavItems } from "../src/lib/navigation";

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

  // 8. Sidebar navigation exposes Integrations gated by moduleKey: "INTEGRATIONS"
  const settingsSection = agencyNavigationConfig.find((s) => s.title === "SETTINGS");
  assert.ok(settingsSection, "SETTINGS nav section must exist");
  const integrationsNav = settingsSection.items.find((i) => i.moduleKey === "INTEGRATIONS");
  assert.ok(integrationsNav, "Integrations nav item must exist under SETTINGS");
  assert.equal(integrationsNav.href, "/settings?tab=integrations");

  // 9. Agency Owner always sees Integrations in SETTINGS section
  const ownerItems = filterAgencyNavItems(settingsSection.items, {
    isAgencyOwner: true,
    isAgencyStaff: false,
    hasStaffPermission: () => false,
  });
  assert.ok(ownerItems.some((i) => i.moduleKey === "INTEGRATIONS"));
  assert.ok(ownerItems.some((i) => i.moduleKey === "SETTINGS"));

  // 10. Staff WITH INTEGRATIONS.view sees Integrations in SETTINGS section
  const staffWithIntegrations = filterAgencyNavItems(settingsSection.items, {
    isAgencyOwner: false,
    isAgencyStaff: true,
    hasStaffPermission: (m, a) => m === "INTEGRATIONS" && a === "view",
  });
  assert.ok(staffWithIntegrations.some((i) => i.moduleKey === "INTEGRATIONS"));
  assert.ok(staffWithIntegrations.length >= 1);

  // 11. Staff WITHOUT INTEGRATIONS.view must NOT see Integrations in sidebar/mobile nav
  const staffWithoutIntegrations = filterAgencyNavItems(settingsSection.items, {
    isAgencyOwner: false,
    isAgencyStaff: true,
    hasStaffPermission: (m, a) => m === "SETTINGS" && a === "view",
  });
  assert.ok(!staffWithoutIntegrations.some((i) => i.moduleKey === "INTEGRATIONS"));
  // Parent SETTINGS items remain preserved when another Settings permission is granted
  assert.ok(staffWithoutIntegrations.some((i) => i.moduleKey === "SETTINGS"));
  assert.ok(staffWithoutIntegrations.some((i) => i.moduleKey === "SUPPORT_CHAT"));

  // 12. Staff with NO Settings permissions still does not see Integrations
  const staffNoSettings = filterAgencyNavItems(settingsSection.items, {
    isAgencyOwner: false,
    isAgencyStaff: true,
    hasStaffPermission: () => false,
  });
  assert.ok(!staffNoSettings.some((i) => i.moduleKey === "INTEGRATIONS"));

  console.log("META_STAFF_PERMISSION_TESTS: PASS (12/12 groups)");
}

run();
