import { pdfBrandingHelper } from "@/lib/services/pdf-branding-helper";
import {
  buildDefaultInvoiceTerms,
  isLegacyDefaultInvoiceTerms,
} from "@/lib/validation/invoice-prefix";
import PDFDocument from "pdfkit";
import "server-only";
import { InvoiceWithDetails } from "./invoice-service";

/**
 * Helper to format currency in Indian numbering format (Rs. X,XX,XXX.XX).
 * Uses standard ASCII characters to prevent PDF font encoding artifacts.
 */
function formatINR(val: number | string | null | undefined): string {
  const num = Number(val) || 0;
  return `Rs. ${num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Helper to format plain numeric currency without prefix for table cells.
 */
function formatAmount(val: number | string | null | undefined): string {
  const num = Number(val) || 0;
  return num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Helper to format dates consistently (DD MMM YYYY).
 */
function formatDate(d?: Date | string | null): string {
  if (!d) return "—";
  try {
    return new Date(d).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

/**
 * Convert a number to Indian numbering words (Rupees and Paise).
 */
function numberToWordsINR(amount: number): string {
  const ones = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
  ];
  const tens = [
    "",
    "",
    "Twenty",
    "Thirty",
    "Forty",
    "Fifty",
    "Sixty",
    "Seventy",
    "Eighty",
    "Ninety",
  ];

  const convertTwoDigits = (n: number): string => {
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? " " + ones[n % 10] : ""}`.trim();
  };

  const convertThreeDigits = (n: number): string => {
    if (n === 0) return "";
    if (n < 100) return convertTwoDigits(n);
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return `${ones[h]} Hundred${rem ? " " + convertTwoDigits(rem) : ""}`.trim();
  };

  const convertInteger = (n: number): string => {
    if (n === 0) return "Zero";
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const rest = n % 1000;

    const parts: string[] = [];
    if (crore > 0) parts.push(`${convertInteger(crore)} Crore`);
    if (lakh > 0) parts.push(`${convertTwoDigits(lakh)} Lakh`);
    if (thousand > 0) parts.push(`${convertTwoDigits(thousand)} Thousand`);
    if (rest > 0) parts.push(convertThreeDigits(rest));
    return parts.join(" ").trim();
  };

  const safeAmount = Math.max(0, Number(amount) || 0);
  const rupees = Math.floor(safeAmount);
  const paise = Math.round((safeAmount - rupees) * 100);

  const rupeeWords = `${convertInteger(rupees)} Rupees`;
  if (paise > 0) {
    return `${rupeeWords} and ${convertTwoDigits(paise)} Paise Only`;
  }
  return `${rupeeWords} Only`;
}

