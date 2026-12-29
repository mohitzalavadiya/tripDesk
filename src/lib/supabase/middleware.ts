import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { normalizeSupabaseUrl } from "./normalize";

/**
 * UI page routes temporarily hidden from user access.
 * Original pages, APIs, services, and database models remain preserved.
 */
export const HIDDEN_PAGE_ROUTES = ["/activities", "/suppliers", "/invoices"] as const;

export function isHiddenPagePath(pathname: string): boolean {
  const normalized =
    pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return HIDDEN_PAGE_ROUTES.some(
    (route) => normalized === route || normalized.startsWith(`${route}/`)
  );
}

interface CapturedCookie {
  name: string;
  value: string;
  options?: CookieOptions;
}

interface RefreshedSessionEntry {
  cookies: CapturedCookie[];
  expiresAt: number;
}

const AUTH_COOKIE_PATTERN = /^sb-.*-auth-token(?:\.\d+)?$/;

export function getProjectRefFromUrl(supabaseUrl?: string): string | null {
  if (!supabaseUrl) return null;
  try {
    const hostname = new URL(supabaseUrl).hostname;
    const ref = hostname.split(".")[0];
    return ref || null;
  } catch {
    return null;
  }
}

export function isProjectAuthCookie(name: string, supabaseUrl?: string): boolean {
  const ref = getProjectRefFromUrl(supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (ref) {
    return name === `sb-${ref}-auth-token` || name.startsWith(`sb-${ref}-auth-token.`);
  }
  return AUTH_COOKIE_PATTERN.test(name);
}
const REFRESH_CONCURRENCY_WINDOW_MS = 15_000;
const NEAR_EXPIRY_WINDOW_MS = 110_000;
const MAX_REFRESH_CACHE_ENTRIES = 500;

const inFlightSessionRefreshes = new Map<string, Promise<RefreshedSessionEntry | null>>();
const refreshedSessionCache = new Map<string, RefreshedSessionEntry>();
const invalidatedFingerprints = new Map<string, number>();

export function resetMiddlewareAuthCacheForTesting() {
  inFlightSessionRefreshes.clear();
  refreshedSessionCache.clear();
  invalidatedFingerprints.clear();
}

function pruneRefreshedCache(now: number) {
  for (const [key, entry] of refreshedSessionCache.entries()) {
    if (entry.expiresAt <= now) {
      refreshedSessionCache.delete(key);
    }
  }
  while (refreshedSessionCache.size > MAX_REFRESH_CACHE_ENTRIES) {
    const oldestKey = refreshedSessionCache.keys().next().value;
    if (!oldestKey) break;
    refreshedSessionCache.delete(oldestKey);
  }
  for (const [key, expiresAt] of invalidatedFingerprints.entries()) {
    if (expiresAt <= now) {
      invalidatedFingerprints.delete(key);
    }
  }
  while (invalidatedFingerprints.size > MAX_REFRESH_CACHE_ENTRIES) {
    const oldestKey = invalidatedFingerprints.keys().next().value;
    if (!oldestKey) break;
    invalidatedFingerprints.delete(oldestKey);
  }
}

function decodeBase64UrlToString(input: string): string | null {
  try {
    const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    if (typeof Buffer !== "undefined") {
      return Buffer.from(padded, "base64").toString("utf8");
    }
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function extractSessionExpiresAtMs(authCookies: Array<{ name: string; value: string }>): number | null {
  if (authCookies.length === 0) return null;

  // Group chunks by base cookie name so unrelated cookie prefixes are never concatenated
  const grouped = new Map<string, Array<{ name: string; value: string }>>();
  for (const cookie of authCookies) {
    const baseName = cookie.name.replace(/\.\d+$/, "");
    const list = grouped.get(baseName);
    if (list) {
      list.push(cookie);
    } else {
      grouped.set(baseName, [cookie]);
    }
  }

  let earliestValidExpMs: number | null = null;

  for (const group of grouped.values()) {
    const sorted = [...group].sort((a, b) => {
      const aMatch = a.name.match(/\.(\d+)$/);
      const bMatch = b.name.match(/\.(\d+)$/);
      if (!aMatch && !bMatch) return a.name.localeCompare(b.name);
      if (!aMatch) return -1;
      if (!bMatch) return 1;
      return Number(aMatch[1]) - Number(bMatch[1]);
    });

    const combined = sorted.map((c) => c.value).join("");
    if (!combined) return null;

    const rawJson = combined.startsWith("base64-")
      ? decodeBase64UrlToString(combined.slice("base64-".length))
      : combined;
    if (!rawJson) return null;

    try {
      const parsed = JSON.parse(rawJson);
      if (typeof parsed?.expires_at === "number" && Number.isFinite(parsed.expires_at)) {
        const expMs = parsed.expires_at * 1000;
        earliestValidExpMs = earliestValidExpMs === null ? expMs : Math.min(earliestValidExpMs, expMs);
      } else {
        return null;
      }
    } catch {
      return null;
    }
  }

  return earliestValidExpMs;
}

async function computeAuthFingerprint(
  authCookies: Array<{ name: string; value: string }>
): Promise<string | null> {
  if (authCookies.length === 0 || !globalThis.crypto?.subtle) return null;

  const normalizedPairs = [...authCookies]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => [c.name, c.value]);
  const serialized = JSON.stringify(normalizedPairs);

  const bytes = new TextEncoder().encode(serialized);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function applyCookiesToRequestAndResponse(
  request: NextRequest,
  cookiesToApply: CapturedCookie[],
  capturedMap: Map<string, CapturedCookie>
): NextResponse {
  cookiesToApply.forEach(({ name, value, options }) => {
    if (!value || options?.maxAge === 0) {
      request.cookies.delete(name);
    } else {
      request.cookies.set(name, value);
    }
    capturedMap.set(name, { name, value, options });
  });

  const nextResponse = NextResponse.next({
    request,
  });

  for (const cookie of capturedMap.values()) {
    nextResponse.cookies.set(cookie.name, cookie.value, cookie.options);
  }

  return nextResponse;
}

export interface UpdateSessionDependencies {
  createServerClientFn?: typeof createServerClient;
}

export async function updateSession(
  request: NextRequest,
  deps?: UpdateSessionDependencies
) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!rawUrl || !supabaseAnonKey) {
    return supabaseResponse;
  }

  const supabaseUrl = normalizeSupabaseUrl(rawUrl);
  const serverClientFactory = deps?.createServerClientFn ?? createServerClient;
  const pathname = request.nextUrl.pathname;
  const isLogoutRoute = pathname.startsWith("/api/auth/logout");

  const incomingAuthCookies = request.cookies
    .getAll()
    .filter((c) => isProjectAuthCookie(c.name));
  const fingerprint = await computeAuthFingerprint(incomingAuthCookies);

  if (isLogoutRoute && fingerprint) {
    refreshedSessionCache.delete(fingerprint);
    invalidatedFingerprints.set(fingerprint, Date.now() + REFRESH_CONCURRENCY_WINDOW_MS);
  }

  const capturedCookies = new Map<string, CapturedCookie>();
  const expiresAtMs = extractSessionExpiresAtMs(incomingAuthCookies);
  const isNearExpiryOrUnreadable =
    incomingAuthCookies.length > 0 &&
    (expiresAtMs === null || expiresAtMs - Date.now() <= NEAR_EXPIRY_WINDOW_MS);

  const runGetUser = async (): Promise<{
    user: { id: string; email?: string } | null;
  }> => {
    const supabase = serverClientFactory(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          supabaseResponse = applyCookiesToRequestAndResponse(
            request,
            cookiesToSet,
            capturedCookies
          );
        },
      },
    });

    // IMPORTANT: Avoid writing any logic between createServerClient and
    // supabase.auth.getUser(). A simple mistake could make it very hard to debug
    // issues with users being randomly logged out.
    const {
      data: { user },
    } = await supabase.auth.getUser();

    return { user };
  };

  let user: { id: string; email?: string } | null = null;

  if (fingerprint && !isLogoutRoute) {
    const now = Date.now();
    pruneRefreshedCache(now);

    const isInvalidated = (invalidatedFingerprints.get(fingerprint) ?? 0) > now;
    const cached = isInvalidated ? undefined : refreshedSessionCache.get(fingerprint);
    if (cached && cached.expiresAt > now) {
      supabaseResponse = applyCookiesToRequestAndResponse(
        request,
        cached.cookies,
        capturedCookies
      );
      ({ user } = await runGetUser());
    } else if (!isInvalidated && inFlightSessionRefreshes.has(fingerprint)) {
      const leaderResult = await inFlightSessionRefreshes.get(fingerprint)!;
      const invalidatedAfterWait = (invalidatedFingerprints.get(fingerprint) ?? 0) > Date.now();
      if (!invalidatedAfterWait && leaderResult && leaderResult.cookies.length > 0) {
        supabaseResponse = applyCookiesToRequestAndResponse(
          request,
          leaderResult.cookies,
          capturedCookies
        );
        ({ user } = await runGetUser());
      } else {
        ({ user } = await runGetUser());
      }
    } else if (!isInvalidated && isNearExpiryOrUnreadable) {
      let resolveLeader!: (value: RefreshedSessionEntry | null) => void;
      const leaderPromise = new Promise<RefreshedSessionEntry | null>((resolve) => {
        resolveLeader = resolve;
      });
      inFlightSessionRefreshes.set(fingerprint, leaderPromise);

      try {
        ({ user } = await runGetUser());
        const nowAfter = Date.now();
        const invalidatedDuringRefresh = (invalidatedFingerprints.get(fingerprint) ?? 0) > nowAfter;
        const hasValidRotatedCookies =
          !invalidatedDuringRefresh &&
          Boolean(user) &&
          Array.from(capturedCookies.values()).some(
            (c) => isProjectAuthCookie(c.name) && Boolean(c.value) && c.options?.maxAge !== 0
          );

        if (hasValidRotatedCookies) {
          const entry: RefreshedSessionEntry = {
            cookies: Array.from(capturedCookies.values()),
            expiresAt: nowAfter + REFRESH_CONCURRENCY_WINDOW_MS,
          };
          refreshedSessionCache.set(fingerprint, entry);
          pruneRefreshedCache(nowAfter);
          resolveLeader(entry);
        } else {
          resolveLeader(null);
        }
      } catch (err) {
        resolveLeader(null);
        throw err;
      } finally {
        inFlightSessionRefreshes.delete(fingerprint);
      }
    } else {
      ({ user } = await runGetUser());
      const nowAfter = Date.now();
      const invalidatedDuringGet = (invalidatedFingerprints.get(fingerprint) ?? 0) > nowAfter;
      const hasValidRotatedCookies =
        !invalidatedDuringGet &&
        Boolean(user) &&
        Array.from(capturedCookies.values()).some(
          (c) => isProjectAuthCookie(c.name) && Boolean(c.value) && c.options?.maxAge !== 0
        );
      if (hasValidRotatedCookies) {
        refreshedSessionCache.set(fingerprint, {
          cookies: Array.from(capturedCookies.values()),
          expiresAt: nowAfter + REFRESH_CONCURRENCY_WINDOW_MS,
        });
        pruneRefreshedCache(nowAfter);
      }
    }
  } else {
    ({ user } = await runGetUser());
  }

  // If authentication failed or Supabase cleared auth cookies, ensure any cached entry is evicted
  if (
    fingerprint &&
    (!user ||
      (Array.from(capturedCookies.values()).some(
        (c) => isProjectAuthCookie(c.name) && (!c.value || c.options?.maxAge === 0)
      ) &&
        !Array.from(capturedCookies.values()).some(
          (c) => isProjectAuthCookie(c.name) && Boolean(c.value) && c.options?.maxAge !== 0
        )))
  ) {
    refreshedSessionCache.delete(fingerprint);
  }

  // Define public routes that unauthenticated users can access
  const isPublicRoute =
    pathname === "/" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname === "/api/health" ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/accept-invitation") || // Staff invitation acceptance flow
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/verify-email") ||
    pathname.startsWith("/auth/callback") ||
    pathname.startsWith("/q/") || // Public quotation link
    pathname.startsWith("/trip/") || // Public trip portal
    pathname.startsWith("/b/") || // Public booking token
    pathname.startsWith("/customer/") || // Customer self-service portal
    pathname.startsWith("/api/auth") || // Auth callbacks
    pathname.startsWith("/api/trips/public") || // Public trip & feedback endpoints
    pathname.startsWith("/api/quotations/public") || // Public quotation endpoints
    pathname.startsWith("/api/bookings/public") || // Public booking endpoints
    pathname.startsWith("/api/customer/") || // Customer authenticated API
    pathname === "/api/subscription/plans" || // Public subscription plans catalog
    pathname === "/api/team/invitations/verify" || // Public invitation token verification
    pathname === "/api/team/invitations/accept" || // Public invitation onboarding acceptance
    pathname === "/api/integrations/meta/process" || // CRON_SECRET-authenticated Meta lead worker
    pathname.startsWith("/api/webhooks/"); // Webhook endpoints

  // Handle unauthenticated requests
  if (!user && !isPublicRoute) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "UNAUTHORIZED",
            message: "Authentication required to access this endpoint.",
          },
        },
        { status: 401 }
      );
    }

    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirectTo", pathname);
    return NextResponse.redirect(url);
  }

  // Redirect authenticated users away from login/signup to root (which dispatches to /admin or /dashboard by role)
  if (user && (pathname === "/login" || pathname === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  // Prevent direct URL access to hidden pages (/activities, /suppliers, /invoices and nested routes)
  if (user && isHiddenPagePath(pathname)) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return supabaseResponse;
}
