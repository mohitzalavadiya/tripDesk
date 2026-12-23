import "server-only";

import { pdfBrandingHelper } from "@/lib/services/pdf-branding-helper";
import { formatCustomerSafeHotelNote, classifyActivityInclusion, sanitizePdfActivityName } from "@/lib/utils/accommodation-format";
import PDFDocument from "pdfkit";

export interface QuotationPdfData {
  quotationNumber: string;
  version: number;
  title?: string | null;
  proposalSubtitle?: string | null;
  currency: string;
  discountAmount?: number;
  taxableAmount?: number;
  taxRate?: number;
  taxMode?: string;
  gstTreatment?: string;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  taxAmount?: number;
  finalAmount: number;
  validUntil?: Date | string | null;
  customerMessage?: string | null;
  inclusionsIntro?: string | null;
  exclusionsIntro?: string | null;
  paymentTerms?: string | null;
  cancellationPolicy?: string | null;
  importantNotes?: string | null;
  terms?: string | null;
  privacyPolicy?: string | null;
  createdAt?: Date | string;

  agency?: {
    id?: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    logo?: string | null;
    address?: string | null;
  } | null;

  customer?: {
    name: string;
    email?: string | null;
    phone?: string | null;
  } | null;

  trip?: {
    title: string;
    tripNumber?: string;
    startDate?: Date | string;
    endDate?: Date | string;
    travelers?: Array<{ id: string; name: string; type?: string | null }>;
    destinations?: Array<{
      id: string;
      sequence: number;
      name: string;
    }>;
    itineraryItems?: Array<{
      dayNumber: number;
      date?: Date | string | null;
      title: string;
      description?: string | null;
      location?: string | null;
    }>;
    hotels?: Array<{
      id: string;
      name: string;
      city?: string | null;
      roomType: string;
      mealPlan?: string | null;
      checkIn: Date | string;
      checkOut: Date | string;
      nights?: number;
      rooms?: number;
      notes?: string | null;
    }>;
    vehicles?: Array<{
      id: string;
      name: string;
      type?: string | null;
      capacity?: number | null;
      startDate?: Date | string | null;
      endDate?: Date | string | null;
      notes?: string | null;
    }>;
    activities?: Array<{
      id: string;
      name: string;
      city?: string | null;
      date?: Date | string | null;
      description?: string | null;
      notes?: string | null;
      type?: string | null;
      isIncluded?: boolean | null;
    }>;
  } | null;

  tier?: string | null;

  packageOptions?: Array<{
    id: string;
    packageType: string;
    title?: string | null;
    description?: string | null;
    finalAmount: number;
    isAccepted?: boolean;
    items?: Array<{
      name: string;
      type: string;
      description?: string | null;
    }>;
  }>;

  proposalItems?: Array<{
    id: string;
    type: "INCLUSION" | "EXCLUSION" | "IMPORTANT_NOTE";
    title: string;
    description?: string | null;
  }>;

  paymentMilestones?: Array<{
    id: string;
    title: string;
    description?: string | null;
    percentage?: number | null;
    amount?: number | null;
    dueDate?: Date | string | null;
  }>;
}

/**
 * Formats a numeric currency amount using Indian numbering system cleanly for PDF output.
 * Avoids raw Unicode symbol encoding mismatches in standard PDF fonts.
 */
