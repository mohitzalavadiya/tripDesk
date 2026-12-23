import { handleApiError } from "@/lib/api";
import {
  getRateLimitHeaders,
  getTrustedClientIp,
  limitEndpoint,
} from "@/lib/security/rate-limiter";
import { quotationPdfService } from "@/lib/services/quotation-pdf-service";
import { quotationService } from "@/lib/services/quotation-service";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ token: string }>;
}

/**
 * GET /api/quotations/public/[token]/pdf
 * Public customer endpoint to download a PDF proposal using the shareToken.
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;
    if (!token || typeof token !== "string" || !token.trim()) {
      return NextResponse.json(
        { success: false, error: "Quotation token is required." },
        { status: 400 }
      );
    }

    // Rate limiting: 60 requests per minute per IP (fail-open)
    const clientIp = getTrustedClientIp(request);
    const rateLimitResult = await limitEndpoint("public-read", clientIp, request);

    if (!rateLimitResult.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many requests. Please try again later." },
        { status: 429, headers: getRateLimitHeaders(rateLimitResult) }
      );
    }

    const quotation = await quotationService.getPublicQuotationByToken(token);

    if (!quotation) {
      return NextResponse.json(
        { success: false, error: "Quotation proposal not found or link has expired." },
        { status: 404, headers: getRateLimitHeaders(rateLimitResult) }
      );
    }

    // Generate sanitized PDF
    const pdfBuffer = await quotationPdfService.generateQuotationPdf({
      quotationNumber: quotation.quotationNumber,
      version: quotation.version,
      title: quotation.title || `Proposal for ${quotation.trip.title}`,
      proposalSubtitle: quotation.proposalSubtitle,
      currency: quotation.currency,
      finalAmount: Number(quotation.finalAmount || 0),
      validUntil: quotation.validUntil,
      customerMessage: quotation.customerMessage,
      inclusionsIntro: quotation.inclusionsIntro,
      exclusionsIntro: quotation.exclusionsIntro,
      paymentTerms: quotation.paymentTerms,
      cancellationPolicy: quotation.cancellationPolicy,
      importantNotes: quotation.importantNotes,
      terms: quotation.terms,
      privacyPolicy: quotation.privacyPolicy,
      agency: quotation.agency,
      customer: quotation.customer,
      trip: {
        title: quotation.trip.title,
        tripNumber: quotation.trip.tripNumber,
        startDate: quotation.trip.startDate,
        endDate: quotation.trip.endDate,
        travelers: quotation.trip.travelers,
        destinations: (quotation.trip as any).tripDestinations?.map((td: any) => ({
          id: td.id,
          sequence: td.sequence,
          name: td.destination?.name || td.name || "Destination",
        })),
        itineraryItems: quotation.trip.itineraryItems,
        hotels: quotation.trip.tripHotels?.map((th) => ({
          id: th.id,
          name: th.hotel?.name || "Selected Hotel",
          city: th.hotel?.city || null,
          roomType: th.roomType,
          mealPlan: th.mealPlan || null,
          checkIn: th.checkIn,
          checkOut: th.checkOut,
          nights: Math.max(1, Math.round((new Date(th.checkOut).getTime() - new Date(th.checkIn).getTime()) / (1000 * 60 * 60 * 24))),
          rooms: th.rooms || 1,
          notes: th.notes || null,
        })),
        vehicles: quotation.trip.tripVehicles?.map((tv) => ({
          id: tv.id,
          name: tv.vehicleName || tv.vehicle?.name || "Private Transport",
          type: tv.vehicleType || tv.vehicle?.type || null,
          capacity: tv.vehicle?.capacity || null,
          startDate: tv.startDate || null,
          endDate: tv.endDate || null,
          notes: tv.notes || null,
        })),
        activities: quotation.trip.tripActivities?.map((ta) => ({
          id: ta.id,
          name: ta.name || ta.activity?.name || "Sightseeing Excursion",
          city: ta.activity?.location || null,
          date: ta.date || null,
          description: ta.description || null,
          notes: ta.notes || null,
          type: ta.type || null,
        })),
      },
      tier: quotation.tier,
      packageOptions: (quotation.packageOptions || []).map((opt) => ({
        id: opt.id,
        packageType: opt.packageType,
        title: opt.title,
        description: opt.description,
        finalAmount: Number(opt.finalAmount || 0),
        isAccepted: opt.isAccepted,
        items: (opt.items || []).map((i) => ({
          name: i.name,
          type: i.type,
          description: i.description,
        })),
      })),
      proposalItems: quotation.proposalItems as any,
      paymentMilestones: quotation.paymentMilestones,
    });

    const safeRef = quotation.quotationNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `YourTravelDesk-Proposal-${safeRef}-v${quotation.version}.pdf`;

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${filename}"`,
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
        ...getRateLimitHeaders(rateLimitResult),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
