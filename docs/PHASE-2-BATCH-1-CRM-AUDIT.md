# PHASE 2, BATCH 1 — YOUR TRAVEL DESK CRM WORKFLOW AUDIT

**Audit Date:** 2026-11-30  
**Scope:** Strictly Read-Only Audit & Implementation Plan (No source, test, schema, migration, DB, or Git state changes performed)  
**Verified Branch:** `new-phase-2`  
**Authoritative Baseline:** Current codebase (`src/`, `prisma/`) verified against `TRIPDESK_MASTER_CONTEXT_FINAL_V3.md` (`§276.53`–`§276.98`) and `docs/PHASE-2-SEMBARK-PRODUCT-AUDIT.md`  
**Benchmark Reference:** Sembark CRM workflows (used strictly for workflow simplicity and friction reduction; zero proprietary assets, zero extra pages, zero bloat)

---

## Section 1 — Executive Summary

### 1.1 Current CRM Health
Your Travel Desk's CRM core already has strong backend foundations built across CRM Passes A–D and Batch 0:
- **PostgreSQL-level concurrency and idempotency**: `enquiryService.convertEnquiryToTrip` acquires row-level `FOR UPDATE` locks (`src/lib/services/enquiry-service.ts:793`), customer deduplication uses lexicographically sorted advisory locks (`pg_advisory_xact_lock`, `src/lib/services/customer-service.ts:681-696`), and quick interaction logging enforces client idempotency keys (`enquiry-service.ts:2040-2060`).
- **Conversion integrity**: Creating or accepting quotations never prematurely converts an enquiry; `EnquiryStatus.CONVERTED` is triggered exclusively on confirmed bookings (`bookingService.createBooking` / `updateBooking`), and `CONVERTED` / `LOST` / `CANCELLED` stage rules are enforced server-side.
- **Urgency engine & Kanban drag-and-drop**: `classifyEnquiryUrgency()` (`src/lib/utils/crm-urgency.ts`) calculates `Asia/Kolkata` follow-up urgency (`OVERDUE`, `DUE_TODAY`, `UPCOMING`, `NO_NEXT_ACTION`) and 7-day true customer contact staleness, while `@dnd-kit/core` Kanban drag-and-drop works with optimistic rollback and structured `LOST` reason interception (`src/components/enquiries/enquiry-pipeline.tsx`).
- **Granular delegated RBAC**: Batch 0 eliminated remaining workspace owner-only locks and established server-side delegated permission enforcement with anti-escalation checks.

### 1.2 Main User-Facing Problems
1. **Cannot edit Enquiries after creation**: `PATCH /api/enquiries/[id]` and `updateEnquirySchema` already support editing nearly every field, yet `/enquiries/[id]` provides no Edit Enquiry modal/form — agents can only change status, priority, assignee, or internal notes.
2. **Broken New Enquiry intake ergonomics & duplicate warning**: `/enquiries/new` ignores `?customerId=` deep links from `/customers/[id]` (silently preselecting `customers[0]` instead), never displays the duplicate enquiry warning banner (`res.data.duplicates` vs API `{ hasDuplicate, duplicate }`), strands the customer dropdown when clearing search, and mismatches `MAP` / `Sedan` Select values.
3. **Follow-ups lack "My Follow-ups", break on 320px mobile, and drift from Dashboard counts**: `/follow-ups` has no `My Follow-ups` (`scope=my`) toggle, renders a 1,040px+ desktop `<Table>` with no mobile card view, breaks assignee dropdown keys/values for historical names (`id: undefined`), and filters assignees only by `assignedToUserId` (missing enquiries assigned by name via create/`PATCH`). Meanwhile Dashboard `TodaysFollowUpsCard` truncates overdue/dueToday lists at `take: 10` without indicating truncation and omits `enquiry: { archivedAt: null }`.
4. **Customer Edit modal silently omits fields & skips duplicate warnings**: `Edit Customer Details` on `/customers/[id]` defines `state` & `postalCode` in schema without inputs and omits `country` & `source` completely; `/customers` renders unused `cityFilter` state, mixes page counts with DB totals, and lacks mobile cards in Customer 360 sub-tabs.
5. **Security / Tenant / Continuity gaps & schema-vs-code drift**:
   - **Critical**: `POST /api/enquiries/[id]/stage` (`transitionStage`) connects client-supplied `convertedTripId` / `convertedQuotationId` without verifying `agencyId` ownership.
   - **Critical**: `LEAD_ASSIGNMENT` matrix intended assignment to be gated (`LEAD_ASSIGNMENT.REASSIGN`), yet `/api/enquiries/[id]/assign` checks `ENQUIRIES.UPDATE` (`true` by default) and `PATCH /api/enquiries/[id]` lets callers overwrite `assignedTo` directly without validation or audit.
   - **Critical**: `Booking.enquiryId` is **already present in `prisma/schema.prisma` and migrated in Production (`20261021120000_add_booking_enquiry_relation`)**, yet `BOOKING_SCALAR_SELECT` suppresses reading it while `convertQuotationToBooking` writes it and `createBooking` omits it.

### 1.3 Most Important Improvements (High Value, Minimal Change)
- Close the two security/tenancy gaps (`transitionStage` foreign FK check, `followUpId` parent-enquiry check, and `assign` / `ENQUIRY_DETAIL` / `CUSTOMER_DETAIL` / `BOOKING_DETAIL` permission alignment) plus reconcile `Booking.enquiryId` read/write consistency.
- Fix existing enquiry & customer intake/editing gaps in-place (`/enquiries/new` `?customerId=` + `duplicate` banner + defaults, `Edit Enquiry` modal on `/enquiries/[id]`, complete `Edit Customer` modal fields + duplicate warning on `/customers/[id]`) without adding any new pages.
- Upgrade `/follow-ups` (add `My Follow-ups`, mobile cards, assignee matching fix, `AgencyAuditLog` parity, IST date parsing) and fix Dashboard `take: 10` + `archivedAt: null` filtering.

---

## Section 2 — Existing Implementation Status Matrix