function formatPdfCurrency(amount: number, currency: string = "INR"): string {
  const formattedNumber = Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${formattedNumber}`;
}

export class QuotationPdfService {
  /**
   * Generates a professional customer-facing travel proposal PDF matching the Preview UI.
   * STRICT SINGLE MONETARY VALUE RULE:
   * The PDF renders exactly ONE monetary value: Final Quotation Amount.
   * All line item rates, subtotals, markups, discounts, taxes, and milestone amounts are redacted.
   */
  async generateQuotationPdf(data: QuotationPdfData): Promise<Buffer> {
    const logoBuffer = await pdfBrandingHelper.resolveLogoBuffer({
      agencyId: data.agency?.id,
      logoUrl: data.agency?.logo,
    });

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({
          size: "A4",
          margin: 32,
          bufferPages: true,
          compress: false,
          info: {
            Title: `${data.title || "Travel Itinerary Proposal"} - ${data.quotationNumber}`,
            Author: data.agency?.name || "Your Travel Desk Travel Agency",
            Subject: `Holiday Itinerary Proposal ${data.quotationNumber} V${data.version}`,
            Keywords: `Proposal: ${data.quotationNumber}, Traveler: ${data.customer?.name || "Valued Customer"}`,
            Creator: "Your Travel Desk Travel Platform",
          },
        });

        const buffers: Buffer[] = [];
        doc.on("data", (chunk: Buffer) => buffers.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(buffers)));
        doc.on("error", (err: Error) => reject(err));

        const pageWidth = 595.28;
        const pageHeight = 841.89;
        const margin = 32;
        const contentWidth = pageWidth - margin * 2; // 531.28 pt
        const bottomSafeLimit = pageHeight - 42;

        // Elegant Modern Travel Color Palette matching Preview UI
        const brandDark = "#0F172A"; // Slate 900
        const brandNavy = "#1E1B4B"; // Indigo 950
        const brandIndigo = "#4338CA"; // Indigo 700
        const brandAccent = "#6366F1"; // Indigo 500
        const brandLight = "#EEF2FF"; // Indigo 50
        const textDark = "#0F172A"; // Slate 900
        const textMuted = "#475569"; // Slate 600
        const textLight = "#94A3B8"; // Slate 400
        const bgCard = "#F8FAFC"; // Slate 50
        const borderLight = "#E2E8F0"; // Slate 200
        const greenBg = "#ECFDF5"; // Emerald 50
        const greenBorder = "#A7F3D0"; // Emerald 200
        const greenText = "#065F46"; // Emerald 800
        const roseBg = "#FFF1F2"; // Rose 50
        const roseBorder = "#FECDD3"; // Rose 200
        const roseText = "#9F1239"; // Rose 800

        // Helper: Page Break Check (prevents premature splits and orphaned content)
        const ensureSpace = (neededHeight: number) => {
          if (doc.y + neededHeight > bottomSafeLimit) {
            doc.addPage();
            doc.x = margin;
            doc.y = margin + 8;
            return true;
          }
          return false;
        };

        // Helper: Section Headers with comfortable top spacing and clear visual hierarchy
        const drawSectionHeader = (title: string, subtitle?: string, minContentHeight: number = 44) => {
          // Check if space exists for top spacing + header + at least part of first card
          ensureSpace(36 + minContentHeight);

          // Generous, professional top whitespace separating previous section
          doc.y += 18;
          doc.x = margin;

          doc
            .fontSize(10.5)
            .font("Helvetica-Bold")
            .fillColor(brandDark)
            .text(title.toUpperCase(), margin, doc.y, { width: contentWidth });

          if (subtitle) {
            doc
              .fontSize(7.5)
              .font("Helvetica")
              .fillColor(textMuted)
              .text(subtitle, margin, doc.y + 2, { width: contentWidth });
          }

          const lineY = doc.y + 4;
          doc
            .strokeColor(brandAccent)
            .lineWidth(2)
            .moveTo(margin, lineY)
            .lineTo(margin + 36, lineY)
            .stroke();

          doc
            .strokeColor(borderLight)
            .lineWidth(0.75)
            .moveTo(margin + 36, lineY)
            .lineTo(margin + contentWidth, lineY)
            .stroke();

          doc.y = lineY + 9;
          doc.x = margin;
        };

        // Determine effective final quotation amount (solitary customer monetary value)
        const effectiveFinalAmount = Number(data.finalAmount);

        // Derive Duration
        let durationText = "";
        if (data.trip?.startDate && data.trip?.endDate) {
          const start = new Date(data.trip.startDate);
          const end = new Date(data.trip.endDate);
          const diffTime = Math.abs(end.getTime() - start.getTime());
          const nights = Math.max(1, Math.round(diffTime / (1000 * 60 * 60 * 24)));
          durationText = `${nights} Nights / ${nights + 1} Days`;
        }

        const agencyName = data.agency?.name || "YOUR TRAVEL DESK TRAVEL AGENCY";
        const customerName = data.customer?.name || "Valued Traveler";

        // ═════════════════════════════════════════════════════════════════════
        // 1. UNIFIED BRAND HEADER & HERO BANNER (DYNAMIC HEIGHT)
        // ═════════════════════════════════════════════════════════════════════
        const tripTitle = data.title || "Customized Holiday Itinerary";
        
        doc.fontSize(17).font("Helvetica-Bold");
        const titleHeight = doc.heightOfString(tripTitle, { width: contentWidth - 32 });
        
        let subtitleHeight = 0;
        if (data.proposalSubtitle) {
          doc.fontSize(8).font("Helvetica");
          subtitleHeight = doc.heightOfString(data.proposalSubtitle, { width: contentWidth - 32 }) + 3;
        }

        const heroHeaderTopY = margin;
        const logoH = logoBuffer ? 46 : 0;
        const heroTopSectionH = 48 + titleHeight + subtitleHeight + logoH;
        const heroMetaSectionH = 42;
        const totalHeroH = heroTopSectionH + heroMetaSectionH + 16;

        doc
          .roundedRect(margin, heroHeaderTopY, contentWidth, totalHeroH, 8)
          .fill(brandDark);

        // Top-Right Reference Pill
        const pillW = 125;
        const pillH = 20;
        const pillX = margin + contentWidth - pillW - 16;
        const pillY = heroHeaderTopY + 14;

        doc
          .roundedRect(pillX, pillY, pillW, pillH, 10)
          .fillAndStroke(brandNavy, "#312E81");

        doc
          .fillColor("#FFFFFF")
          .fontSize(8)
          .font("Helvetica-Bold")
          .text(`${data.quotationNumber}  •  V${data.version}`, pillX, pillY + 5.5, {
            width: pillW,
            align: "center",
          });

        if (data.tier) {
          const tierPillW = 105;
          const tierPillH = 16;
          const tierPillX = margin + contentWidth - tierPillW - 16;
          const tierPillY = pillY + pillH + 4;
          doc
            .roundedRect(tierPillX, tierPillY, tierPillW, tierPillH, 8)
            .fillAndStroke("#312E81", "#4338CA");
          doc
            .fillColor("#E0E7FF")
            .fontSize(7)
            .font("Helvetica-Bold")
            .text(`TIER: ${data.tier.toUpperCase()}`, tierPillX, tierPillY + 4, {
              width: tierPillW,
              align: "center",
            });
        }

        let curHeroY = heroHeaderTopY + 14;

        // Top-Left Branding: Logo & Agency Name
        if (logoBuffer) {
          try {
            doc.image(logoBuffer, margin + 16, curHeroY, { fit: [135, 40] });
            curHeroY += 46;
          } catch {
            // fallback gracefully
          }
        }

        const agencyContactParts = [data.agency?.phone, data.agency?.email].filter(Boolean);
        const dynamicAgencySubtext = agencyContactParts.length > 0
          ? agencyContactParts.join("   |   ")
          : "OFFICIAL TRIP PROPOSAL";

        doc
          .fillColor("#A5B4FC")
          .fontSize(10.5)
          .font("Helvetica-Bold")
          .text(agencyName.toUpperCase(), margin + 16, curHeroY, {
            width: contentWidth - 160,
            ellipsis: true,
          });

        doc
          .fillColor("#CBD5E1")
          .fontSize(7.5)
          .font("Helvetica")
          .text(dynamicAgencySubtext, margin + 16, curHeroY + 13, {
            width: contentWidth - 160,
            ellipsis: true,
          });

        curHeroY += 27;

        // Main Trip Title
        doc
          .fillColor("#FFFFFF")
          .fontSize(17)
          .font("Helvetica-Bold")
          .text(tripTitle, margin + 16, curHeroY, {
            width: contentWidth - 32,
          });

        let nextHeroY = curHeroY + titleHeight + 3;
        if (data.proposalSubtitle) {
          doc
            .fillColor("#E2E8F0")
            .fontSize(8)
            .font("Helvetica")
            .text(data.proposalSubtitle, margin + 16, nextHeroY, {
              width: contentWidth - 32,
            });
          nextHeroY += subtitleHeight;
        }

        // Horizontal Divider in Hero
        doc
          .strokeColor("#334155")
          .lineWidth(0.75)
          .moveTo(margin + 16, nextHeroY + 4)
          .lineTo(margin + contentWidth - 16, nextHeroY + 4)
          .stroke();

        // 3-Column Structured Metadata Bar (Inside Hero)
        const metaY = nextHeroY + 9;
        const colW = (contentWidth - 32) / 3;

        // Col 1: Prepared For
        doc
          .fillColor("#94A3B8")
          .fontSize(6.5)
          .font("Helvetica-Bold")
          .text("PREPARED FOR", margin + 16, metaY);
        doc
          .fillColor("#FFFFFF")
          .fontSize(8.5)
          .font("Helvetica-Bold")
          .text(customerName, margin + 16, metaY + 9, { width: colW - 8, ellipsis: true });

        // Col 2: Travel Dates & Duration
        doc
          .fillColor("#94A3B8")
          .fontSize(6.5)
          .font("Helvetica-Bold")
          .text("TRAVEL DATES", margin + 16 + colW, metaY);
        let dateRangeStr = "Custom / Flexible";
        if (data.trip?.startDate && data.trip?.endDate) {
          const startDateStr = new Date(data.trip.startDate).toLocaleDateString("en-US", { month: "short", day: "numeric" });
          const endDateStr = new Date(data.trip.endDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
          dateRangeStr = `${startDateStr} – ${endDateStr}`;
        }
        doc
          .fillColor("#FFFFFF")
          .fontSize(8.5)
          .font("Helvetica-Bold")
          .text(dateRangeStr, margin + 16 + colW, metaY + 9, { width: colW - 8, ellipsis: true });
        if (durationText) {
          doc
            .fillColor("#A5B4FC")
            .fontSize(7)
            .font("Helvetica-Bold")
            .text(durationText, margin + 16 + colW, metaY + 20, { width: colW - 8 });
        }

        // Col 3: Group Size
        doc
          .fillColor("#94A3B8")
          .fontSize(6.5)
          .font("Helvetica-Bold")
          .text("GROUP SIZE", margin + 16 + colW * 2, metaY);
        const travelerCount = data.trip?.travelers?.length || 1;
        doc
          .fillColor("#FFFFFF")
          .fontSize(8.5)
          .font("Helvetica-Bold")
          .text(`${travelerCount} Traveler(s)`, margin + 16 + colW * 2, metaY + 9);

        doc.y = heroHeaderTopY + totalHeroH + 12;
        doc.x = margin;

        // ═════════════════════════════════════════════════════════════════════
        // 2. ADVISOR GREETING (IF PRESENT)
        // ═════════════════════════════════════════════
        if (data.customerMessage) {
          doc.fontSize(8).font("Helvetica");
          const msgTextHeight = doc.heightOfString(data.customerMessage, { width: contentWidth - 24, lineGap: 2 });
          const msgCardHeight = Math.max(38, 20 + msgTextHeight);
          ensureSpace(msgCardHeight + 8);

          const msgY = doc.y;
          doc
            .roundedRect(margin, msgY, contentWidth, msgCardHeight, 6)
            .fillAndStroke(brandLight, "#C7D2FE");

          doc
            .fillColor(brandIndigo)
            .fontSize(7.5)
            .font("Helvetica-Bold")
            .text("GREETING FROM YOUR TRAVEL CONSULTANT", margin + 12, msgY + 8);

          doc
            .fillColor(textDark)
            .fontSize(8)
            .font("Helvetica")
            .text(data.customerMessage, margin + 12, msgY + 20, {
              width: contentWidth - 24,
              lineGap: 2,
            });

          doc.y = msgY + msgCardHeight + 10;
          doc.x = margin;
        }

        // ═════════════════════════════════════════════════════════════════════
        // 3. TOUR HIGHLIGHTS BAR
        // ═════════════════════════════════════════════
        const hotelsList = data.trip?.hotels || [];
        const vehiclesList = data.trip?.vehicles || [];
        const activitiesList = data.trip?.activities || [];
        const daysCount = data.trip?.itineraryItems?.length || 0;

        const highlightParts: string[] = [];
        if (hotelsList.length > 0) {
          highlightParts.push(`${hotelsList.length} Premium Stay${hotelsList.length > 1 ? "s" : ""}`);
        }
        highlightParts.push(vehiclesList.length > 0 ? "Private Vehicle & Driver" : "Transfers Included");
        if (activitiesList.length > 0) {
          highlightParts.push(`${activitiesList.length} Curated Experience${activitiesList.length > 1 ? "s" : ""}`);
        }
        if (daysCount > 0) {
          highlightParts.push(`${daysCount} Days Tour Schedule`);
        }

        if (highlightParts.length > 0) {
          ensureSpace(28);
          const hlY = doc.y;
          doc
            .roundedRect(margin, hlY, contentWidth, 24, 6)
            .fillAndStroke(bgCard, borderLight);

          doc
            .fillColor(textDark)
            .fontSize(8)
            .font("Helvetica-Bold")
            .text(highlightParts.join("     |     "), margin + 10, hlY + 8, {
              width: contentWidth - 20,
              align: "center",
              ellipsis: true,
            });

          doc.y = hlY + 28;
          doc.x = margin;
        }

        // ═════════════════════════════════════════════════════════════════════
        // 4. DAY-WISE TOUR ITINERARY (DYNAMIC HEIGHT & COMFORTABLE SPACING)
        // ═════════════════════════════════════════════════════════════════════
        const itineraryItems = data.trip?.itineraryItems || [];
        if (itineraryItems.length > 0) {
          drawSectionHeader("Day-Wise Tour Itinerary", "Planned daily sightseeing, routes and experiences");

          itineraryItems.forEach((item) => {
            doc.fontSize(8).font("Helvetica");
            const descHeight = item.description
              ? doc.heightOfString(item.description, { width: contentWidth - 24, lineGap: 2 })
              : 0;
            const itemBoxHeight = Math.max(46, 30 + descHeight);

            ensureSpace(itemBoxHeight + 12);
            const itemY = doc.y;

            // Day Container Card
            doc
              .roundedRect(margin, itemY, contentWidth, itemBoxHeight, 6)
              .fillAndStroke(bgCard, borderLight);

            // Day Pill Badge
            const dayPillW = 46;
            doc
              .roundedRect(margin + 12, itemY + 8, dayPillW, 16, 3)
              .fill(brandDark);

            doc
              .fillColor("#FFFFFF")
              .fontSize(7)
              .font("Helvetica-Bold")
              .text(`DAY ${item.dayNumber}`, margin + 12, itemY + 12.5, {
                width: dayPillW,
                align: "center",
              });

            // Title - Vertically Centered with Badge
            doc
              .fillColor(textDark)
              .fontSize(9.5)
              .font("Helvetica-Bold")
              .text(item.title, margin + 66, itemY + 11, {
                width: contentWidth - 195,
                ellipsis: true,
              });

            // Location Badge (Right side)
            if (item.location) {
              const locPillW = 110;
              const locPillX = margin + contentWidth - locPillW - 12;
              doc
                .roundedRect(locPillX, itemY + 8, locPillW, 16, 3)
                .fillAndStroke(brandLight, "#C7D2FE");

              doc
                .fillColor(brandIndigo)
                .fontSize(7)
                .font("Helvetica-Bold")
                .text(`Location: ${item.location}`, locPillX + 4, itemY + 12.5, {
                  width: locPillW - 8,
                  align: "center",
                  ellipsis: true,
                });
            }

            // Description
            if (item.description) {
              doc
                .fillColor(textMuted)
                .fontSize(7.5)
                .font("Helvetica")
                .text(item.description, margin + 12, itemY + 29, {
                  width: contentWidth - 24,
                  lineGap: 2,
                });
            }

            doc.y = itemY + itemBoxHeight + 10;
            doc.x = margin;
          });
        }

        // ═════════════════════════════════════════════════════════════════════
        // 5. HOTEL ACCOMMODATIONS (DYNAMIC HEIGHT & NO PRICING)
        // ═════════════════════════════════════════════════════════════════════
        const hotels = data.trip?.hotels || [];
        if (hotels.length > 0) {
          drawSectionHeader("Hotel Accommodations", "Selected comfortable accommodations for your stay");

          hotels.forEach((h) => {
            const safeNote = formatCustomerSafeHotelNote(h.notes);
            const notesHeight = safeNote
              ? doc.fontSize(7.5).font("Helvetica").heightOfString(safeNote, { width: contentWidth - 24, lineGap: 1.5 }) + 4
              : 0;
            const boxH = Math.max(56, (h.city ? 54 : 46) + notesHeight);

            ensureSpace(boxH + 12);
            const boxY = doc.y;

            doc
              .roundedRect(margin, boxY, contentWidth, boxH, 6)
              .fillAndStroke(bgCard, borderLight);

            // Hotel Badge
            const tagW = 46;
            doc
              .roundedRect(margin + 12, boxY + 8, tagW, 16, 3)
              .fillAndStroke(brandLight, "#C7D2FE");

            doc
              .fillColor(brandIndigo)
              .fontSize(7)
              .font("Helvetica-Bold")
              .text("HOTEL", margin + 12, boxY + 12.5, { width: tagW, align: "center" });

            // Hotel Name - Vertically Centered with Badge
            doc
              .fillColor(textDark)
              .fontSize(9.5)
              .font("Helvetica-Bold")
              .text(h.name, margin + 64, boxY + 11, { width: contentWidth - 210, ellipsis: true });

            // City Tag
            if (h.city) {
              doc
                .fillColor(brandIndigo)
                .fontSize(7.5)
                .font("Helvetica-Bold")
                .text(`City: ${h.city}`, margin + 12, boxY + 28, { width: contentWidth - 180, ellipsis: true });
            }

            // Key-values: Room Type, Meal Plan
            const detailsLine = [
              h.roomType ? `Room: ${h.roomType}` : "",
              h.mealPlan ? `Meal Plan: ${h.mealPlan}` : "",
            ]
              .filter(Boolean)
              .join("   |   ");

            doc
              .fillColor(textMuted)
              .fontSize(7.5)
              .font("Helvetica")
              .text(detailsLine, margin + 12, boxY + (h.city ? 40 : 28), { width: contentWidth - 180, ellipsis: true });

            // Nights Badge & Dates (Right Side)
            let dateStr = "";
            if (h.checkIn && h.checkOut) {
              const inStr = new Date(h.checkIn).toLocaleDateString("en-US", { month: "short", day: "numeric" });
              const outStr = new Date(h.checkOut).toLocaleDateString("en-US", { month: "short", day: "numeric" });
              dateStr = `${inStr} – ${outStr}`;
            }

            if (h.nights) {
              const nPillW = 100;
              const nPillX = margin + contentWidth - nPillW - 12;
              doc
                .roundedRect(nPillX, boxY + 8, nPillW, 16, 4)
                .fillAndStroke("#F1F5F9", "#CBD5E1");

              doc
                .fillColor("#334155")
                .fontSize(7)
                .font("Helvetica-Bold")
                .text(`${h.nights} Night(s)  •  ${h.rooms || 1} Room(s)`, nPillX + 2, boxY + 12.5, {
                  width: nPillW - 4,
                  align: "center",
                });
            }

            if (dateStr) {
              doc
                .fillColor(brandIndigo)
                .fontSize(7.5)
                .font("Helvetica-Bold")
                .text(dateStr, margin + contentWidth - 160, boxY + 28, { width: 148, align: "right" });
            }

            if (safeNote) {
              doc
                .fillColor(textMuted)
                .fontSize(7.5)
                .font("Helvetica-Oblique")
                .text(`Note: ${safeNote}`, margin + 12, boxY + (h.city ? 52 : 40), { width: contentWidth - 24, lineGap: 1.5 });
            }

            doc.y = boxY + boxH + 10;
            doc.x = margin;
          });
        }

        // ═════════════════════════════════════════════════════════════════════
        // 6. TRANSPORTATION & LOGISTICS (DYNAMIC HEIGHT & NO PRICING)
        // ═════════════════════════════════════════════
        const vehicles = data.trip?.vehicles || [];
        if (vehicles.length > 0) {
          drawSectionHeader("Transportation & Logistics", "Dedicated private transport arrangements");

          vehicles.forEach((v) => {
            const vH = 44;
            ensureSpace(vH + 10);
            const vY = doc.y;

            doc
              .roundedRect(margin, vY, contentWidth, vH, 6)
              .fillAndStroke(bgCard, borderLight);

            // Transport Badge
            const tagW = 54;
            doc
              .roundedRect(margin + 12, vY + 8, tagW, 16, 3)
              .fillAndStroke(brandLight, "#C7D2FE");

            doc
              .fillColor(brandIndigo)
              .fontSize(7)
              .font("Helvetica-Bold")
              .text("VEHICLE", margin + 12, vY + 12.5, { width: tagW, align: "center" });

            doc
              .fillColor(textDark)
              .fontSize(9.5)
              .font("Helvetica-Bold")
              .text(v.name, margin + 72, vY + 11, { width: contentWidth - 170, ellipsis: true });

            if (v.capacity) {
              const capW = 75;
              const capX = margin + contentWidth - capW - 12;
              doc
                .roundedRect(capX, vY + 8, capW, 16, 4)
                .fillAndStroke(brandLight, "#C7D2FE");

              doc
                .fillColor(brandIndigo)
                .fontSize(7)
                .font("Helvetica-Bold")
                .text(`${v.capacity} Seater`, capX + 2, vY + 12.5, { width: capW - 4, align: "center" });
            }

            const typeDetails = [
              v.type ? `Category: ${v.type}` : "Dedicated Private Transport",
              v.notes || "Airport transfers, sightseeing, and intercity transit as per itinerary",
            ]
              .filter(Boolean)
              .join("   |   ");

            doc
              .fillColor(textMuted)
              .fontSize(7.5)
              .font("Helvetica")
              .text(typeDetails, margin + 12, vY + 28, { width: contentWidth - 24, ellipsis: true });

            doc.y = vY + vH + 10;
            doc.x = margin;
          });
        }

        // ═════════════════════════════════════════════════════════════════════
        // 7. SIGHTSEEING & EXPERIENCES (DYNAMIC HEIGHT & NO PRICING)
        // ═════════════════════════════════════════════
        const activities = data.trip?.activities || [];
        const includedActivities = activities.filter((a) => classifyActivityInclusion(a) === "INCLUDED");
        const excludedActivities = activities.filter((a) => classifyActivityInclusion(a) === "EXCLUDED");

        if (includedActivities.length > 0 || excludedActivities.length > 0) {
          ensureSpace(88);
          drawSectionHeader("Sightseeing & Experiences", "Planned excursions and curated activities");

          const renderActivityPanel = (
            panelTitle: string,
            panelSubtitle: string,
            panelActivities: typeof activities,
            accentBg: string,
            accentBorder: string,
            accentText: string,
            isIncludedPanel: boolean
          ) => {
            if (panelActivities.length === 0) return;

            const drawPanelHeader = () => {
              ensureSpace(28);
              const hY = doc.y;
              doc
                .roundedRect(margin, hY, contentWidth, 22, 4)
                .fillAndStroke(accentBg, accentBorder);
              if (isIncludedPanel) {
                doc
                  .moveTo(margin + 10, hY + 11.5)
                  .lineTo(margin + 13, hY + 14.5)
                  .lineTo(margin + 18, hY + 8)
                  .strokeColor(accentText)
                  .lineWidth(1.4)
                  .stroke();
              } else {
                doc
                  .moveTo(margin + 10.5, hY + 8.5)
                  .lineTo(margin + 16.5, hY + 14.5)
                  .moveTo(margin + 16.5, hY + 8.5)
                  .lineTo(margin + 10.5, hY + 14.5)
                  .strokeColor(accentText)
                  .lineWidth(1.4)
                  .stroke();
              }
              doc
                .fillColor(accentText)
                .fontSize(8.5)
                .font("Helvetica-Bold")
                .text(panelTitle, margin + 24, hY + 6.5, { width: 146 });
              doc
                .fillColor(textMuted)
                .fontSize(7.5)
                .font("Helvetica")
                .text(panelSubtitle, margin + 170, hY + 7, { width: contentWidth - 180, align: "right" });
              doc.y = hY + 26;
              doc.x = margin;
            };

            drawPanelHeader();

            panelActivities.forEach((act, idx) => {
              const sub = [act.city ? `Location: ${act.city}` : "", act.description].filter(Boolean).join("   |   ");
              const subH = sub
                ? doc.fontSize(7.2).font("Helvetica").heightOfString(sub, { width: contentWidth - 36, lineGap: 1.2 }) + 2
                : 0;
              const rowH = 18 + subH;

              ensureSpace(rowH + 4);

              const rowY = doc.y;
              doc
                .fillColor(accentText)
                .fontSize(8.5)
                .font("Helvetica-Bold")
                .text(`${idx + 1}.`, margin + 8, rowY + 3, { width: 20 });

              doc
                .fillColor(textDark)
                .fontSize(8.8)
                .font("Helvetica-Bold")
                .text(sanitizePdfActivityName(act.name), margin + 28, rowY + 3, { width: contentWidth - 130, ellipsis: true });

              if (act.date) {
                doc
                  .fillColor(brandIndigo)
                  .fontSize(7.2)
                  .font("Helvetica-Bold")
                  .text(
                    new Date(act.date).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
                    margin + contentWidth - 96,
                    rowY + 3.5,
                    { width: 88, align: "right" }
                  );
              }

              if (sub) {
                doc
                  .fillColor(textMuted)
                  .fontSize(7.2)
                  .font("Helvetica")
                  .text(sub, margin + 28, rowY + 15, {
                    width: contentWidth - 36,
                    lineGap: 1.2,
                  });
              }

              if (idx < panelActivities.length - 1) {
                doc
                  .moveTo(margin + 8, rowY + rowH + 1)
                  .lineTo(margin + contentWidth - 8, rowY + rowH + 1)
                  .strokeColor(borderLight)
                  .lineWidth(0.5)
                  .stroke();
              }

              doc.y = rowY + rowH + 3;
              doc.x = margin;
            });

            doc.y += 6;
          };

          renderActivityPanel(
            "INCLUDED",
            "Included in your package",
            includedActivities,
            "#ECFDF5",
            "#A7F3D0",
            "#047857",
            true
          );

          renderActivityPanel(
            "EXCLUDED",
            "Not included in your package",
            excludedActivities,
            "#FEF2F2",
            "#FECACA",
            "#B91C1C",
            false
          );
        }

        // ═════════════════════════════════════════════════════════════════════
        // 8. PACKAGE INCLUSIONS & EXCLUSIONS (2-COLUMN CARDS)
        // ═════════════════════════════════════════════
        const inclusions = data.proposalItems?.filter((p) => p.type === "INCLUSION") || [];
        const exclusions = data.proposalItems?.filter((p) => p.type === "EXCLUSION") || [];

        if (inclusions.length > 0 || exclusions.length > 0) {
          drawSectionHeader("Package Inclusions & Exclusions", "Clear coverage details for your holiday package");

          const halfWidth = (contentWidth - 12) / 2;
          const maxItemCount = Math.max(inclusions.length, exclusions.length, 1);
          const boxHeight = Math.max(56, 26 + maxItemCount * 15);

          ensureSpace(boxHeight + 10);
          const boxY = doc.y;

          // Inclusions Box (Left)
          doc
            .roundedRect(margin, boxY, halfWidth, boxHeight, 6)
            .fillAndStroke(greenBg, greenBorder);

          doc
            .fillColor(greenText)
            .fontSize(8)
            .font("Helvetica-Bold")
            .text("INCLUDED SERVICES", margin + 12, boxY + 9);

          let incY = boxY + 24;
          inclusions.forEach((inc) => {
            doc
              .fillColor(textDark)
              .fontSize(7.5)
              .font("Helvetica-Bold")
              .text(`✓  ${inc.title}`, margin + 12, incY, { width: halfWidth - 24, ellipsis: true });
            incY += 14;
          });

          // Exclusions Box (Right)
          const rightX = margin + halfWidth + 12;
          doc
            .roundedRect(rightX, boxY, halfWidth, boxHeight, 6)
            .fillAndStroke(roseBg, roseBorder);

          doc
            .fillColor(roseText)
            .fontSize(8)
            .font("Helvetica-Bold")
            .text("EXCLUDED SERVICES", rightX + 12, boxY + 9);

          let excY = boxY + 24;
          exclusions.forEach((exc) => {
            doc
              .fillColor(textDark)
              .fontSize(7.5)
              .font("Helvetica-Bold")
              .text(`✗  ${exc.title}`, rightX + 12, excY, { width: halfWidth - 24, ellipsis: true });
            excY += 14;
          });

          doc.y = boxY + boxHeight + 10;
          doc.x = margin;
        }

        // ═════════════════════════════════════════════════════════════════════
        // 8B. PAYMENT TERMS & SCHEDULE
        // ═════════════════════════════════════════════════════════════════════
        const paymentMilestonesList = data.paymentMilestones || [];
        if (data.paymentTerms || paymentMilestonesList.length > 0) {
          drawSectionHeader("Payment Terms & Schedule", "Agreed milestone payment schedule and booking payment terms");

          if (paymentMilestonesList.length > 0) {
            paymentMilestonesList.forEach((m, idx) => {
              const descH = m.description
                ? doc.fontSize(7.5).font("Helvetica").heightOfString(m.description, { width: contentWidth - 140, lineGap: 1.5 }) + 4
                : 0;
              const cardH = Math.max(42, 32 + descH);

              ensureSpace(cardH + 10);
              const cardY = doc.y;

              doc
                .roundedRect(margin, cardY, contentWidth, cardH, 6)
                .fillAndStroke(bgCard, borderLight);

              // Percentage Badge (Left)
              const pctBadgeW = 46;
              const pctText = m.percentage != null ? `${m.percentage}%` : `M${idx + 1}`;
              doc
                .roundedRect(margin + 12, cardY + 8, pctBadgeW, 16, 3)
                .fillAndStroke(brandLight, "#C7D2FE");

              doc
                .fillColor(brandIndigo)
                .fontSize(7.5)
                .font("Helvetica-Bold")
                .text(pctText, margin + 12, cardY + 12.5, {
                  width: pctBadgeW,
                  align: "center",
                });

              // Milestone Title
              doc
                .fillColor(textDark)
                .fontSize(9)
                .font("Helvetica-Bold")
                .text(m.title, margin + 66, cardY + 11.5, {
                  width: contentWidth - 220,
                  ellipsis: true,
                });

              // Due Date / Timing (Right)
              let dateStr = "";
              if (m.dueDate) {
                dateStr = `Due: ${new Date(m.dueDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
              }
              if (dateStr) {
                doc
                  .fillColor(brandIndigo)
                  .fontSize(7.5)
                  .font("Helvetica-Bold")
                  .text(dateStr, margin + contentWidth - 160, cardY + 12, {
                    width: 148,
                    align: "right",
                  });
              }

              // Description if present
              if (m.description) {
                doc
                  .fillColor(textMuted)
                  .fontSize(7.5)
                  .font("Helvetica")
                  .text(m.description, margin + 66, cardY + 26, {
                    width: contentWidth - 140,
                    lineGap: 1.5,
                  });
              }

              doc.y = cardY + cardH + 8;
              doc.x = margin;
            });
            doc.y += 4;
          }

          if (data.paymentTerms) {
            ensureSpace(32);
            doc
              .fillColor(textDark)
              .fontSize(8.5)
              .font("Helvetica-Bold")
              .text("Payment Terms & Conditions:", margin, doc.y, { width: contentWidth });

            doc
              .fillColor(textMuted)
              .fontSize(7.5)
              .font("Helvetica")
              .text(data.paymentTerms, margin, doc.y + 2, {
                width: contentWidth,
                lineGap: 2,
              });
            doc.y += 8;
            doc.x = margin;
          }
        }

        // ═════════════════════════════════════════════════════════════════════
        // 9. IMPORTANT NOTES, POLICIES & TERMS
        // ═════════════════════════════════════════════
        const importantNotesList = data.proposalItems?.filter((p) => p.type === "IMPORTANT_NOTE") || [];
        if (data.cancellationPolicy || data.terms || data.privacyPolicy || data.importantNotes || importantNotesList.length > 0) {
          drawSectionHeader("Important Notes & Booking Policies", "Key guidelines, advisory notes and terms");

          if (data.importantNotes || importantNotesList.length > 0) {
            ensureSpace(28);
            doc
              .fillColor(textDark)
              .fontSize(8.5)
              .font("Helvetica-Bold")
              .text("Important Travel Advisories:", margin, doc.y, { width: contentWidth });

            if (data.importantNotes) {
              doc
                .fillColor(textMuted)
                .fontSize(7.5)
                .font("Helvetica")
                .text(data.importantNotes, margin, doc.y + 2, {
                  width: contentWidth,
                  lineGap: 2,
                });
              doc.y += 4;
            }

            importantNotesList.forEach((n) => {
              doc
                .fillColor(textMuted)
                .fontSize(7.5)
                .font("Helvetica")
                .text(`•  ${n.title}${n.description ? `: ${n.description}` : ""}`, margin + 6, doc.y + 2, {
                  width: contentWidth - 12,
                  lineGap: 1.8,
                });
              doc.y += 2;
            });
            doc.y += 6;
            doc.x = margin;
          }

          if (data.cancellationPolicy) {
            ensureSpace(28);
            doc
              .fillColor(textDark)
              .fontSize(8.5)
              .font("Helvetica-Bold")
              .text("Cancellation Policy:", margin, doc.y, { width: contentWidth });

            doc
              .fillColor(textMuted)
              .fontSize(7.5)
              .font("Helvetica")
              .text(data.cancellationPolicy, margin, doc.y + 2, {
                width: contentWidth,
                lineGap: 2,
              });
            doc.y += 6;
            doc.x = margin;
          }

          if (data.terms) {
            ensureSpace(28);
            doc
              .fillColor(textDark)
              .fontSize(8.5)
              .font("Helvetica-Bold")
              .text("Terms & Conditions:", margin, doc.y, { width: contentWidth });

            doc
              .fillColor(textMuted)
              .fontSize(7.5)
              .font("Helvetica")
              .text(data.terms, margin, doc.y + 2, {
                width: contentWidth,
                lineGap: 2,
              });
            doc.y += 6;
            doc.x = margin;
          }

          if (data.privacyPolicy) {
            ensureSpace(28);
            doc
              .fillColor(textDark)
              .fontSize(8.5)
              .font("Helvetica-Bold")
              .text("Privacy Policy:", margin, doc.y, { width: contentWidth });

            doc
              .fillColor(textMuted)
              .fontSize(7.5)
              .font("Helvetica")
              .text(data.privacyPolicy, margin, doc.y + 2, {
                width: contentWidth,
                lineGap: 2,
              });
            doc.y += 8;
            doc.x = margin;
          }
        }

        // ═════════════════════════════════════════════════════════════════════
        // 9B. PACKAGE OPTIONS COMPARISON (Customer-Safe: no costs or markup)
        // ═════════════════════════════════════════════════════════════════════
        if (data.packageOptions && data.packageOptions.length > 0) {
          drawSectionHeader("PACKAGE OPTIONS", "Compare available tier options and select your preferred package");
          for (const opt of data.packageOptions) {
            const optLabel = opt.title || opt.packageType;
            const itemNames = (opt.items || []).map((i) => i.name).filter(Boolean).join(", ");
            const boxH = itemNames ? 54 : 38;
            ensureSpace(boxH + 10);
            const boxY = doc.y;
            doc
              .roundedRect(margin, boxY, contentWidth, boxH, 6)
              .fillAndStroke(opt.isAccepted ? "#ECFDF5" : "#F8FAFC", opt.isAccepted ? "#10B981" : borderLight);
            doc
              .fillColor(brandDark)
              .fontSize(9.5)
              .font("Helvetica-Bold")
              .text(`${optLabel}${opt.isAccepted ? "  [ACCEPTED]" : ""}`, margin + 12, boxY + 10, {
                width: contentWidth - 150,
              });
            doc
              .fillColor(opt.isAccepted ? "#047857" : brandDark)
              .fontSize(10.5)
              .font("Helvetica-Bold")
              .text(formatPdfCurrency(Number(opt.finalAmount || 0), data.currency || "INR"), margin + contentWidth - 140, boxY + 10, {
                width: 128,
                align: "right",
              });
            if (itemNames) {
              doc
                .fillColor(textMuted)
                .fontSize(7.5)
                .font("Helvetica")
                .text(itemNames, margin + 12, boxY + 26, {
                  width: contentWidth - 24,
                  height: 22,
                  ellipsis: true,
                });
            }
            doc.y = boxY + boxH + 8;
          }
        }

        // ═════════════════════════════════════════════════════════════════════
        // 10. FINAL QUOTATION AMOUNT (THE ONLY MONETARY SECTION IN PDF)
        // ═════════════════════════════════════════════
        ensureSpace(64);
        doc.y += 14;
        const totalCardY = doc.y;
        const totalCardH = 54;
        doc
          .roundedRect(margin, totalCardY, contentWidth, totalCardH, 8)
          .fill(brandDark);

        doc
          .fillColor("#A5B4FC")
          .fontSize(7.5)
          .font("Helvetica-Bold")
          .text("FINAL PROPOSAL PRICE", margin + 16, totalCardY + 12);

        doc
          .fillColor("#FFFFFF")
          .fontSize(10.5)
          .font("Helvetica-Bold")
          .text("Total Final Quotation Amount", margin + 16, totalCardY + 26);

        // Format single monetary value cleanly (e.g. INR 1,05,052.50) without Unicode corruption
        const formattedFinalAmount = formatPdfCurrency(effectiveFinalAmount, data.currency || "INR");

        doc
          .fillColor("#34D399") // Emerald 400
          .fontSize(18)
          .font("Helvetica-Bold")
          .text(formattedFinalAmount, margin + 160, totalCardY + 14, {
            width: contentWidth - 176,
            align: "right",
          });

        const basisTravelerCount = data.trip?.travelers?.length;
        let travelerBasisText = "Total all-inclusive package price";
        if (basisTravelerCount && basisTravelerCount > 0) {
          travelerBasisText = `Total all-inclusive package price for ${basisTravelerCount} ${basisTravelerCount === 1 ? "traveler" : "travelers"}`;
        }

        doc
          .fillColor("#C7D2FE")
          .fontSize(7.5)
          .font("Helvetica")
          .text(`${travelerBasisText} (${data.currency || "INR"})`, margin + 80, totalCardY + 36, {
            width: contentWidth - 96,
            align: "right",
          });

        doc.y = totalCardY + totalCardH + 12;
        doc.x = margin;

        // ═════════════════════════════════════════════════════════════════════
        // 11. GLOBAL FOOTER ON ALL PAGES
        // ═════════════════════════════════════════════
        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
          doc.switchToPage(i);
          const origBottomMargin = doc.page.margins.bottom;
          doc.page.margins.bottom = 0;

          try {
            const footerY = pageHeight - 26;

            // Top footer border
            doc
              .strokeColor(borderLight)
              .lineWidth(0.75)
              .moveTo(margin, footerY)
              .lineTo(margin + contentWidth, footerY)
              .stroke();

            // Left: Agency details
            const agencyContact = [
              agencyName,
              data.agency?.phone,
              data.agency?.email,
            ]
              .filter(Boolean)
              .join("   |   ");

            doc
              .fillColor(textLight)
              .fontSize(7)
              .font("Helvetica")
              .text(agencyContact, margin, footerY + 5, {
                width: contentWidth - 90,
                ellipsis: true,
              });

            // Right: Page number
            doc
              .fillColor(textLight)
              .fontSize(7)
              .font("Helvetica")
              .text(`Page ${i + 1} of ${range.count}`, margin + contentWidth - 80, footerY + 5, {
                width: 80,
                align: "right",
              });
          } finally {
            doc.page.margins.bottom = origBottomMargin;
          }
        }

        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }
}

export const quotationPdfService = new QuotationPdfService();
