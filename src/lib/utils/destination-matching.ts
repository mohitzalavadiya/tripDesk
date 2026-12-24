/**
 * Resolves ordered Destination IDs from a comma-separated destination summary string
 * using case-insensitive exact name matching against active agency destinations.
 */
export function matchDestinationIdsFromText(
  destinationText: string | null | undefined,
  destinations: ReadonlyArray<{ id: string; name: string }>
): string[] {
  const trimmed = destinationText?.trim();
  if (!trimmed || destinations.length === 0) return [];

  const byLowerName = new Map<string, string>();
  for (const dest of destinations) {
    const normalized = dest.name.trim().toLowerCase();
    if (normalized && !byLowerName.has(normalized)) {
      byLowerName.set(normalized, dest.id);
    }
  }

  const exactId = byLowerName.get(trimmed.toLowerCase());
  if (exactId) return [exactId];

  const seen = new Set<string>();
  const matchedIds: string[] = [];
  for (const part of trimmed.split(",")) {
    const id = byLowerName.get(part.trim().toLowerCase());
    if (id && !seen.has(id)) {
      seen.add(id);
      matchedIds.push(id);
    }
  }
  return matchedIds;
}

/**
 * Formats an ordered list of Destination IDs into a comma-separated summary string.
 */
export function formatDestinationSummaryFromIds(
  destinationIds: ReadonlyArray<string>,
  destinations: ReadonlyArray<{ id: string; name: string }>
): string {
  if (destinationIds.length === 0 || destinations.length === 0) return "";
  const byId = new Map(destinations.map((d) => [d.id, d.name]));
  return destinationIds
    .map((id) => byId.get(id))
    .filter((name): name is string => Boolean(name))
    .join(", ");
}