| Audit Area | Sub-Feature / Workflow | Classification | Verified Code Evidence |
| :--- | :--- | :--- | :--- |
| **A. Enquiries** | Enquiry Listing (`/enquiries`), Kanban Drag-and-Drop & `"My Enquiries"` (`scope=my`) | **IMPLEMENTED AND WORKING** *(with minor UI polish needed)* | `src/app/(dashboard)/enquiries/page.tsx`, `src/components/enquiries/enquiry-pipeline.tsx` (`@dnd-kit/core`), `src/lib/services/enquiry-service.ts:214-232`. URL search-debounce wipe & page-local KPI totals need small fixes. |
| **A. Enquiries** | Enquiry Editing UI + `PATCH /api/enquiries/[id]` | **PARTIALLY IMPLEMENTED** | Backend `PATCH /api/enquiries/[id]` (`route.ts:63-94`) & `updateEnquirySchema` (`enquiry-schema.ts:59-121`) work for fields, **but UI on `enquiries/[id]/page.tsx` has zero Edit Enquiry modal/form** (only priority & internalNotes). Service throws 500 instead of 404 and skips cross-field date check on partial updates. |
| **A. Enquiries** | `?customerId=` Customer Preselection on `/enquiries/new` | **MISSING** *(in `/enquiries/new`)* | `customers/[id]/page.tsx:616,864,1645` links to `/enquiries/new?customerId=...`, **but `enquiries/new/page.tsx` never imports `useSearchParams`** and auto-selects `customers[0]`. Backend `createEnquiry` validates `customerId` tenancy (`404`). |
| **A. Enquiries** | Duplicate Enquiry Check (`/api/enquiries/check-duplicate` & UI Banner) | **IMPLEMENTED BUT NEEDS FIX** | `GET /api/enquiries/check-duplicate` returns `{ hasDuplicate, duplicate }`, while `enquiries/new/page.tsx:321` reads `res.data.duplicates` (always `undefined`) and skips duplicate checks in `"new"` customer mode. Null-date active leads & concurrent `enquiryNumber` lock also need hardening. |
| **A. Enquiries** | Workflow Invariants (`QUOTATION_SENT`, no premature `CONVERTED`, `LOST` reason, `CANCELLED`) | **IMPLEMENTED BUT NEEDS FIX** | Conversion strictly requires `CONFIRMED` booking; `LOST` requires `lostReason`. However, `communicationService.notifyQuotationSent` (`QUOTATION_SENT` automation) has **0 callers**, `/enquiries/[id]` stage bar omits `FOLLOW_UP`/`CANCELLED`, and `enquiry-table.tsx` allows `Convert` on closed leads. |
| **B. Follow-ups** | Core Urgency & `Asia/Kolkata` Day Boundaries (`classifyEnquiryUrgency`) | **IMPLEMENTED AND WORKING** | `src/lib/utils/crm-urgency.ts`, `src/lib/utils/timezone.ts:16-40`, `follow-up-service.ts:87,222`. (`follow-ups-list.tsx` still uses UTC `toISOString()`, though unused on Dashboard; `/follow-ups` date filter parsing uses UTC `new Date("YYYY-MM-DD")`.) |
| **B. Follow-ups** | `"My Follow-ups"` Filter | **MISSING** | Neither `/follow-ups/page.tsx` nor `follow-up-service.ts` / `follow-up-schema.ts` has a `scope=my` / `mineOnly` toggle; consultant dropdown filters only by `assignedToUserId` (missing name-only `assignedTo` leads) and breaks on historical `id: undefined`. |
| **B. Follow-ups** | Dashboard `dueToday` / `overdue` (`take: 10`) & Count Accuracy | **IMPLEMENTED BUT NEEDS FIX** | `dashboard-service.ts:1357-1414` caps `dueToday` & `overdue` lists at `take: 10` with no `hasMore` indicator in `TodaysFollowUpsCard` and **omits `enquiry: { archivedAt: null }`** across 7 queries (`lines 541-565, 1357-1428`). |
| **B. Follow-ups** | Mobile Follow-ups Usability (`320px–480px`) | **IMPLEMENTED BUT NEEDS FIX** | `QuickLogModal` fits mobile widths (needs `pr-8` header & larger tap targets), **but `/follow-ups/page.tsx:970-1206` renders only a wide 7-column `<Table>` with no mobile card view** and crams 2-col modal inputs on 320px screens. |
| **B. Follow-ups** | Interaction Logging, `FOLLOW_UPS.logInteraction` & Audit Trails | **IMPLEMENTED BUT NEEDS FIX** | `POST /api/enquiries/[id]/interactions` logs `INTERACTION_LOGGED` + idempotency. However, `/api/follow-ups/**` (`create`, `complete`, `reschedule`, `cancel`, `delete`) emits **0 `AgencyAuditLog` rows**, `updateFollowUp` skips `nextFollowUpAt` recalculation, and `complete`/`interactions` omit chained `FOLLOW_UPS.CREATE`/`UPDATE` permission checks. |
| **C. Customers** | Customer Directory, Create, 360 Profile & Tenant Isolation | **IMPLEMENTED BUT NEEDS FIX** | Customer CRUD works cleanly with `pg_advisory_xact_lock` on intake. However: Edit modal misses `state`/`postalCode`/`country`/`source` & duplicate warnings; `cityFilter` is dead UI state; `/customers` KPIs sum 20-row pages & count cancelled/archived records; Customer 360 sub-tabs lack mobile cards; `/customers*` pages still run hooks after early permission return. |
| **D. Continuity** | Customer → Enquiry → Trip → Quotation → Confirmed Booking Flow | **IMPLEMENTED BUT NEEDS FIX** | Transactional `convertEnquiryToTrip`, public quote acceptance (`FOR UPDATE`), and `DRAFT -> CONFIRMED` booking conversion work. Gaps: `Booking.enquiryId` is migrated in schema/Production (`20261021120000`) yet excluded by `BOOKING_SCALAR_SELECT` & omitted in `createBooking` while written in `convertQuotationToBooking`; `createQuotationVersion` doesn't advance `Enquiry.convertedQuotationId`; `cancelBooking` runs outside `$transaction` with no `AgencyAuditLog`. |
| **D. Continuity** | Staging DB Migration Parity for `20261021120000_add_booking_enquiry_relation` & Backfill State | **NEEDS RUNTIME VERIFICATION** | Production verified `8/8` applied in `§276.97`; Staging / local DBs and historical backfill (`scripts/backfill-booking-enquiries.ts`) not queried in this read-only audit. |
| **F. Security & RBAC** | Cross-agency isolation & module permissions across CRM | **IMPLEMENTED BUT NEEDS FIX** | Core endpoints scope by `context.agencyId`. Critical exceptions: `transitionStage` (`convertedTripId`/`convertedQuotationId` unverified cross-tenant), `[id]/follow-ups/[followUpId]` ignores parent `[id]`, `/api/enquiries/[id]/assign` ignores `LEAD_ASSIGNMENT`, and `[id]` GET/PATCH routes check parent `ENQUIRIES`/`CUSTOMERS`/`BOOKINGS` keys while pages check `*_DETAIL`. |
| **G. CRM Tests** | Automated regression coverage across CRM | **IMPLEMENTED BUT NEEDS FIX** | 450 assertions in `test-crm-correctness.ts` + `test-phase3-correctness-closure.ts` + `test-phase2-batch0.ts`. Zero tests for `/api/customers/**` CRUD routes, Customer Edit fields, `cancelBooking` continuity, or UI-API `*_DETAIL` parity; `test-crm-correctness.ts` vs `test-phase3-correctness-closure.ts` contradict on `Booking.enquiryId`. |

---

## Section 3 — Verified Issue List

### P0 — Security, Data Integrity & Crash Risks

#### Issue P0-1: Cross-Tenant Foreign `Trip` / `Quotation` Linking in `POST /api/enquiries/[id]/stage`
- **Route / Page:** `POST /api/enquiries/[id]/stage`
- **File & Lines:** `src/lib/validation/enquiry-schema.ts:149-150`, `src/lib/services/enquiry-service.ts:1326-1327`
- **Existing Behavior:** `transitionStageSchema` accepts optional `convertedTripId` and `convertedQuotationId`, and `enquiryService.transitionStage()` blindly runs `updateData.convertedTrip = { connect: { id: data.convertedTripId } }` and `updateData.convertedQuotation = { connect: { id: data.convertedQuotationId } }`.
- **Problem:** Neither schema nor service verifies that the referenced `Trip` or `Quotation` belongs to `agencyId` (or is non-archived).
- **Reproducible Scenario:** Authenticated member of Agency A calls `POST /api/enquiries/<ownEnquiryId>/stage` with `{ status: "QUALIFIED", convertedTripId: "<AgencyB_TripId>" }`, then opens `/api/enquiries/<ownEnquiryId>` / `timeline` and reads Agency B's trip/booking summary metadata.
- **Business Impact:** Cross-tenant metadata disclosure across agencies.
- **Recommended Minimal Correction:** Inside `enquiryService.transitionStage()`, reject non-owned/archived `convertedTripId` and `convertedQuotationId` via `findFirst({ where: { id, agencyId, archivedAt: null } })` throwing `NotFoundError` (or strip `convertedTripId`/`convertedQuotationId` from external stage-transition input since `convertEnquiryToTrip` owns trip linkage).

#### Issue P0-2: `Booking.enquiryId` Schema-vs-Code Contradiction (`BOOKING_SCALAR_SELECT` Drift)
- **Route / Page:** `POST /api/bookings`, `POST /api/bookings/from-quotation`, `POST /api/quotations/[id]/booking`, `PATCH /api/bookings/[id]`, `/bookings/[id]`, `/enquiries/[id]`
- **File & Lines:** `prisma/schema.prisma:1194`, `prisma/migrations/20261021120000_add_booking_enquiry_relation/migration.sql:1-8`, `src/lib/services/booking-service.ts:135-172, 284-287, 448-453, 579-608, 882, 1230`
- **Existing Behavior:** `prisma/schema.prisma` defines `Booking.enquiryId`, and Production has `20261021120000_add_booking_enquiry_relation` applied (`§276.97`). However, `BOOKING_SCALAR_SELECT` (`booking-service.ts:138-172`) omits `enquiryId` with a stale comment (`"not yet migrated in physical database"`). `convertQuotationToBooking` (`:882`) writes `enquiryId`, `createBooking` (`:579-608`) omits writing `enquiryId`, and `getBooking`/`getBookings` always return `enquiryId: null`.
- **Problem:** (a) Against any unmigrated DB (e.g. an out-of-date Staging/local DB), `convertQuotationToBooking` throws Prisma `P2022`. (b) On Production (where the column *is* migrated), `createBooking` drops direct `enquiryId` persistence and `getBooking` always returns `enquiryId: null` to `updateBooking` (`:1230`), forcing fallback inference even when an explicit `enquiryId` existed!
- **Reproducible Scenario:** Create a direct `DRAFT` booking via `POST /api/bookings` on a trip with 2 enquiries passing `enquiryId: enq1`, then confirm via `PATCH /api/bookings/[id]` — `createBooking` failed to save `enquiryId`, `getBooking` returns `null`, and `updateBooking` flags ambiguity instead of converting `enq1`.
- **Business Impact:** Broken explicit enquiry-to-booking attribution on multi-enquiry trips, contradictory test suites, and potential `P2022` crash on unmigrated environments.
- **Recommended Minimal Correction:** Verify Staging DB migration `20261021120000` (via read-only `migrate status` before editing) and run `scripts/backfill-booking-enquiries.ts --execute` if unbackfilled; once Staging parity is confirmed alongside Production, add `enquiryId: true` to `BOOKING_SCALAR_SELECT`, persist `enquiryId` in `createBooking`, and read `Booking.enquiryId` in `enquiryService.getEnquiry` / `customerService.getCustomerDetails` (while keeping `test-crm-correctness.ts` aligned).

