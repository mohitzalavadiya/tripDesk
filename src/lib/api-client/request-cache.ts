export const CACHE_TTL = {
  STABLE: 120_000,
  OPERATIONAL: 30_000,
  FINANCIAL: 30_000,
} as const;

interface CacheEntry<T = unknown> {
  data: T;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 300;
const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();
let activeCacheScope: string | null = null;

export function setApiCacheScope(scope: string | null) {
  if (activeCacheScope !== scope) {
    responseCache.clear();
    inFlightRequests.clear();
    activeCacheScope = scope;
  }
}

function pruneExpired(now: number) {
  for (const [k, entry] of responseCache.entries()) {
    if (entry.expiresAt <= now) {
      responseCache.delete(k);
    }
  }
  while (responseCache.size > MAX_CACHE_ENTRIES) {
    const oldest = responseCache.keys().next().value;
    if (!oldest) break;
    responseCache.delete(oldest);
  }
}

export function invalidateApiCache(prefixes?: string[]) {
  if (!prefixes || prefixes.length === 0) {
    responseCache.clear();
    return;
  }
  for (const key of Array.from(responseCache.keys())) {
    if (prefixes.some((p) => key.startsWith(p))) {
      responseCache.delete(key);
    }
  }
}

export async function cachedFetchJson<T>(
  url: string,
  options: {
    ttlMs?: number;
    bypassCache?: boolean;
    fetcher: () => Promise<T>;
  }
): Promise<T> {
  const ttlMs = options.ttlMs ?? CACHE_TTL.OPERATIONAL;
  const now = Date.now();

  if (!options.bypassCache && ttlMs > 0) {
    const cached = responseCache.get(url);
    if (cached && cached.expiresAt > now) {
      return cached.data as T;
    }
  }

  const existingInFlight = inFlightRequests.get(url);
  if (existingInFlight && !options.bypassCache) {
    return existingInFlight as Promise<T>;
  }

  const promise = options
    .fetcher()
    .then((data) => {
      if (ttlMs > 0) {
        pruneExpired(Date.now());
        responseCache.set(url, {
          data,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return data;
    })
    .finally(() => {
      inFlightRequests.delete(url);
    });

  inFlightRequests.set(url, promise);
  return promise;
}