export const invoicePdfService = {
  /**
   * Generates a commercial-grade, high-resolution PDF buffer for an Invoice
   * matching the INVOICECODE.md TAX INVOICE layout while preserving
   * Decision #18 (Booking/Invoice as financial source of truth).
   */
  async generateInvoicePdf(invoice: InvoiceWithDetails): Promise<Buffer> {
    const agencySnap = (invoice.agencySnapshot as Record<string, unknown>) || invoice.agency || {};
    const agencyId = invoice.agencyId || invoice.agency?.id || (agencySnap.id as string | undefined);
    const agencyLogo = (agencySnap.logo as string | undefined) || invoice.agency?.logo || null;

    const logoBuffer = await pdfBrandingHelper.resolveLogoBuffer({
      agencyId,
      logoUrl: agencyLogo,
    });

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({
          size: "A4",
          margin: 28,
          bufferPages: true,
          info: {
            Title: `Invoice ${invoice.invoiceNumber || "Draft"}`,
            Author: String(agencySnap.name || invoice.agency?.name || "Your Travel Desk Travel Agency"),
            Subject: `Official Tax Invoice for Booking ${invoice.booking?.bookingNumber || "—"}`,
            Keywords: `Invoice: ${invoice.invoiceNumber || "DRAFT"}, Booking: ${invoice.booking?.bookingNumber || "—"}`,
          },
        });

        const chunks: Buffer[] = [];
        doc.on("data", (chunk: Buffer) => chunks.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", (err: Error) => reject(err));

        const pageWidth = doc.page.width;
        const pageHeight = doc.page.height;
        const margin = 28;
        const contentWidth = pageWidth - margin * 2;
        const borderColor = "#000000";
        const headerFill = "#f3f4f6";
        const textDark = "#111827";
        const textMuted = "#374151";

        let currentY = margin;

        // ═════════════════════════════════════════════════════════════════════
        // 0. TOP-RIGHT "Original Copy" LABEL
        // ═════════════════════════════════════════════════════════════════════
        doc
          .fillColor(textDark)
          .fontSize(8)
          .font("Helvetica-Oblique")
          .text("Original Copy", margin, currentY, {
            width: contentWidth,
            align: "right",
          });
        currentY += 12;

        // ═════════════════════════════════════════════════════════════════════
        // 1. OUTER BORDERED HEADER BOX (Logo + TAX INVOICE + Agency Details)
        // ═════════════════════════════════════════════════════════════════════
        const agencyExtra = (invoice.agency || {}) as unknown as Record<string, unknown>;
        const agencyTaxProfile = (agencyExtra.taxProfile || {}) as Record<string, unknown>;
        const agencyName = String(
          agencySnap.legalName ||
          agencyTaxProfile.legalBusinessName ||
          agencySnap.name ||
          invoice.agency?.name ||
          "Travel Agency"
        ).toUpperCase();
        const agencyAddress = String(
          agencySnap.registeredAddress ||
          agencyTaxProfile.registeredAddress ||
          agencySnap.address ||
          invoice.agency?.address ||
          ""
        );
        const rawGstin = agencySnap.gstin || agencyTaxProfile.gstin || null;
        const agencyGstin = rawGstin ? String(rawGstin) : null;
        const agencyPhone = String(agencySnap.phone || invoice.agency?.phone || "");
        const agencyEmail = String(agencySnap.email || invoice.agency?.email || "");
        const agencyState = String(agencySnap.state || agencyTaxProfile.state || "");

        const headerStartY = currentY;
        const headerPadding = 8;
        let headerTextY = headerStartY + headerPadding;

        // Centered underlined "TAX INVOICE"
        doc
          .fillColor(textDark)
          .fontSize(10)
          .font("Helvetica-Bold")
          .text("TAX INVOICE", margin, headerTextY, {
            width: contentWidth,
            align: "center",
            underline: true,
          });
        headerTextY += 16;

        // Agency Name (Uppercase, Bold)
        doc
          .fillColor(textDark)
          .fontSize(14)
          .font("Helvetica-Bold")
          .text(agencyName, margin + 88, headerTextY, {
            width: contentWidth - 176,
            align: "center",
          });
        headerTextY += doc.heightOfString(agencyName, { width: contentWidth - 176 }) + 3;

        // Agency Address
        if (agencyAddress) {
          doc
            .fillColor(textMuted)
            .fontSize(8.5)
            .font("Helvetica")
            .text(agencyAddress, margin + 88, headerTextY, {
              width: contentWidth - 176,
              align: "center",
            });
          headerTextY += doc.heightOfString(agencyAddress, { width: contentWidth - 176 }) + 2;
        }

        // Agency GSTIN
        if (agencyGstin) {
          doc
            .fillColor(textDark)
            .fontSize(8.5)
            .font("Helvetica-Bold")
            .text(`GSTIN : ${agencyGstin}`, margin + 88, headerTextY, {
              width: contentWidth - 176,
              align: "center",
            });
          headerTextY += 12;
        }

        // Agency Tel. / Email
        const contactParts: string[] = [];
        if (agencyPhone) contactParts.push(`Tel. : ${agencyPhone}`);
        if (agencyEmail) contactParts.push(`Email : ${agencyEmail}`);
        if (contactParts.length > 0) {
          doc
            .fillColor(textMuted)
            .fontSize(8)
            .font("Helvetica")
            .text(contactParts.join("   |   "), margin + 88, headerTextY, {
              width: contentWidth - 176,
              align: "center",
            });
          headerTextY += 12;
        }

        const headerHeight = Math.max(66, headerTextY - headerStartY + headerPadding);

        // Draw Logo on the left inside header box
        if (logoBuffer) {
          try {
            doc.image(logoBuffer, margin + 8, headerStartY + 8, { fit: [76, 48] });
          } catch {
            // fallback gracefully if image cannot be decoded
          }
        }

        // Outer border for header box
        doc
          .lineWidth(0.8)
          .strokeColor(borderColor)
          .rect(margin, headerStartY, contentWidth, headerHeight)
          .stroke();

        currentY = headerStartY + headerHeight;

        // ═════════════════════════════════════════════════════════════════════
        // 2. TWO-COLUMN INFO GRID (Party Details | Invoice Metadata)
        // ═════════════════════════════════════════════════════════════════════
        const custSnap = (invoice.customerSnapshot as Record<string, unknown>) || {};
        const bookingCust = (invoice.booking?.customer || {}) as Record<string, unknown>;
        const custName = String(custSnap.name || bookingCust.name || "Valued Customer").trim();
        const custAddress = String(custSnap.address || bookingCust.address || "").trim();
        const custCity = String(custSnap.city || bookingCust.city || "").trim();
        const custState = String(custSnap.state || bookingCust.state || "").trim();
        const custCountry = String(custSnap.country || bookingCust.country || "").trim();
        const custPostalCode = String(custSnap.postalCode || bookingCust.postalCode || "").trim();
        const custPhone = String(custSnap.phone || bookingCust.phone || "").trim();
        const custGstin = String(custSnap.gstin || bookingCust.gstin || "").trim();

        const leftColW = contentWidth * 0.55;
        const rightColW = contentWidth - leftColW;
        const infoStartY = currentY;

        // Measure left column height
        let leftY = infoStartY + 6;
        doc.fillColor(textDark).fontSize(8.5).font("Helvetica-Bold").text("Party Details :", margin + 6, leftY);
        leftY += 12;
        doc.fillColor(textDark).fontSize(9).font("Helvetica-Bold").text(custName, margin + 6, leftY, {
          width: leftColW - 12,
        });
        leftY += doc.heightOfString(custName, { width: leftColW - 12 }) + 2;

        doc.fillColor(textMuted).fontSize(8).font("Helvetica");
        if (custAddress) {
          doc.text(custAddress, margin + 6, leftY, { width: leftColW - 12 });
          leftY += doc.heightOfString(custAddress, { width: leftColW - 12 }) + 2;
        }
        if (custCity) {
          doc.text(`City : ${custCity}`, margin + 6, leftY, { width: leftColW - 12 });
          leftY += 11;
        }
        if (custState) {
          doc.text(`State : ${custState}`, margin + 6, leftY, { width: leftColW - 12 });
          leftY += 11;
        }
        if (custCountry) {
          doc.text(`Country : ${custCountry}`, margin + 6, leftY, { width: leftColW - 12 });
          leftY += 11;
        }
        if (custPostalCode) {
          doc.text(`Postal Code : ${custPostalCode}`, margin + 6, leftY, { width: leftColW - 12 });
          leftY += 11;
        }
        if (custPhone) {
          doc.text(`Mobile No : ${custPhone}`, margin + 6, leftY, { width: leftColW - 12 });
          leftY += 11;
        }
        if (custGstin) {
          doc.text(`GSTIN / UIN : ${custGstin}`, margin + 6, leftY, { width: leftColW - 12 });
          leftY += 11;
        }

        // Right column metadata
        const tripName = invoice.booking?.trip?.title || "";
        const bookingNo = invoice.booking?.bookingNumber || "—";
        const invExtra = invoice as unknown as Record<string, unknown>;
        const bookingExtra = (invoice.booking || {}) as unknown as Record<string, unknown>;
        const placeOfSupply = String(invExtra.placeOfSupply || agencyState || "—");

        const metaRows: Array<[string, string]> = [
          ["Invoice No.", invoice.invoiceNumber || "DRAFT"],
          ["Dated", formatDate((invExtra.issuedAt as Date | string | null | undefined) || invoice.createdAt)],
          ["Place of Supply", placeOfSupply],
          ["Reverse Charge", "No"],
          ["Trip / Package", tripName || bookingNo],
        ];

        let rightY = infoStartY + 6;
        const labelX = margin + leftColW + 6;
        const valX = margin + leftColW + 86;
        const valW = rightColW - 92;

        for (const [label, val] of metaRows) {
          doc.fillColor(textDark).fontSize(8).font("Helvetica-Bold").text(`${label} :`, labelX, rightY, { width: 78 });
          doc.fillColor(textMuted).fontSize(8).font("Helvetica").text(val, valX, rightY, { width: valW });
          rightY += Math.max(12, doc.heightOfString(val, { width: valW }) + 3);
        }

        const infoHeight = Math.max(leftY - infoStartY + 6, rightY - infoStartY + 6, 68);

        // Draw infoGrid borders & center divider
        doc
          .lineWidth(0.8)
          .strokeColor(borderColor)
          .rect(margin, infoStartY, contentWidth, infoHeight)
          .stroke();
        doc
          .moveTo(margin + leftColW, infoStartY)
          .lineTo(margin + leftColW, infoStartY + infoHeight)
          .stroke();

        currentY = infoStartY + infoHeight;

        // ═════════════════════════════════════════════════════════════════════
        // 3. AUTHORITATIVE TAX & FINANCIAL VALUES (NO INDEPENDENT RECALCULATION)
        // ═════════════════════════════════════════════════════════════════════
        const subtotalAmount = Number(invoice.subtotal || 0);
        const totalAmount = Number(invoice.totalAmount ?? invoice.booking?.totalAmount ?? 0);
        const rawTaxRate = invoice.taxRate ?? bookingExtra.taxRate ?? null;
        const taxRate = rawTaxRate !== null ? Number(rawTaxRate) : 0;
        const gstTreatment = String(invoice.gstTreatment || bookingExtra.gstTreatment || "INTRA_STATE");

        const rawTaxable = invoice.taxableAmount ?? bookingExtra.taxableAmount ?? null;
        const taxableAmount = rawTaxable !== null ? Number(rawTaxable) : subtotalAmount;

        const rawTaxAmt = invoice.taxAmount ?? bookingExtra.taxAmount ?? null;
        const taxAmount = rawTaxAmt !== null ? Number(rawTaxAmt) : 0;

        const rawCgst = invoice.cgstAmount ?? bookingExtra.cgstAmount ?? null;
        const cgstAmount = rawCgst !== null ? Number(rawCgst) : 0;

        const rawSgst = invoice.sgstAmount ?? bookingExtra.sgstAmount ?? null;
        const sgstAmount = rawSgst !== null ? Number(rawSgst) : 0;

        const rawIgst = invoice.igstAmount ?? bookingExtra.igstAmount ?? null;
        const igstAmount = rawIgst !== null ? Number(rawIgst) : 0;

        const isInterState = gstTreatment === "INTER_STATE";
        const halfRate = taxRate > 0 ? taxRate / 2 : 0;

        // ═════════════════════════════════════════════════════════════════════
        // 4. GST ITEM TABLE (Single Consolidated Trip Package Entry)
        // ═════════════════════════════════════════════════════════════════════
        const tableStartY = currentY;
        const headerRowH = 24;

        // Column definitions matching INVOICECODE.md
        type ColDef = { key: string; label: string; width: number; align: "left" | "center" | "right" };
        const cols: ColDef[] = isInterState
          ? [
              { key: "sn", label: "S.N.", width: 26, align: "center" },
              { key: "desc", label: "Description of Services", width: 196, align: "left" },
              { key: "sac", label: "SAC Code", width: 52, align: "center" },
              { key: "qty", label: "Qty.", width: 30, align: "center" },
              { key: "unit", label: "Unit", width: 30, align: "center" },
              { key: "price", label: "Price", width: 64, align: "right" },
              { key: "igstRate", label: "IGST\nRate", width: 34, align: "center" },
              { key: "igstAmt", label: "IGST\nAmt", width: 45, align: "right" },
              { key: "amount", label: "Amount", width: contentWidth - 477, align: "right" },
            ]
          : [
              { key: "sn", label: "S.N.", width: 24, align: "center" },
              { key: "desc", label: "Description of Services", width: 158, align: "left" },
              { key: "sac", label: "SAC Code", width: 48, align: "center" },
              { key: "qty", label: "Qty.", width: 26, align: "center" },
              { key: "unit", label: "Unit", width: 28, align: "center" },
              { key: "price", label: "Price", width: 56, align: "right" },
              { key: "cgstRate", label: "CGST\n%", width: 28, align: "center" },
              { key: "cgstAmt", label: "CGST\nAmt", width: 40, align: "right" },
              { key: "sgstRate", label: "SGST\n%", width: 28, align: "center" },
              { key: "sgstAmt", label: "SGST\nAmt", width: 40, align: "right" },
              { key: "amount", label: "Amount", width: contentWidth - 476, align: "right" },
            ];

        // Header background
        doc.fillColor(headerFill).rect(margin, tableStartY, contentWidth, headerRowH).fill();

        // Header text
        let colX = margin;
        doc.fillColor(textDark).fontSize(7.5).font("Helvetica-Bold");
        for (const col of cols) {
          doc.text(col.label, colX + 3, tableStartY + 4, {
            width: col.width - 6,
            align: col.align,
          });
          colX += col.width;
        }

        // Single consolidated trip package row
        const rowY = tableStartY + headerRowH;
        const packageDescription = tripName
          ? `${tripName} – Complete Package`
          : `Booking ${bookingNo} – Travel Package`;

        const rowValues: Record<string, string> = {
          sn: "1",
          desc: packageDescription,
          sac: "998551",
          qty: "1",
          unit: "Pkg",
          price: formatAmount(taxableAmount),
          cgstRate: taxAmount > 0 ? `${halfRate}%` : "0%",
          cgstAmt: formatAmount(cgstAmount),
          sgstRate: taxAmount > 0 ? `${halfRate}%` : "0%",
          sgstAmt: formatAmount(sgstAmount),
          igstRate: taxAmount > 0 ? `${taxRate}%` : "0%",
          igstAmt: formatAmount(igstAmount),
          amount: formatAmount(totalAmount),
        };

        doc.fillColor(textDark).fontSize(8).font("Helvetica");
        colX = margin;
        for (const col of cols) {
          doc.text(rowValues[col.key] || "", colX + 3, rowY + 6, {
            width: col.width - 6,
            align: col.align,
          });
          colX += col.width;
        }

        // Reserve space for bottom summary + terms/signature so table fills remaining height cleanly
        const quotationExtra = (bookingExtra.quotation || {}) as Record<string, unknown>;
        const bName = String(agencySnap.bankName || agencyExtra.bankName || "").trim();
        const bAcc = String(agencySnap.accountNumber || agencyExtra.accountNumber || "").trim();
        const bBranch = String(agencySnap.bankBranch || agencyExtra.bankBranch || "").trim();
        const bIfsc = String(agencySnap.ifscCode || agencyExtra.ifscCode || "").trim();
        const hasCompleteBankDetails = Boolean(bName && bAcc && bBranch && bIfsc);
        const bankDetailsText = hasCompleteBankDetails
          ? [
              `Bank Name : ${bName}`,
              `A/c No. : ${bAcc}`,
              `Branch Name : ${bBranch}`,
              `IFSC Code : ${bIfsc}`,
            ].join("\n")
          : "";

        const rawAgencyTerms = String(
          agencyExtra.defaultInvoiceTerms || agencySnap.defaultInvoiceTerms || ""
        ).trim();
        const resolvedAgencyTerms =
          rawAgencyTerms && !isLegacyDefaultInvoiceTerms(rawAgencyTerms)
            ? rawAgencyTerms
            : buildDefaultInvoiceTerms(agencyName);

        const termsText = String(quotationExtra.terms || resolvedAgencyTerms);

        const bottomBlockH = 195;
        const maxTableBottom = pageHeight - margin - bottomBlockH;
        const totalRowH = 20;
        const tableBodyBottom = Math.max(rowY + 40, maxTableBottom - totalRowH);
        const totalRowY = tableBodyBottom;
        const tableEndY = totalRowY + totalRowH;

        // Total row inside table (with Qty, Price, Tax Amounts, and Total Amount in their respective columns)
        doc.fillColor(headerFill).rect(margin, totalRowY, contentWidth, totalRowH).fill();
        doc.fillColor(textDark).fontSize(8).font("Helvetica-Bold");
        const totalRowValues: Record<string, string> = {
          desc: "Total",
          qty: "1",
          price: formatAmount(taxableAmount),
          cgstAmt: formatAmount(cgstAmount),
          sgstAmt: formatAmount(sgstAmount),
          igstAmt: formatAmount(igstAmount),
          amount: formatAmount(totalAmount),
        };
        colX = margin;
        for (const col of cols) {
          const val = totalRowValues[col.key];
          if (val) {
            doc.text(val, colX + 3, totalRowY + 6, {
              width: col.width - 6,
              align: col.key === "desc" ? "left" : col.align,
            });
          }
          colX += col.width;
        }

        // Draw table outer border, header bottom line, total top line, and vertical column dividers
        doc
          .lineWidth(0.8)
          .strokeColor(borderColor)
          .rect(margin, tableStartY, contentWidth, tableEndY - tableStartY)
          .stroke();
        doc
          .moveTo(margin, tableStartY + headerRowH)
          .lineTo(margin + contentWidth, tableStartY + headerRowH)
          .stroke();
        doc
          .moveTo(margin, totalRowY)
          .lineTo(margin + contentWidth, totalRowY)
          .stroke();

        colX = margin;
        for (let i = 0; i < cols.length - 1; i++) {
          colX += cols[i].width;
          doc
            .moveTo(colX, tableStartY)
            .lineTo(colX, tableEndY)
            .stroke();
        }

        currentY = tableEndY;

        // ═════════════════════════════════════════════════════════════════════
        // 5. SUMMARY CONTAINER (60% Words + Bank Details | 40% Tax Totals)
        // ═════════════════════════════════════════════════════════════════════
        const summaryStartY = currentY;
        const sumLeftW = contentWidth * 0.6;
        const sumRightW = contentWidth - sumLeftW;

        // Left: Total in words (bold uppercase) + Bank Details
        let sumLeftY = summaryStartY + 6;
        doc.fillColor(textDark).fontSize(8).font("Helvetica-Bold").text("Total in words :", margin + 6, sumLeftY);
        sumLeftY += 11;
        const wordsStr = numberToWordsINR(totalAmount).toUpperCase();
        doc.fillColor(textDark).fontSize(8).font("Helvetica-Bold").text(wordsStr, margin + 6, sumLeftY, {
          width: sumLeftW - 12,
        });
        sumLeftY += doc.heightOfString(wordsStr, { width: sumLeftW - 12 }) + 8;

        if (bankDetailsText) {
          doc.fillColor(textDark).fontSize(8).font("Helvetica-Bold").text("Bank Details :", margin + 6, sumLeftY);
          sumLeftY += 11;
          doc.fillColor(textMuted).fontSize(7.5).font("Helvetica").text(bankDetailsText, margin + 6, sumLeftY, {
            width: sumLeftW - 12,
          });
          sumLeftY += doc.heightOfString(bankDetailsText, { width: sumLeftW - 12 }) + 6;
        }

        // Right: Taxable Amount, CGST/SGST or IGST, Total Tax, Total Amount After Tax
        let sumRightY = summaryStartY + 6;
        const rLabelX = margin + sumLeftW + 6;
        const rValW = sumRightW - 12;

        const addSummaryLine = (label: string, value: string, bold = false) => {
          doc.fillColor(textDark).fontSize(8).font(bold ? "Helvetica-Bold" : "Helvetica");
          doc.text(label, rLabelX, sumRightY, { width: rValW - 75, align: "left" });
          doc.text(value, rLabelX, sumRightY, { width: rValW, align: "right" });
          sumRightY += 13;
        };

        addSummaryLine("Taxable Amount", formatINR(taxableAmount));
        if (isInterState) {
          addSummaryLine(`IGST (${taxRate}%)`, formatINR(igstAmount));
        } else {
          addSummaryLine(`CGST (${halfRate}%)`, formatINR(cgstAmount));
          addSummaryLine(`SGST (${halfRate}%)`, formatINR(sgstAmount));
        }
        addSummaryLine("Total Tax", formatINR(taxAmount));
        addSummaryLine("Total Amount After Tax", formatINR(totalAmount), true);

        doc
          .fillColor(textMuted)
          .fontSize(7)
          .font("Helvetica-Oblique")
          .text("(E & O.E.)", rLabelX, sumRightY, { width: rValW, align: "right" });
        sumRightY += 11;

        const summaryHeight = Math.max(sumLeftY - summaryStartY + 6, sumRightY - summaryStartY + 6, 86);

        doc
          .lineWidth(0.8)
          .strokeColor(borderColor)
          .rect(margin, summaryStartY, contentWidth, summaryHeight)
          .stroke();
        doc
          .moveTo(margin + sumLeftW, summaryStartY)
          .lineTo(margin + sumLeftW, summaryStartY + summaryHeight)
          .stroke();

        currentY = summaryStartY + summaryHeight;

        // ═════════════════════════════════════════════════════════════════════
        // 6. FOOTER (60% Terms & Conditions | 40% Signatures)
        // ═════════════════════════════════════════════════════════════════════
        const footerStartY = currentY;
        const footerHeight = Math.max(70, pageHeight - margin - footerStartY);

        let fLeftY = footerStartY + 6;
        doc.fillColor(textDark).fontSize(8).font("Helvetica-Bold").text("Terms & Conditions :", margin + 6, fLeftY);
        fLeftY += 11;
        if (termsText) {
          doc.fillColor(textMuted).fontSize(7.5).font("Helvetica").text(termsText, margin + 6, fLeftY, {
            width: sumLeftW - 12,
            height: footerHeight - 22,
            ellipsis: true,
          });
        }

        // Right: Receiver's Signature & Authorised Signatory
        const sigX = margin + sumLeftW + 6;
        const sigW = sumRightW - 12;
        doc
          .fillColor(textDark)
          .fontSize(7.5)
          .font("Helvetica")
          .text("Receiver's Signature :", sigX, footerStartY + 6, { width: sigW, align: "left" });

        doc
          .fillColor(textDark)
          .fontSize(8)
          .font("Helvetica-Bold")
          .text(`for ${agencyName}`, sigX, footerStartY + footerHeight - 28, { width: sigW, align: "right" });
        doc
          .fillColor(textMuted)
          .fontSize(7.5)
          .font("Helvetica")
          .text("Authorised Signatory", sigX, footerStartY + footerHeight - 14, { width: sigW, align: "right" });

        doc
          .lineWidth(0.8)
          .strokeColor(borderColor)
          .rect(margin, footerStartY, contentWidth, footerHeight)
          .stroke();
        doc
          .moveTo(margin + sumLeftW, footerStartY)
          .lineTo(margin + sumLeftW, footerStartY + footerHeight)
          .stroke();

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  },
};