#### Issue P0-3: Duplicate Enquiry Banner Broken on `/enquiries/new` (`duplicates` vs `duplicate`) + Customer Mode Bypass
- **Route / Page:** `/enquiries/new`, `GET /api/enquiries/check-duplicate`
- **File & Lines:** `src/app/api/enquiries/check-duplicate/route.ts:32`, `src/lib/services/enquiry-service.ts:1220-1270`, `src/lib/api-client/enquiry-client.ts:306-323`, `src/app/(dashboard)/enquiries/new/page.tsx:305-322, 484-516`
- **Existing Behavior:** `GET /api/enquiries/check-duplicate` returns `{ success: true, data: { hasDuplicate: boolean, duplicate: Enquiry | null } }`. `enquiryClient.checkDuplicate` mistypes `{ duplicates: EnquiryWithRelations[]; matchCount: number }`, and `NewEnquiryPage` reads `res.data.duplicates || []` (`line 321`). Also `new` customer mode skips both `customerClient.checkDuplicate` and `enquiryClient.checkDuplicate`.
- **Problem:** `res.data.duplicates` is always `undefined`, completely disabling the duplicate warning banner in `Existing Customer` mode, and `Quick Add Customer` mode creates repeat enquiries for matched customers with zero duplicate warning. Furthermore, `checkDuplicateEnquiry` (`enquiry-service.ts:1242-1247`) misses existing open leads with `startDate/endDate: null` and throws 500 on malformed date query strings.
- **Reproducible Scenario:** Select an existing customer with an active "Goa" enquiry for Dec 10–15 and enter "Goa" Dec 10–15 on `/enquiries/new` — API returns `{ hasDuplicate: true, duplicate: {...} }`, UI renders zero warning banner.
- **Business Impact:** Duplicate enquiries for the same trip/customer go undetected across consultants.
- **Recommended Minimal Correction:** Keep the non-blocking warning banner (allow legitimate repeat enquiries). Align API (`duplicate` / `duplicates` array up to 5 overlapping active enquiries, handling `startDate: null` cleanly + Zod date validation), fix `enquiryClient.checkDuplicate` & `NewEnquiryPage` consumption, and trigger debounced `customerClient.checkDuplicate` when typing phone/email in `"new"` mode (offering 1-click switch to the matched customer).

#### Issue P0-4: Staff Assignment Permission Bypass (`LEAD_ASSIGNMENT` Matrix vs `ENQUIRIES.UPDATE` & `PATCH`)
- **Route / Page:** `POST /api/enquiries/[id]/assign`, `PATCH /api/enquiries/[id]`, `/enquiries`, `/enquiries/[id]`
- **File & Lines:** `src/lib/auth/permissions.ts:66, 81, 315, 643`, `src/app/api/enquiries/[id]/assign/route.ts:27-34`, `src/app/api/enquiries/[id]/route.ts:67-78`, `src/lib/validation/enquiry-schema.ts:83`, `src/lib/services/enquiry-service.ts:634, 1775`
- **Existing Behavior:** `ROLE_PERMISSION_MATRIX` specifies `LEAD_ASSIGNMENT` as `AGENCY_OWNER: ["VIEW", "REASSIGN", "MANAGE"]` and `AGENCY_STAFF: ["VIEW"]`, but `PAGE_PERMISSIONS_REGISTRY` omits a delegable reassign capability, `/api/enquiries/[id]/assign` checks `ENQUIRIES.UPDATE` (default `true` for staff), and `PATCH /api/enquiries/[id]` accepts `assignedTo` without checking reassignment permission or updating `assignedToUserId`. Also `getEnquiryAssignees` returns deactivated staff (`isActive: false` not filtered).
- **Problem:** Any staff member with basic `ENQUIRIES.update` can reassign another consultant's leads, bypass `/assign`'s optimistic lock & `LEAD_REASSIGNED` audit event via `PATCH`, and assign leads to deactivated users.
- **Reproducible Scenario:** Default staff (`ENQUIRIES.update: true`) calls `POST /api/enquiries/[id]/assign` or sends `{ assignedTo: "Other Agent" }` to `PATCH /api/enquiries/[id]`.
- **Business Impact:** Weakens lead-ownership isolation (`CRM Pass D`) and breaks `assignedTo` vs `assignedToUserId` sync.
- **Recommended Minimal Correction:** Add `"reassign"` to `ENQUIRIES.delegableActions` in `PAGE_PERMISSIONS_REGISTRY` (default `false`, delegable in `StaffPermissionsModal`) or register `LEAD_ASSIGNMENT`, enforce it on `POST /api/enquiries/[id]/assign` (and UI `AssignLeadModal` triggers), reject/strip direct `assignedTo` changes on `PATCH /api/enquiries/[id]` unless holding reassign (syncing `assignedToUserId` or routing via `/assign`), and filter `isActive: true, deactivatedAt: null` in `getEnquiryAssignees` & `reassignEnquiry`.

#### Issue P0-5: `PATCH` / `DELETE /api/enquiries/[id]/follow-ups/[followUpId]` Ignores Parent `enquiryId` & Never Updates `Enquiry.nextFollowUpAt`
- **Route / Page:** `PATCH` & `DELETE /api/enquiries/[id]/follow-ups/[followUpId]`
- **File & Lines:** `src/app/api/enquiries/[id]/follow-ups/[followUpId]/route.ts:22-61`, `src/lib/services/enquiry-service.ts:1030-1164`
- **Existing Behavior:** The route passes only `followUpId` (not `params.id`) to `enquiryService.updateFollowUp` / `deleteFollowUp`. Both methods fail to recalculate `Enquiry.nextFollowUpAt` after editing `scheduledAt`, completing, or archiving a follow-up.
- **Problem:** (a) Any `followUpId` in the agency can be mutated under an unrelated enquiry URL; (b) `Enquiry.nextFollowUpAt` becomes stale (causing wrong sorting in `nextFollowUpAt` table sorts and dashboard views). Also throws plain `Error` (HTTP 500 instead of 404).
- **Reproducible Scenario:** Complete or delete a follow-up via `/api/enquiries/[id]/follow-ups/[followUpId]` -> `Enquiry.nextFollowUpAt` still holds the completed task's old timestamp.
- **Business Impact:** Stale `nextFollowUpAt` sorting/data integrity and weak route-resource scoping.
- **Recommended Minimal Correction:** Verify `followUp.enquiryId === enquiryId` (throwing `NotFoundError`), reuse `syncEnquiryNextFollowUpAt()` inside `updateFollowUp` / `deleteFollowUp` / `logInteraction`, and emit `FOLLOW_UP_RESCHEDULED` / field-update `AgencyAuditLog` entries.

#### Issue P0-6: Concurrent `POST /api/enquiries` and `createBooking` Number / Quote Race Conditions
- **Route / Page:** `POST /api/enquiries`, `POST /api/bookings`
- **File & Lines:** `src/lib/services/enquiry-service.ts:140-170, 493-550`, `src/lib/services/booking-service.ts:178-208, 496-502`
- **Existing Behavior:** `generateNextEnquiryNumber` and `generateNextBookingNumber` read `findFirst({ orderBy: ... desc })` outside advisory locks, `createEnquiry` runs `enquiry.create` + initial `enquiryFollowUp.create` outside `$transaction`, and `createBooking` checks `quotationId` duplicate without `FOR UPDATE` on the quotation.
- **Problem:** Simultaneous requests generate the same `ENQ-YYYY-XXXXX` or `BK-YYYY-XXXXX` (colliding on `@@unique([agencyId, ...])` with `P2002`), or leave orphaned `Enquiry` without its initial follow-up.
- **Reproducible Scenario:** Two double-clicked `POST /api/enquiries` requests arrive concurrently.
- **Business Impact:** Intermittent `409 Conflict` / `500` errors on lead/booking creation under concurrent usage.
- **Recommended Minimal Correction:** Wrap `createEnquiry` (+ number generation + initial follow-up) in `prisma.$transaction` with `pg_advisory_xact_lock(hashtext('agency:' + agencyId + ':enquiry_seq'))`, and acquire `pg_advisory_xact_lock` + quotation `FOR UPDATE` in `createBooking`.

