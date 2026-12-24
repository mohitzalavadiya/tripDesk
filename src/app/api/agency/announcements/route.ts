import {
  apiSuccess,
  handleApiError,
  requireMemberReadAccess,
} from "@/lib/api";
import prisma from "@/lib/prisma";

export const dynamic = "force-dynamic";

export interface AgencyAnnouncementItem {
  id: string;
  title: string;
  message: string;
  type: "INFO" | "WARNING" | "CRITICAL" | "MAINTENANCE" | "FEATURE";
  createdAt: string;
  updatedAt: string;
}

const SEVERITY_RANK: Record<string, number> = {
  CRITICAL: 0,
  MAINTENANCE: 1,
  WARNING: 2,
  FEATURE: 3,
  INFO: 4,
};

/**
 * GET /api/agency/announcements
 * Authenticated read-only endpoint for Agency Owner & Staff.
 * Returns active, in-window PlatformAnnouncement records sorted by severity and publication date.
 */
export async function GET() {
  try {
    await requireMemberReadAccess();
    const now = new Date();

    const announcements = await prisma.platformAnnouncement.findMany({
      where: {
        status: "ACTIVE",
        startAt: { lte: now },
        OR: [{ endAt: null }, { endAt: { gte: now } }],
      },
      orderBy: [{ createdAt: "desc" }],
      select: {
        id: true,
        title: true,
        message: true,
        type: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const items: AgencyAnnouncementItem[] = announcements.map((a) => ({
      id: a.id,
      title: a.title,
      message: a.message,
      type: (a.type as AgencyAnnouncementItem["type"]) || "INFO",
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    }));

    items.sort((a, b) => {
      const rankA = SEVERITY_RANK[a.type] ?? 99;
      const rankB = SEVERITY_RANK[b.type] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return apiSuccess({ announcements: items });
  } catch (error) {
    return handleApiError(error);
  }
}
