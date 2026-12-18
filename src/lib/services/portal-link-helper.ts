import { prisma } from "@/lib/prisma";
import "server-only";

/**
 * Resolves the active, non-revoked PublicShareLink path for a customer trip.
 * Never mints new tokens implicitly; returns null when no active share link exists.
 */
export async function resolveActiveTripPortalUrl(
  agencyId: string,
  tripId: string | null | undefined,
  sectionHash?: string
): Promise<string | null> {
  if (!agencyId || !tripId || !prisma?.publicShareLink?.findFirst) return null;

  const shareLink = await prisma.publicShareLink.findFirst({
    where: {
      agencyId,
      tripId,
      status: "ACTIVE",
      revokedAt: null,
    },
    orderBy: { createdAt: "desc" },
    select: { tokenHash: true },
  });

  if (!shareLink?.tokenHash) return null;
  return `/trip/${shareLink.tokenHash}${sectionHash || ""}`;
}