#### Issue P0-7: Dashboard Follow-up Queries Omit `enquiry: { archivedAt: null }` & Silent `take: 10` Truncation
- **Route / Page:** `/dashboard`, `GET /api/crm/dashboard`, `GET /api/dashboard/crm`, `GET /api/dashboard/summary`
- **File & Lines:** `src/lib/services/dashboard-service.ts:541-565, 1357-1428`, `src/components/dashboard/todays-follow-ups-card.tsx:89-101, 219-246`
- **Existing Behavior:** `dashboardService` queries `enquiryFollowUp` without `enquiry: { archivedAt: null }` and queries `leadsWithoutNextAction` / `uncontactedCount` without `archivedAt: null` on `followUps.none`. Meanwhile `getCRMAndFollowUpAnalytics()` truncates `dueToday` and `overdue` at `take: 10` (`lines 1365, 1386`) while displaying full `overdueCount` / `dueTodayCount` in tabs.
- **Problem:** Archived enquiries' pending follow-ups ghost into Dashboard cards and inflate counts vs `/follow-ups`, and users with 11+ overdue follow-ups see `"Overdue (18)"` while only 10 render with no indication that 8 are omitted. Clicking `"All CRM ->"` lands on `/follow-ups` defaulting to `scope="today"`, hiding overdue items.
- **Reproducible Scenario:** Archive an enquiry with a pending overdue follow-up -> Dashboard `Overdue` badge still counts & renders it while `/follow-ups` excludes it. Or have 15 overdue tasks -> Dashboard tab says `Overdue (15)`, list stops silently at 10.
- **Business Impact:** Consultants miss critical overdue follow-ups and distrust Dashboard vs Follow-ups telemetry.
- **Recommended Minimal Correction:** Add `enquiry: { archivedAt: null }` and `followUps: { none: { archivedAt: null, status: "PENDING" } }` across `dashboard-service.ts`; raise `take: 10` to `take: 25` (or `take: 50`) without unbounded loads; return/render `"Showing X of Y — View all"` linking directly to `/follow-ups?scope=overdue` / `?scope=today`.

#### Issue P0-8: Permission Check Mismatches (`*_DETAIL` vs Parent, Follow-Up Chained Actions, Early Hooks Return)
- **Route / Page:** `GET/PATCH /api/enquiries/[id]`, `GET /api/enquiries/[id]/timeline`, `GET/PATCH /api/customers/[id]`, `GET/PATCH /api/bookings/[id]`, `POST /api/bookings/[id]/cancel`, `POST /api/follow-ups/[id]/complete`, `POST /api/enquiries/[id]/interactions`, `GET /api/crm/dashboard`, `/customers*`, `/bookings*`
- **File & Lines:** `src/app/api/enquiries/[id]/route.ts:30,68`, `src/app/api/customers/[id]/route.ts:41,76`, `src/app/api/bookings/[id]/route.ts:35,73`, `src/app/api/bookings/[id]/cancel/route.ts:29`, `src/app/api/follow-ups/[id]/complete/route.ts:25-31`, `src/app/api/enquiries/[id]/interactions/route.ts:30-41`, `src/app/api/crm/dashboard/route.ts:19-39`, `src/app/(dashboard)/customers/{page,new,[id]}/page.tsx`, `src/app/(dashboard)/bookings/{page,new,[id]}/page.tsx`
- **Existing Behavior:** Detail pages check `CUSTOMER_DETAIL` / `ENQUIRY_DETAIL` / `BOOKING_DETAIL`, whereas `GET`/`PATCH` APIs check parent `CUSTOMERS` / `ENQUIRIES` / `BOOKINGS` (`DELETE` checks `*_DETAIL`). `complete` with `scheduleNext: true` doesn't check `FOLLOW_UPS.CREATE`, `interactions` with completion/scheduling doesn't check `FOLLOW_UPS.UPDATE`/`CREATE`, `crm/dashboard` doesn't check `FOLLOW_UPS.VIEW`, and `/customers*` + `/bookings*` still have pre-hook early returns if `isAgencyStaff` flips after mount.
- **Problem:** Delegated staff granted `*_DETAIL` without parent list permission (or denied `FOLLOW_UPS.CREATE` with `LOGINTERACTION: true`) hit 403 UI-API mismatches or bypass follow-up creation restrictions; unauthorized staff on `/customers*` or `/bookings*` risk React hook order errors.
- **Recommended Minimal Correction:** Allow `hasStaffPermission(DETAIL, action) || hasStaffPermission(PARENT, action)` (or align consistently per `PAGE_PERMISSIONS_REGISTRY`), enforce chained `FOLLOW_UPS` checks when `scheduleNext` / `completePendingFollowUpId` are supplied, gate `followUpSummary` in `/api/crm/dashboard` on `FOLLOW_UPS.VIEW`, and isolate `<OwnerRestrictedCard />` wrappers before hooks on `/customers*` and `/bookings*`.

#### Issue P0-9: Plain `Error` Throws Producing HTTP 500 Instead of `404`/`409`, Plus Non-Atomic `cancelBooking`
- **Route / Page:** Multiple enquiry/follow-up/customer/booking endpoints
- **File & Lines:** `enquiry-service.ts:597,605,764,1040,1140,1286`, `follow-up-service.ts:528,581,630`, `customer-service.ts:735-741`, `booking-service.ts:1452-1507`
- **Existing Behavior:** Missing entities, missing customer references, and cross-customer phone/email conflicts throw generic `new Error(...)` (mapped to `500 INTERNAL_ERROR` by `handleApiError`), and `bookingService.cancelBooking` runs `booking.update` + `invoice.update` outside `$transaction` with no `AgencyAuditLog`.
- **Recommended Minimal Correction:** Replace generic `Error` with `NotFoundError` (`404`) / `ConflictError` (`409`), and wrap `cancelBooking` in `$transaction` with `AgencyAuditLog` + `COMPLETED` status check.

---

### P1 — Core CRM Usability & Correctness Fixes

#### Issue P1-1: No Edit Enquiry UI on `/enquiries/[id]`
- **Route / Page:** `/enquiries/[id]`
- **File & Lines:** `src/app/(dashboard)/enquiries/[id]/page.tsx:529-562, 1168-1255`, `src/app/api/enquiries/[id]/route.ts:63-94`, `src/lib/validation/enquiry-schema.ts:59-121`
- **Existing Behavior:** Detail page only edits `priority` and `internalNotes`; all core fields (`title`, `destination`, `origin`, `startDate`, `endDate`, `adults`, `children`, `infants`, `budget`, `budgetType`, `hotelCategory`, `mealPlan`, `vehiclePreference`, `transportRequired`, `source`, `specialRequirements`, `notes`, `customerId`) are read-only. Also `updateEnquirySchema` only checks `endDate >= startDate` when both dates are sent in the same PATCH.
- **Problem:** Agents must delete/recreate an enquiry or leave stale requirements/dates/pax on the ticket whenever a client adjusts trip dates or group size.
- **Recommended Minimal Correction:** Add a clean **"Edit Enquiry"** `<Dialog>` button in the `/enquiries/[id]` header (visible when permitted to update) pre-filled with existing fields and posting via `enquiryClient.updateEnquiry` + silent `fetchEnquiry(true)`, plus enforce merged-date validation in `enquiryService.updateEnquiry` and support `lostExplanation` updates.

#### Issue P1-2: `/enquiries/new` Ignores `?customerId=`, Mismatches Selects & Breaks Clear-Search
- **Route / Page:** `/enquiries/new`
- **File & Lines:** `src/app/(dashboard)/enquiries/new/page.tsx:33, 145-167, 255-295, 782-810`
- **Existing Behavior:** `NewEnquiryPage` ignores `?customerId=` passed from `/customers/[id]` (lines 616, 864, 1645), silently selects `res.data[0].id` instead, abandons previous search results when clearing `customerSearch` (`line 279`), uses mismatched default values `"MAP"` / `"Sedan"`, and omits UI control for `notes`.
- **Problem:** Clicking `"New Enquiry"` from Customer 360 creates the lead under the wrong customer unless the agent manually re-searches! Invalid foreign `?customerId=` isn't handled with feedback, and meal/vehicle defaults appear blank in Select triggers.
- **Recommended Minimal Correction:** Read `searchParams.get("customerId")` inside `<Suspense>`, prefill (calling `customerClient.getCustomer(id)` if not in first 100 and showing a non-crashing toast if invalid/cross-agency), do NOT auto-select `res.data[0]` if no `?customerId=` was supplied (or only clear safely), reload default 100 on empty `customerSearch`, align `"MAP (Breakfast + Dinner)"` / `"Sedan (Dzire/Etios)"`, and add `notes` textarea.

#### Issue P1-3: Missing `"My Follow-ups"` Filter, Broken Assignee Keys, & IST Date Filtering on `/follow-ups`
- **Route / Page:** `/follow-ups`, `GET /api/follow-ups`, `GET /api/follow-ups/summary`
- **File & Lines:** `src/app/(dashboard)/follow-ups/page.tsx:139, 208-262, 335, 385, 435, 738, 832-878`, `src/lib/services/follow-up-service.ts:92-159, 227-299`, `src/lib/validation/follow-up-schema.ts:8-37`
- **Existing Behavior:**
  1. No `"All Follow-ups" | "My Follow-ups"` toggle (`scope=my` / `mineOnly`).
  2. Consultant `<SelectItem key={a.id} value={a.id}>` (`line 846`) breaks for historical name-only assignees (`id === undefined`), and `<SelectValue>` displays raw CUIDs/uppercase `"All"`.
  3. `followUpService` only matches `enquiry: { assignedToUserId }` (missing leads created/updated with `assignedTo` text name only).
  4. `follow-ups/page.tsx` computes `"today"`, `"this_week"`, `"this_month"` via UTC `.toISOString().split("T")[0]`, and `follow-up-service.ts` filters `startDate`/`endDate` using UTC `new Date("YYYY-MM-DD")` (`lte: 00:00Z` returns 0 rows when `startDate === endDate`), while `summary` omits `status=CANCELLED` from `"All Tasks"` total math and ignores `dateFilter` on overdue/today/upcoming.
