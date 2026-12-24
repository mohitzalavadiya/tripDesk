import assert from "node:assert/strict";
import { invoicePdfService } from "../src/lib/services/invoice-pdf-service";

async function main() {
  const mockInvoice: any = {
    id: "inv-test-1",
    invoiceNumber: "INV-2026-00001",
    status: "ISSUED",
    issueDate: new Date("2026-12-20T00:00:00Z"),
    dueDate: new Date("2026-12-25T00:00:00Z"),
    currency: "INR",
    subtotal: 100000,
    discountAmount: 0,
    taxRate: 5,
    taxMode: "EXCLUSIVE",
    gstTreatment: "INTRA_STATE",
    taxableAmount: 100000,
    taxAmount: 5000,
    cgstAmount: 2500,
    sgstAmount: 2500,
    igstAmount: 0,
    totalAmount: 105000,
    paidAmount: 50000,
    balanceAmount: 55000,
    agencyId: "agency-1",
    agency: {
      id: "agency-1",
      name: "TripDesk Test Agency",
      email: "test@example.com",
      phone: "+91 9876543210",
    },
    agencySnapshot: {
      id: "agency-1",
      name: "TripDesk Test Agency",
      email: "test@example.com",
      phone: "+91 9876543210",
    },
    customerSnapshot: {
      name: "Vir Patel",
      email: "vir@example.com",
      phone: "+91 9999999999",
    },
    bookingSnapshot: {
      bookingNumber: "BK-2026-00001",
      tripTitle: "Shimla Manali Trip",
    },
    booking: {
      bookingNumber: "BK-2026-00001",
      totalAmount: 105000,
      paidAmount: 50000,
      balanceAmount: 55000,
      trip: {
        title: "Shimla Manali Trip",
      },
      quotation: {
        items: [
          {
            id: "qi-1",
            name: "Snow Valley Resorts Shimla",
            description: "Deluxe Room - 3 Nights",
            quantity: 2,
            unitPrice: 20000,
            totalPrice: 40000,
            type: "HOTEL",
          },
          {
            id: "qi-2",
            name: "Innova Crysta AC",
            description: "7 Days Sightseeing",
            quantity: 1,
            unitPrice: 60000,
            totalPrice: 60000,
            type: "VEHICLE",
          },
        ],
      },
    },
    items: [
      {
        id: "ii-1",
        description: "Snow Valley Resorts Shimla",
        quantity: 2,
        rate: 20000,
        amount: 40000,
      },
      {
        id: "ii-2",
        description: "Innova Crysta AC",
        quantity: 1,
        rate: 60000,
        amount: 60000,
      },
    ],
    payments: [
      {
        id: "pay-1",
        paymentDate: new Date("2026-12-21T00:00:00Z"),
        receiptNumber: "REC-2026-00001",
        paymentMethod: "BANK_TRANSFER",
        referenceNumber: "UTR123456789012",
        amount: 30000,
        status: "COMPLETED",
      },
      {
        id: "pay-2",
        paymentDate: new Date("2026-12-22T00:00:00Z"),
        receiptNumber: "REC-2026-00002",
        paymentMethod: "UPI",
        referenceNumber: "UPI-987654321",
        amount: 20000,
        status: "COMPLETED",
      },
    ],
  };

  const pdfBuffer = await invoicePdfService.generateInvoicePdf(mockInvoice);
  assert.ok(Buffer.isBuffer(pdfBuffer), "Expected PDF buffer");
  assert.ok(pdfBuffer.length > 1000, "Expected non-empty PDF buffer");

  // pdfkit writes uncompressed/ASCII strings for simple text in content streams or we can verify it starts with %PDF
  assert.equal(pdfBuffer.subarray(0, 4).toString("utf8"), "%PDF", "Expected valid PDF header");

  console.log("PASS: invoicePdfService.generateInvoicePdf generated valid PDF (" + pdfBuffer.length + " bytes)");
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
