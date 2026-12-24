import assert from "node:assert/strict";
import { invoiceSequenceService } from "../src/lib/services/invoice-sequence-service";
import {
  formatInvoiceNumber,
  getIndianFinancialYear,
  validateInvoicePrefix,
} from "../src/lib/validation/invoice-prefix";

function createMockSequenceTx() {
  const agencies = new Map<string, { invoicePrefix: string | null }>();
  const sequences = new Map<string, { lastNumber: number }>();

  const tx: any = {
    agency: {
      findUnique: async ({ where }: any) => {
        return agencies.get(where.id) ?? { invoicePrefix: null };
      },
    },
    invoiceSequence: {
      upsert: async ({ where, create, update }: any) => {
        const key = `${where.agencyId_financialYear.agencyId}:${where.agencyId_financialYear.financialYear}`;
        const existing = sequences.get(key);
        if (!existing) {
          const rec = { lastNumber: create.lastNumber ?? 1 };
          sequences.set(key, rec);
          return { ...rec };
        }
        if (update.lastNumber?.increment) {
          existing.lastNumber += update.lastNumber.increment;
        }
        return { ...existing };
      },
    },
  };

  return { tx, agencies, sequences };
}

async function main() {
  // 1. Indian Financial Year boundary tests (Asia/Kolkata)
  assert.equal(getIndianFinancialYear(new Date("2026-03-31T18:29:59Z")), "25-26"); // 23:59:59 IST on 31 Mar 2026
  assert.equal(getIndianFinancialYear(new Date("2026-03-31T18:30:00Z")), "26-27"); // 00:00:00 IST on 1 Apr 2026
  assert.equal(getIndianFinancialYear(new Date("2027-03-31T12:00:00Z")), "26-27");
  assert.equal(getIndianFinancialYear(new Date("2027-04-01T00:00:00Z")), "27-28");

  // 2. Prefix validation
  assert.equal(validateInvoicePrefix(null).valid, true);
  assert.equal(validateInvoicePrefix("").valid, false);
  assert.equal(validateInvoicePrefix("   ").valid, false);
  assert.equal(validateInvoicePrefix("TRIPMAIN").valid, true);
  assert.equal(validateInvoicePrefix("  TRIPMAIN  ").normalized, "TRIPMAIN");
  assert.equal(validateInvoicePrefix("TRIP--26").valid, false);
  assert.equal(validateInvoicePrefix("TRIP-0001").valid, false);
  assert.equal(validateInvoicePrefix("A".repeat(21)).valid, false);

  // 3. Formatting beyond 9999
  assert.equal(formatInvoiceNumber(null, "26-27", 1), "INV-26-27-0001");
  assert.equal(formatInvoiceNumber("TRIPMAIN", "26-27", 10000), "TRIPMAIN-26-27-10000");

  // 4. FY sequence restart, prefix change without reset, multi-agency, concurrency
  const { tx, agencies } = createMockSequenceTx();
  const fy2627Date = new Date("2026-12-24T10:00:00Z");
  const fy2728Date = new Date("2027-04-01T10:00:00Z");

  // Agency A default INV in FY 26-27
  assert.equal(
    await invoiceSequenceService.getNextInvoiceNumber("agency-a", tx, fy2627Date),
    "INV-26-27-0001"
  );

  // Agency A sets base prefix TRIPMAIN -> sequence continues at 2 in FY 26-27
  agencies.set("agency-a", { invoicePrefix: "TRIPMAIN" });
  assert.equal(
    await invoiceSequenceService.getNextInvoiceNumber("agency-a", tx, fy2627Date),
    "TRIPMAIN-26-27-0002"
  );

  // Agency A rolls over to FY 27-28 -> restarts at 0001
  assert.equal(
    await invoiceSequenceService.getNextInvoiceNumber("agency-a", tx, fy2728Date),
    "TRIPMAIN-27-28-0001"
  );
  assert.equal(
    await invoiceSequenceService.getNextInvoiceNumber("agency-a", tx, fy2728Date),
    "TRIPMAIN-27-28-0002"
  );

  // Agency B independent sequence in FY 26-27
  assert.equal(
    await invoiceSequenceService.getNextInvoiceNumber("agency-b", tx, fy2627Date),
    "INV-26-27-0001"
  );

  // Concurrent calls for Agency A in FY 26-27
  const [c1, c2] = await Promise.all([
    invoiceSequenceService.getNextInvoiceNumber("agency-a", tx, fy2627Date),
    invoiceSequenceService.getNextInvoiceNumber("agency-a", tx, fy2627Date),
  ]);
  assert.notEqual(c1, c2);
  assert.deepEqual([c1, c2].sort(), ["TRIPMAIN-26-27-0003", "TRIPMAIN-26-27-0004"]);

  console.log("PASS: all FY-aware invoice prefix & sequence tests passed");
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