- **Recommended Minimal Correction:** Add a segmented `"All Follow-ups"` / `"My Follow-ups"` toggle backed by server-enforced `context.dbUser.id` + name fallback (identical to `/enquiries` `?scope=my`), fix `<SelectItem>` value/display rendering (`user:<id>` / `name:<name>`), match both `assignedToUserId` and legacy `assignedTo` in `followUpService`, and parse `startDate`/`endDate` using `Asia/Kolkata` day boundaries (`getDayStartIST` / `getDayEndIST`).

#### Issue P1-4: `/follow-ups` Unusable on Mobile (`320px–480px`) & Missing Audit Logs
- **Route / Page:** `/follow-ups`, `POST /api/follow-ups/**`, `QuickLogModal`
- **File & Lines:** `src/app/(dashboard)/follow-ups/page.tsx:970-1206, 1284, 1333, 1367-1391, 1471, 1641, 1674`, `src/components/enquiries/quick-log-modal.tsx:216-230, 351, 434, 446-515`, `src/lib/services/follow-up-service.ts:356-651`
- **Existing Behavior:** `/follow-ups` renders only a wide 7-column `<Table>` (`1,040px+`) with `28px` (`h-7`) icon/action buttons, cramped `grid-cols-2` date/time rows inside modals, and `0` `AgencyAuditLog` writes on `followUpService` mutations (`create`, `complete`, `reschedule`, `cancel`). `rescheduleFollowUp` also re-opens `COMPLETED`/`CANCELLED` rows into `PENDING` silently.
- **Recommended Minimal Correction:** Add a compact `md:hidden` mobile card list on `/follow-ups` (mirroring `EnquiryTable`) with wrapping header/pagination (`40px–44px` tap targets) and `grid-cols-1 sm:grid-cols-2` modal grids; add `pr-8` header spacing in `QuickLogModal`; pass actor context from `/api/follow-ups/**` routes into `followUpService` so Enquiry Timeline reflects all `/follow-ups` actions cleanly; guard `reschedule` / `cancel` so only `PENDING` follow-ups on non-archived enquiries mutate.

#### Issue P1-5: Customer Edit Modal Missing `state`, `postalCode`, `country`, `source` & Live Duplicate Warning
- **Route / Page:** `/customers/[id]`
- **File & Lines:** `src/app/(dashboard)/customers/[id]/page.tsx:92-109, 176-226, 1434-1614`, `src/lib/validation/customer-schema.ts:186-191`, `src/lib/services/customer-service.ts:153-206, 595-635`
- **Existing Behavior:** `state` and `postalCode` are in Formik state/submit without inputs; `country` and `source` are absent completely; `updateCustomerSchema.country` misses `.or(z.literal(""))`; Edit modal runs no `checkDuplicate` warning (and `/api/customers/check-duplicate` has no `excludeId`).
- **Recommended Minimal Correction:** Render `state`, `postalCode`, `country`, and `source` inputs cleanly in the existing Edit Customer dialog, fix `updateCustomerSchema.country`, add optional `excludeCustomerId` to `check-duplicate`, and show a non-blocking duplicate warning on phone/email edit (plus set `isReadOnly(true)` on `403 READ_ONLY_ACCESS`).

#### Issue P1-6: `/enquiries` URL Search Race & Page-Local KPI Confusion + Detail Progression Gaps
- **Route / Page:** `/enquiries`, `/enquiries/[id]`
- **File & Lines:** `src/app/(dashboard)/enquiries/page.tsx:168-243, 435-481, 600-775`, `src/components/enquiries/enquiry-table.tsx:46, 82, 347-354`, `src/app/(dashboard)/enquiries/[id]/page.tsx:128, 350, 493-502, 928-932, 1758-1924`
- **Existing Behavior:**
  - `/enquiries` Effect 2 strips `?search=` on mount for 300ms and triggers double-fetches; secondary filters fail to reset `pipelinePage`; header badges compute `Active`/`Converted` over the current 20/50 row page next to server `total`.
  - `/enquiries/[id]` stage bar omits `FOLLOW_UP` (highlighting `-1` when status is `FOLLOW_UP` or `CANCELLED`), renders no `CANCELLED` banner, and contains dead `completeModalOpen` dialog code; `EnquiryTable` drops `onStatusChange` and leaves `Convert to Trip` enabled for `LOST`/`CANCELLED`.
- **Recommended Minimal Correction:** Guard URL sync with `hasHydratedUrlRef` + sync `debouncedSearch` on mount, reset `pipelinePage` on filter changes, fetch accurate agency/filtered stats via `enquiryService.getEnquiryStats`, include `FOLLOW_UP` + `CANCELLED` clarity on `/enquiries/[id]`, remove dead `completeModalOpen`, and guard `Convert to Trip` in `EnquiryTable`.

#### Issue P1-7: Quotation Status -> Enquiry Progression & Version Continuity Gaps
- **Route / Page:** `/trips/[id]/quotation`, `/q/[shareToken]`, `/enquiries/[id]`, `/customers/[id]`
- **File & Lines:** `src/lib/services/communication-service.ts:614-700`, `src/lib/services/quotation-service.ts:1002, 1732+`, `src/lib/services/customer-service.ts:396-405, 507, 541`
- **Existing Behavior:**
  - `communicationService.notifyQuotationSent` (which advances active enquiries to `QUOTATION_SENT`) has **0 callers**. Marking a quote `SENT` or sharing `/q/[shareToken]` does not transition `NEW`/`CONTACTED`/`QUALIFIED`/`FOLLOW_UP` -> `QUOTATION_SENT` automatically.
  - `createQuotationVersion` (`V2`, `V3`) does not point `Enquiry.convertedQuotationId` to the latest active version if `V1` populated it.
  - Customer 360 (`customer-service.ts:507`) labels even `DRAFT`/`CANCELLED` bookings as `"Booking ... Confirmed"` and includes `CANCELLED`/`DRAFT` amounts in `totalSpent`.
- **Recommended Minimal Correction:** Wire `QUOTATION_SENT` progression cleanly on `PATCH /api/quotations/[id]` (when transitioning `DRAFT -> SENT` on an unambiguous active non-converted enquiry) and keep `Enquiry.convertedQuotationId` updated to latest/accepted version; fix Customer 360 timeline labels & financial sums to reflect actual booking status cleanly.

---

### P2 — Focused UI/UX Refinements

#### Issue P2-1: Dead `cityFilter`, Mixed Page Counts & Mobile Cards on `/customers` & `/customers/[id]`
- **File & Lines:** `src/app/(dashboard)/customers/page.tsx:119, 146, 184, 189, 230-243, 291-331, 551-575`, `src/app/(dashboard)/customers/new/page.tsx:349`, `src/app/(dashboard)/customers/[id]/page.tsx:877, 1019, 1078, 1278`, `src/components/dashboard/recent-enquiries-table.tsx:147, 183-185`
- **Problem:** `/customers` tracks `cityFilter` with no input control, sums page-only counts vs global DB counts, omits email/source/archive on mobile cards; Customer 360 sub-tabs render unstacked horizontal `<Table>`s on `320px–480px`; `/customers/new` uses `grid-cols-2` for 4 geo inputs on 320px; `recent-enquiries-table` mobile card lacks `e.stopPropagation()` on inner button.
- **Recommended Minimal Correction:** Either bind a concise City filter or remove dead `cityFilter`; align Customer KPI labels/server counts; add responsive `md:hidden` compact cards for Customer 360 tabs & complete mobile card actions on `/customers`; change `/customers/new` geo grid to `grid-cols-1 sm:grid-cols-2 md:grid-cols-4`; add `e.stopPropagation()` in `recent-enquiries-table.tsx`.

#### Issue P2-2: Kanban Board Horizontal Footprint & Card Visual Density
- **File & Lines:** `src/components/enquiries/enquiry-pipeline.tsx:197-288, 353, 456-470, 579-647`
- **Problem:** Rendering all 9 stages simultaneously horizontally (~2,500px+ total width) with many badges per card creates horizontal scroll fatigue, and `SmartPointerSensor` + `SmartMouseSensor` double-listen while missing Archive action on card menu.
- **Recommended Minimal Correction:** Keep drag-and-drop and all 9 statuses intact, make terminal columns (`CONVERTED`, `LOST`, `CANCELLED`) collapsible or compact-grouped via a simple board toggle, streamline cards to top 4 scannable lines (Sembark-inspired: Customer, Destination + Travel/Pax/Budget, Assignee, Next Action pill), wire Archive menu item or remove dead `onArchive` prop, and deduplicate overlapping sensors safely.

---

## Section 4 — Database Relationship Analysis

### 4.1 Verified Existing Schema Relationships (`prisma/schema.prisma`)

```text
Customer (1) ──────< Enquiry (N)            [Enquiry.customerId -> Customer.id, onDelete: Restrict]
   │                     │
   │ (N)                 │ (nullable N:1) Enquiry.convertedTripId -> Trip.id (SetNull)
   │                     │ (nullable N:1) Enquiry.convertedQuotationId -> Quotation.id (SetNull)
   ▼                     ▼
Trip (1) ──────────< Quotation (N)          [Quotation.tripId -> Trip.id, non-unique]
   │                     │
   │                     │ Booking.quotationId -> Quotation.id (SetNull, non-unique)
   ▼                     ▼
Booking (N) ─────────> Enquiry?             [Booking.enquiryId -> Enquiry.id (SetNull), line 1194]
```

### 4.2 Direct Answers to Key Schema Investigations
1. **Does `Booking` have a direct `enquiryId`?**
   - **Yes in `prisma/schema.prisma` (`line 1194`) AND applied in Production Postgres (`§276.97`, migration `20261021120000_add_booking_enquiry_relation`, `8/8` applied).**
   - **Why the audit saw conflict:** `src/lib/services/booking-service.ts:135-172` (`BOOKING_SCALAR_SELECT`) STILL carries an outdated comment claiming `enquiryId` is *"defined in prisma/schema.prisma but not yet migrated in physical database"* and excludes it from every `Booking` select — even while `convertQuotationToBooking` (`line 882`) writes `enquiryId`! Meanwhile `createBooking` omits writing `enquiryId`, and `enquiryService` / `customerService` only resolve bookings via `convertedTrip.bookings`, ignoring `Booking.enquiryId`.
2. **Is the existing `Trip` relationship alone sufficient?**
   - For standard 1:1 enquiries (`1 Enquiry -> 1 Trip -> 1 Booking`), `Trip` suffices. **However, `Enquiry.convertedTripId` is 1:N (`1 Trip` can have multiple `Enquiry` rows or multiple `Booking` rows)**. Without reading/persisting `Booking.enquiryId`, a trip shared across 2 enquiries or direct `createBooking` with an explicit `enquiryId` loses deterministic booking-to-enquiry attribution, forcing `updateBooking` into `ENQUIRY_ATTRIBUTION_AMBIGUOUS`.
3. **Can an enquiry reliably identify its confirmed booking?**
   - Partially today via `convertedTrip.bookings` (filtered by non-cancelled/confirmed), which breaks if a Trip has multiple enquiries/bookings unless `Booking.enquiryId` is populated and queried. Reading `enquiry.bookings` (`Booking.enquiryId`) **with fallback** to unambiguous `convertedTrip.bookings` handles both historical backfilled rows and direct bookings reliably.
4. **Is `convertedQuotationId` genuinely unused or used?**
   - **`convertedQuotationId` DOES NOT exist on `Booking` — it exists on `Enquiry` (`prisma/schema.prisma:1464`).** It **IS actively used** by:
     - `quotationService.createQuotation` (`924-929`) and `generateQuotationFromTrip` (`1654-1659`) when `!enquiry.convertedQuotationId`
     - `bookingService.convertQuotationToBooking` (`826-845, 927`) & `updateBooking` (`1231-1260`) as attribution priority before `convertedTripId`
     - `enquiryService.getEnquiry` (`422`) and `enquiries/[id]/page.tsx` (`1106-1147`) to link the Quotation step in the Connected Sales Progression bar.
     - Gap: `createQuotationVersion` (`V2+`) never updates `convertedQuotationId`, leaving `/enquiries/[id]` pointing at `V1` unless updated cleanly.
5. **`originalQuotationId`:** Does not exist anywhere and is **not needed** (`Booking.quotationId` points directly to the exact immutable `Quotation` version row).

### 4.3 Explicit Schema Modification Determination
- **No Prisma schema changes, new models, or new columns are necessary.** All required relationships (`Booking.enquiryId`, `Booking.quotationId`, `Enquiry.convertedTripId`, `Enquiry.convertedQuotationId`, `Enquiry.assignedToUserId`) already exist in `prisma/schema.prisma` and in Production's applied migrations (`20261021120000_add_booking_enquiry_relation` + `20261026150000_add_agency_invitations_and_enquiry_assignment`).
- **Pre-implementation Verification Requirement (Before Removing `BOOKING_SCALAR_SELECT` Suppression):** Confirm `npx prisma migrate status` on Staging / any target environment has `20261021120000_add_booking_enquiry_relation` applied and assess running existing `scripts/backfill-booking-enquiries.ts --execute` (backfilling legacy rows where `booking.enquiryId IS NULL`) safely outside this read-only audit. If any non-Production environment intentionally remains unmigrated, keep fallback tolerance until migrated.

---

## Section 5 — UI/UX Improvement Recommendations (Existing Screens Only)

*(Sembark benchmark goal: reduce context loss and broken controls inside existing screens without adding a single new page, card bloat, or unused widget.)*

| Existing Page | Exact Problem | Minimal Proposed Change | User Problem Solved |
| :--- | :--- | :--- | :--- |
| `/enquiries/new` (`new/page.tsx`) | Ignores `?customerId=`, defaults to `customers[0]`, clears customer list wrongly on empty search, broken `duplicates` check (banner never renders), `MAP`/`Sedan` defaults mismatch SelectItems, `notes` missing. | Parse `?customerId=` via `useSearchParams` (`<Suspense>`), load via `getCustomer` if outside first 100, reload initial customers on clear search, fix `duplicate` banner + Quick-Add customer duplicate check, fix default values + `notes` field. | Stops wrong-customer enquiry creation from Customer 360 and prevents accidental duplicate leads/customers. |
| `/enquiries/[id]` (`[id]/page.tsx`) | No Edit Enquiry UI despite working `PATCH` endpoint; stage strip hides `FOLLOW_UP` & `CANCELLED`; redundant dead `completeModalOpen` dialog; `403` error treated as read-only subscription. | Add a compact **"Edit Enquiry"** modal (`Dialog`) in header for travel/pax/budget/preferences/customer; show `FOLLOW_UP` + clear `CANCELLED` banner; remove dead `completeModalOpen`; show real error message on RBAC `403`. | Agents no longer need to recreate leads when travelers adjust travel dates, headcount, or budget. |
| `/enquiries` (`page.tsx`, `enquiry-pipeline.tsx`, `enquiry-table.tsx`) | Mount URL sync wipes `?search=` & double-fetches; page KPIs sum 20/50 loaded items next to global total; filters forget `pipelinePage`; 9 columns wide (~2,500px+); card has ~15 badges; `EnquiryTable` has dead `onStatusChange` & unblocked Convert on `LOST`/`CANCELLED`. | Fix `hasHydratedUrlRef` + initial `debouncedSearch`; reset `pipelinePage`; use server `getEnquiryStats` for KPI pills; add collapsible/compact toggle for terminal columns (`Converted`/`Lost`/`Cancelled`); trim card to 4 essentials (Name, Destination+Dates/Pax/₹, Owner, Next Action); fix `EnquiryTable` actions. | Eliminates misleading numbers, search-bar URL flashes, and endless horizontal scrolling while keeping drag-and-drop fast. |
| `/follow-ups` (`follow-ups/page.tsx`) | Missing `My Follow-ups` (`scope=my`); broken historical `<SelectItem value={undefined}>` & raw CUID label; 1,040px+ desktop table unusable on `320px–480px` mobile; `28px` buttons & squished `grid-cols-2` modals; UTC date presets. | Add `"All Follow-ups"` / `"My Follow-ups"` segmented toggle; fix assignee option keys/labels; add compact `md:hidden` mobile cards with `Quick Log`, `Complete`, `Reschedule`; change modal grids to `grid-cols-1 sm:grid-cols-2`; compute date presets in `Asia/Kolkata`. | Consultants on phones (`320px–480px`) and laptop sales reps can filter their own callback queue and log calls without pinch-zooming. |
| `/dashboard` (`todays-follow-ups-card.tsx`) | Shows `"Overdue (18)"` while silently truncating at `10` rows; includes follow-ups of archived enquiries; `"All CRM ->"` opens Today tab instead of Overdue; `QuickLogModal` misses `initialFollowUpId`. | Exclude archived enquiries in backend counts/lists; raise `take` slightly (e.g. `25`) + show `"Showing X of Y — View all"` linking directly to `/follow-ups?scope=overdue` / `today`; pass `initialFollowUpId`. | Prevents consultants from missing overdue follow-ups #11+ and links clicks straight to the matching task. |
| `/customers/[id]` (`[id]/page.tsx`) & `/customers` (`page.tsx`) | Edit modal omits `state`, `postalCode`, `country`, `source` inputs & duplicate check; Customer 360 sub-tabs lack mobile cards; `/customers` has dead `cityFilter`, sums 20-row page counts, omits archive on mobile; pre-hook returns. | Add missing 4 fields + non-blocking duplicate warning in existing Edit modal; add responsive mobile cards in Customer 360 tabs & `/customers` list; remove/wire `cityFilter`; align KPI totals; isolate `<OwnerRestrictedCard />` wrappers cleanly. | Eliminates silent address/source data loss on edit and makes Customer 360 usable on mobile. |

---

## Section 6 — Batch 1 Implementation Roadmap

### Group 1 — P0: Correctness, Security & Data Integrity
1. **Enforce Tenancy on `transitionStage` & Route `followUpId` Scoping + Error Codes (`404`/`409`)**
   - *Files:* `src/lib/validation/enquiry-schema.ts`, `src/lib/services/enquiry-service.ts`, `src/app/api/enquiries/[id]/follow-ups/[followUpId]/route.ts`, `src/lib/services/follow-up-service.ts`, `src/lib/services/customer-service.ts`
   - *Behavior:* Reject cross-agency `convertedTripId` / `convertedQuotationId` and cross-enquiry `followUpId` mismatches with `404 NotFoundError`; replace generic `Error` throws with `NotFoundError` / `ConflictError`; guard `reschedule`/`cancel` to active `PENDING` tasks on non-archived enquiries.
   - *Regression Tests:* Cross-tenant `transitionStage` (`404`), foreign `followUpId` under different enquiry (`404`), cross-customer phone/email conflict (`409`).
2. **Enforce `ENQUIRIES.reassign` (`LEAD_ASSIGNMENT`), `*_DETAIL` vs Parent Permission Parity, Follow-Up Chained Permissions & Hook Wrappers**
   - *Files:* `src/lib/auth/permissions.ts`, `src/app/api/enquiries/[id]/{assign,route,timeline/route}.ts`, `src/app/api/enquiries/[id]/interactions/route.ts`, `src/app/api/follow-ups/[id]/complete/route.ts`, `src/app/api/crm/dashboard/route.ts`, `src/app/api/dashboard/crm/route.ts`, `src/app/api/customers/[id]/route.ts`, `src/app/api/bookings/[id]/{route,cancel/route}.ts`, `src/components/enquiries/assign-lead-modal.tsx`, `/customers*` & `/bookings*` pages
   - *Behavior:* Restrict lead reassignment (`reassignEnquiry` + `PATCH` `assignedTo`) via delegable permission + active-user filter; sync `*_DETAIL` / parent API checks; check `FOLLOW_UPS.CREATE`/`UPDATE` on chained interactions/completions; move `<OwnerRestrictedCard />` wrappers above hooks on `/customers*` and `/bookings*`.
   - *Regression Tests:* Unauthorized staff blocked (`403`) on `/assign`, `PATCH assignedTo`, `complete`+`scheduleNext` without `FOLLOW_UPS.CREATE`, `interactions` completion without `FOLLOW_UPS.UPDATE`, and deactivated target assignee rejection; `*_DETAIL` delegated staff succeeds (`200`).
3. **Booking Concurrency + Enquiry Atomic Numbering + Reconcile `Booking.enquiryId` & `cancelBooking`**
   - *Files:* `src/lib/services/enquiry-service.ts`, `src/lib/services/booking-service.ts`, `src/lib/services/customer-service.ts` *(after confirming Staging DB migration `20261021120000` parity)*
   - *Behavior:* Wrap `createEnquiry` + `enquiryNumber` + initial follow-up in `$transaction` with advisory lock; lock quotation/booking sequence in `createBooking`; wrap `cancelBooking` in `$transaction` with `AgencyAuditLog` + `COMPLETED` guard; align `BOOKING_SCALAR_SELECT` & `createBooking` `enquiryId` persistence/readback once DB parity confirmed.
   - *Regression Tests:* Concurrent `createEnquiry` & `createBooking` serialization, `cancelBooking` atomicity & enquiry non-reversion, multi-enquiry trip with explicit `Booking.enquiryId` conversion.
4. **Dashboard Follow-Up `archivedAt: null` Filtering & Truncation Visibility**
   - *Files:* `src/lib/services/dashboard-service.ts`, `src/components/dashboard/todays-follow-ups-card.tsx`, `src/app/(dashboard)/dashboard/page.tsx`
   - *Behavior:* Exclude archived enquiries (`enquiry: { archivedAt: null }`) and archived pending follow-ups (`archivedAt: null`) from Dashboard KPI/follow-up queries; raise `take` to `25`; render `"Showing X of Y — View all"` linking directly to `/follow-ups?scope=overdue` / `?scope=today`; pass `initialFollowUpId`.
   - *Regression Tests:* Archived enquiry excluded from Dashboard follow-up counts; `15` overdue tasks render count accurately + truncation signal.

### Group 2 — P1: Core CRM Usability (Sembark-Inspired Inside Existing Screens)
1. **`/enquiries/new` `?customerId=` Prefill, Working `duplicate` Warning Banner & Form Fixes**
   - *Files:* `src/app/(dashboard)/enquiries/new/page.tsx`, `src/lib/api-client/enquiry-client.ts`, `src/lib/services/enquiry-service.ts`, `src/lib/validation/enquiry-schema.ts`
   - *Behavior:* Honor `?customerId=` (including fallback lookup if beyond page 1), fix `duplicate` vs `duplicates` + Quick-Add customer dup check + null-date overlap check, fix clear-search reload, fix `"MAP (Breakfast + Dinner)"` / `"Sedan (Dzire/Etios)"` defaults, expose `notes`.
   - *Regression Tests:* `checkDuplicateEnquiry` shape & null-date overlap tests; malformed date validation (`400`); Customer 360 deep-link preselection & cross-agency rejection.
2. **Add Edit Enquiry Modal on `/enquiries/[id]` & Progression Bar Alignment**
   - *Files:* `src/app/(dashboard)/enquiries/[id]/page.tsx`, `src/lib/services/enquiry-service.ts`
   - *Behavior:* Dialog reusing `updateEnquirySchema` fields (`title`, `destination`, `origin`, `startDate`, `endDate`, pax, `budget`, `hotelCategory`, `mealPlan`, `vehiclePreference`, `transportRequired`, `source`, `specialRequirements`, `notes`, `customerId`), cross-field date merge check, `FOLLOW_UP` + `CANCELLED` clarity in stage strip, remove dead `completeModalOpen`.
   - *Regression Tests:* Partial `PATCH` with invalid merged `endDate < startDate` rejected (`400`); full edit preserves untouched fields & writes `AgencyAuditLog` diffs.
3. **`/follow-ups`: `"My Follow-ups"` Toggle, Mobile Cards, Consultant Matching, IST Dates & Audit Parity**
   - *Files:* `src/app/(dashboard)/follow-ups/page.tsx`, `src/components/enquiries/quick-log-modal.tsx`, `src/app/api/follow-ups/**`, `src/lib/services/follow-up-service.ts`, `src/lib/validation/follow-up-schema.ts`, `src/lib/api-client/follow-up-client.ts`
   - *Behavior:* Add server-authoritative `scope=my` (`My Follow-ups`); fix `<SelectItem>` `id: undefined` + consultant matching (`assignedToUserId` + legacy `assignedTo`); fix `Asia/Kolkata` date filter bounds; add compact `md:hidden` mobile cards + 1-col mobile modal grids + `40px+` touch targets; emit `AgencyAuditLog` & recalculate `Enquiry.nextFollowUpAt` consistently across `followUpService` and `enquiryService`.
   - *Regression Tests:* `scope=my` server enforcement (ignores spoofed params, matches legacy `assignedTo` name), IST `"today"` `startDate === endDate` returns full IST day, audit log + `nextFollowUpAt` sync on `complete`/`reschedule`/`cancel`/`update`/`delete`.
4. **Customer Edit Modal Completeness (`state`, `postalCode`, `country`, `source`) & Duplicate Check**
   - *Files:* `src/app/(dashboard)/customers/[id]/page.tsx`, `src/lib/validation/customer-schema.ts`, `src/app/api/customers/check-duplicate/route.ts`, `src/lib/services/customer-service.ts`, `src/lib/api-client/customer-client.ts`
   - *Behavior:* Expose missing 4 fields in Edit Customer modal, allow `""` on `updateCustomerSchema.country`, support `excludeCustomerId` in duplicate check without blocking save when user confirms legitimate edit.
   - *Regression Tests:* `PUT`/`PATCH /api/customers/[id]` full test suite covering missing field updates, `excludeCustomerId` duplicate check, cross-agency `404`, and Customer 360 status-accurate financial/timeline totals.
5. **Quotation `SENT` -> Enquiry `QUOTATION_SENT` Progression & Latest Version Tracking**
   - *Files:* `src/lib/services/quotation-service.ts`, `src/lib/services/customer-service.ts`
   - *Behavior:* Transition unambiguous active pre-quote enquiries to `QUOTATION_SENT` when quote moves to `SENT`, update `Enquiry.convertedQuotationId` when new quote versions (`V2+`) are created/accepted, and fix Customer 360 booking timeline label (`Draft` vs `Confirmed` vs `Cancelled`) & `totalSpent` filter.
   - *Regression Tests:* `SENT` quotation advances `QUALIFIED -> QUOTATION_SENT` (never `CONVERTED`); `createQuotationVersion` updates `convertedQuotationId`; Customer 360 excludes `CANCELLED` bookings from `totalSpent`.

### Group 3 — P2: Small UI Refinements
1. **`/enquiries` URL Debounce Sync, Pipeline Page Reset, Accurate Server Stats & Kanban Polish**
   - *Files:* `src/app/(dashboard)/enquiries/page.tsx`, `src/app/api/enquiries/route.ts` (or `/api/enquiries/stats`), `src/components/enquiries/enquiry-pipeline.tsx`, `src/components/enquiries/enquiry-table.tsx`
   - *Behavior:* Fix mount `?search=` wipe & double-fetch, reset `pipelinePage` on filter changes, show true filtered server counts instead of 20/50 page slices, optionally collapse terminal columns (`Converted`/`Lost`/`Cancelled`) in Kanban, tighten card density, wire `EnquiryTable` status/archive guards cleanly.
2. **Customers List & Customer 360 Mobile Refinements + Dashboard Card Fixes**
   - *Files:* `src/app/(dashboard)/customers/page.tsx`, `src/app/(dashboard)/customers/new/page.tsx`, `src/app/(dashboard)/customers/[id]/page.tsx`, `src/components/dashboard/recent-enquiries-table.tsx`
   - *Behavior:* Wire or remove dead `cityFilter`, align Customer list KPIs cleanly, add compact mobile cards on `/customers` & `/customers/[id]` sub-tabs, switch `/customers/new` geo row to `grid-cols-1 sm:grid-cols-2 md:grid-cols-4`, add `e.stopPropagation()` in `recent-enquiries-table.tsx`.

---

## Section 7 — Scope Exclusions (Do NOT Implement in Batch 1)

- **No new pages, routes, or sidebar navigation items.**
- **Do NOT re-expose `/activities*`, `/suppliers*`, or `/invoices*` UI** (`§276.98`).
- **Do NOT reintroduce paid plans, subscriptions, or usage quotas.**
- **Do NOT remove drag-and-drop Kanban functionality or manual stage-change menus.**
- **Do NOT auto-convert enquiries on Trip creation, Quotation creation/sharing, Quotation acceptance, or `DRAFT` Booking creation.**
- **Do NOT add non-CRM modules or feature bloat** (no Operations Movement Chart, no Quotation Studio overhaul, no Visa workflow, no Flight GDS API, no AI Email Inbox Reader, no VoIP click-to-call dialer, no Inbound Lead Webhook engine / Round-Robin auto-routing UI, no Referrals changes).
- **Do NOT block legitimate repeat enquiries or customers with strict uniqueness failures** — use non-blocking warnings for repeat trip enquiries.

---

## Section 8 — Testing Strategy

### 8.1 Automated Regression Suites Required
1. **Reconcile Existing Contradictory Test Assertions:**
   - Resolve the `Booking.enquiryId` assertion conflict between `prisma/test-crm-correctness.ts` (Categories 24–27 expecting `enquiryId` excluded) and `prisma/test-phase3-correctness-closure.ts:746-750` (expecting `enquiryId` returned) in line with Staging/Production migration parity (`20261021120000`).
2. **Expand `prisma/test-phase2-batch1-crm.ts` (or `test-crm-correctness.ts` + `test-phase1` / `test-phase3`):**
   - Route-level tests for `/api/customers` (`GET`, `POST`), `/api/customers/[id]` (`GET`, `PATCH`, `DELETE`), `/api/customers/check-duplicate` (including `excludeCustomerId`).
   - Route-level tests for `PATCH /api/enquiries/[id]` (partial-date validation, `404` on missing/cross-agency, preserving unrelated fields, `assignedTo` guard) & `POST /api/enquiries/[id]/stage` rejecting foreign `convertedTripId`/`convertedQuotationId` (`404`).
   - Follow-ups route/service tests: `scope=my` (`My Follow-ups`) with both `assignedToUserId` and legacy `assignedTo` name, IST `startDate === endDate`, `ARCHIVED` enquiry exclusion in `dashboardService`, chained `FOLLOW_UPS.CREATE`/`UPDATE` permission enforcement on `complete`/`interactions`, cross-enquiry `followUpId` mismatch (`404`), and `AgencyAuditLog` + `nextFollowUpAt` synchronization.
   - Continuity tests: Quotation `SENT -> QUOTATION_SENT` without `CONVERTED`, `createQuotationVersion` updating `convertedQuotationId`, `Booking` `DRAFT -> CONFIRMED -> CONVERTED`, and `cancelBooking` atomic transaction + `AgencyAuditLog` + non-reversion on partial/duplicate bookings.
3. **Mandatory Full Gate Verification Before Closing Batch 1:**
   - `npx tsx prisma/test-crm-correctness.ts`
   - `npx tsx prisma/test-crm-drag-drop.ts`
   - `npx tsx prisma/test-phase3-correctness-closure.ts`
   - `npx tsx prisma/test-phase1-security-financial-stabilization.ts`
   - `npx tsx prisma/test-staff-application-wide-authorization.ts`
   - `npx tsx prisma/test-phase2-batch0.ts`
   - `npx tsx prisma/test-free-saas-retirement.ts`
   - `npx tsx prisma/test-hidden-pages-guard.ts`
   - `npx tsc --noEmit`, ESLint baseline comparison (0 newly introduced errors/warnings), `git diff --check`, and `npm run build`.

### 8.2 Browser & Responsive Acceptance Scenarios (Desktop `1280px+`, Tablet `768px`, Mobile `320px–480px`)
- **Role coverage:** Test all flows under both `AGENCY_OWNER` and `AGENCY_STAFF` (restricted vs delegated CRM permissions).
- **Enquiry intake & edit:** Navigate `/customers/[id]` → click `"New Enquiry"` → verify `?customerId=` auto-selected; enter overlapping trip → verify duplicate banner renders cleanly without blocking submit; submit & confirm only 1 fetch + persisted `?search=` across reload; edit dates/pax/budget via `"Edit Enquiry"` modal on `/enquiries/[id]`.
- **Pipeline Drag & Drop:** Drag card across active stages, drop onto `LOST` (verify modal & reason saved), verify `CONVERTED` drop blocked cleanly; toggle terminal columns cleanly on tablet/desktop.
- **Follow-ups desktop & mobile (`375px` & `320px`):** Toggle `"My Follow-ups"`, test `Overdue`/`Today` date presets, complete + schedule next via `Quick Log`, verify zero horizontal overflow and `40px+` reachable buttons on mobile cards.
- **Customer 360 Edit & Continuity:** Edit `state`, `postalCode`, `country`, `source` in Customer Edit modal; trigger duplicate phone warning; follow `Customer → Enquiry → Trip → Quotation (SENT) → Accept (/q/[token]) → Booking (DRAFT → CONFIRMED)` verifying status transitions at every step and timeline completeness.

---

## Section 9 — Final Recommendation

Approve **Phase 2 Batch 1** strictly scoped to the verified **P0 + P1** items above (plus lightweight **P2** filter/mobile/KPI cleanups inside `/enquiries`, `/follow-ups`, and `/customers` only):
- **Zero schema changes** required — leverage existing `Booking.enquiryId` (`20261021120000`) cleanly after checking Staging migration parity.
- **Zero new pages or sidebar links** — solve every usability gap inside `/enquiries`, `/enquiries/new`, `/enquiries/[id]`, `/follow-ups`, `/customers/[id]`, `/customers`, and `TodaysFollowUpsCard`.
- **Two natural implementation waves inside Batch 1** (once approved):
  1. **Wave 1A (Security, Schema Parity & P0 Fixes):** Fix `transitionStage` cross-tenant FK guard, `followUpId` route check, `LEAD_ASSIGNMENT` / `*_DETAIL` permission parity, Dashboard `archivedAt` + `take` cap, booking/enquiry concurrency locks, and `Booking.enquiryId` / `cancelBooking` parity.
  2. **Wave 1B (Core CRM Usability):** Fix `/enquiries/new` (`?customerId=`, `duplicate` banner, defaults), add Edit Enquiry modal on `/enquiries/[id]`, add `My Follow-ups` + mobile cards + IST filters + audit logging on `/follow-ups`, complete Customer Edit modal fields + duplicate warning on `/customers/[id]`, and polish `/enquiries` URL sync + server KPIs.
