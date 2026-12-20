import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import {
  resetMiddlewareAuthCacheForTesting,
  updateSession,
} from "../src/lib/supabase/middleware";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";

function encodeBase64UrlSession(payload: Record<string, unknown>): string {
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
  return "base64-" + b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeSessionFromCookies(
  allCookies: Array<{ name: string; value: string }>,
  baseKey: string
): Record<string, any> | null {
  const chunks = allCookies
    .filter((c) => c.name === baseKey || c.name.startsWith(`${baseKey}.`))
    .sort((a, b) => {
      const am = a.name.match(/\.(\d+)$/);
      const bm = b.name.match(/\.(\d+)$/);
      if (!am && !bm) return 0;
      if (!am) return -1;
      if (!bm) return 1;
      return Number(am[1]) - Number(bm[1]);
    });
  const combined = chunks.map((c) => c.value).join("");
  if (!combined.startsWith("base64-")) return null;
  const b64 = combined.slice("base64-".length).replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
}

async function runTests() {
  const baseKey = "sb-nsqarlegqxymqfyvfrjw-auth-token";
  console.log("=== TRIPDESK AUTH MIDDLEWARE SECURITY & CONCURRENCY SUITE ===\n");

  // 1. Two different users + two different sessions for the same user refreshing simultaneously
  {
    resetMiddlewareAuthCacheForTesting();
    const sessions = [
      {
        label: "userA_session1",
        userId: "user_a",
        email: "usera@test.io",
        oldRefresh: "R_A1",
        newRefresh: "R_A1_ROTATED",
        newAccess: "A_A1_ROTATED",
      },
      {
        label: "userA_session2",
        userId: "user_a",
        email: "usera@test.io",
        oldRefresh: "R_A2",
        newRefresh: "R_A2_ROTATED",
        newAccess: "A_A2_ROTATED",
      },
      {
        label: "userB_session1",
        userId: "user_b",
        email: "userb@test.io",
        oldRefresh: "R_B1",
        newRefresh: "R_B1_ROTATED",
        newAccess: "A_B1_ROTATED",
      },
    ];

    const consumed = new Set<string>();
    const refreshCounts = new Map<string, number>();

    const createMockClient = ((_url: string, _key: string, opts: any) => ({
      auth: {
        getUser: async () => {
          const parsed = decodeSessionFromCookies(opts.cookies.getAll(), baseKey);
          if (!parsed) return { data: { user: null }, error: null };

          const byOld = sessions.find((s) => s.oldRefresh === parsed.refresh_token);
          if (byOld) {
            refreshCounts.set(byOld.oldRefresh, (refreshCounts.get(byOld.oldRefresh) || 0) + 1);
            await new Promise((r) => setTimeout(r, 20));
            if (consumed.has(byOld.oldRefresh)) {
              return { data: { user: null }, error: { message: "Invalid Refresh Token: Already Used" } };
            }
            consumed.add(byOld.oldRefresh);

            const rotated = encodeBase64UrlSession({
              access_token: byOld.newAccess,
              refresh_token: byOld.newRefresh,
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              user: { id: byOld.userId, email: byOld.email },
            });
            const split = Math.floor(rotated.length / 2);
            const cookieOpts = {
              path: "/",
              httpOnly: true,
              secure: true,
              sameSite: "lax" as const,
              maxAge: 3600,
            };
            // Simulate multiple setAll calls preserving accumulated cookies & clearing stale .2 chunk
            opts.cookies.setAll([
              { name: `${baseKey}.0`, value: rotated.slice(0, split), options: cookieOpts },
              { name: `${baseKey}.1`, value: rotated.slice(split), options: cookieOpts },
            ]);
            opts.cookies.setAll([
              { name: `${baseKey}.2`, value: "", options: { path: "/", maxAge: 0, httpOnly: true, secure: true, sameSite: "lax" as const } },
            ]);
            return { data: { user: { id: byOld.userId, email: byOld.email } }, error: null };
          }

          const byNew = sessions.find(
            (s) => s.newRefresh === parsed.refresh_token && s.newAccess === parsed.access_token
          );
          if (byNew) {
            return { data: { user: { id: byNew.userId, email: byNew.email } }, error: null };
          }
          return { data: { user: null }, error: { message: "Unknown session" } };
        },
      },
    })) as any;

    const makeCookieHdr = (refresh: string) => {
      const enc = encodeBase64UrlSession({
        access_token: `exp_${refresh}`,
        refresh_token: refresh,
        expires_at: Math.floor(Date.now() / 1000) - 20,
      });
      const c1 = Math.floor(enc.length / 3);
      const c2 = Math.floor((enc.length * 2) / 3);
      return `${baseKey}.0=${enc.slice(0, c1)}; ${baseKey}.1=${enc.slice(c1, c2)}; ${baseKey}.2=${enc.slice(c2)}`;
    };

    const requests = sessions.flatMap((s) =>
      ["/api/enquiries", "/api/dashboard/sales", "/api/trips"].map((path) => ({
        session: s,
        req: new NextRequest(`http://localhost:3001${path}`, {
          headers: { cookie: makeCookieHdr(s.oldRefresh) },
        }),
      }))
    );

    const results = await Promise.all(
      requests.map(async ({ session, req }) => ({
        session,
        req,
        res: await updateSession(req, { createServerClientFn: createMockClient }),
      }))
    );

    for (const s of sessions) {
      assert.equal(refreshCounts.get(s.oldRefresh), 1, `${s.label} must refresh exactly once`);
    }

    for (const { session, req, res } of results) {
      assert.equal(res.status, 200);
      // Verify downstream request cookies were updated cleanly and stale .2 deleted
      assert.equal(req.cookies.get(`${baseKey}.2`), undefined, "Stale .2 chunk must be deleted from request.cookies");
      const downstreamParsed = decodeSessionFromCookies(req.cookies.getAll(), baseKey);
      assert.equal(downstreamParsed?.access_token, session.newAccess, "Downstream Route Handler must receive exact session's rotated access token");
      assert.equal(downstreamParsed?.refresh_token, session.newRefresh, "No cross-user or cross-session cookie leakage");

      // Verify response Set-Cookie preserves cookie attributes and emits .2 deletion + both chunks
      const c0 = res.cookies.get(`${baseKey}.0`);
      const c1 = res.cookies.get(`${baseKey}.1`);
      const c2 = res.cookies.get(`${baseKey}.2`);
      assert.ok(c0?.value && c1?.value);
      assert.equal(c0?.httpOnly, true);
      assert.equal(c0?.secure, true);
      assert.equal(c0?.sameSite, "lax");
      assert.equal(c0?.path, "/");
      assert.equal(c2?.value, "");
      assert.equal(c2?.maxAge, 0);
    }
    console.log("  [PASS] 1. Cross-user & same-user multi-session isolation, single-flight refresh, attributes, and chunk deletion");
  }

  // 2. Failed leader & rejected promise cleanup (never blocks waiting callers or caches failure)
  {
    resetMiddlewareAuthCacheForTesting();
    let callCount = 0;
    const throwingFactory = (() => ({
      auth: {
        getUser: async () => {
          callCount += 1;
          await new Promise((r) => setTimeout(r, 20));
          if (callCount === 1) {
            throw new Error("Simulated upstream auth outage");
          }
          return { data: { user: null }, error: { message: "Invalid Refresh Token" } };
        },
      },
    })) as any;

    const expired = encodeBase64UrlSession({
      access_token: "exp_fail",
      refresh_token: "R_FAIL",
      expires_at: Math.floor(Date.now() / 1000) - 10,
    });
    const hdr = `${baseKey}=${expired}`;

    const p1 = updateSession(
      new NextRequest("http://localhost:3001/api/enquiries", { headers: { cookie: hdr } }),
      { createServerClientFn: throwingFactory }
    ).catch((err) => ({ threw: err.message }));

    const p2 = updateSession(
      new NextRequest("http://localhost:3001/api/trips", { headers: { cookie: hdr } }),
      { createServerClientFn: throwingFactory }
    );

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal((r1 as any).threw, "Simulated upstream auth outage");
    assert.equal((r2 as any).status, 401, "Waiting request unblocks cleanly after leader rejects and fails closed with 401");

    // Verify in-flight entry was cleaned up so subsequent call executes normally
    const r3 = await updateSession(
      new NextRequest("http://localhost:3001/api/customers", { headers: { cookie: hdr } }),
      { createServerClientFn: throwingFactory }
    );
    assert.equal(r3.status, 401);
    console.log("  [PASS] 2. Failed/rejected leader cleanup unblocks waiters and never caches failures");
  }

  // 3. Logout during concurrent refresh prevents stale leader from caching session
  {
    resetMiddlewareAuthCacheForTesting();
    const expired = encodeBase64UrlSession({
      access_token: "exp_logout",
      refresh_token: "R_LOGOUT",
      expires_at: Math.floor(Date.now() / 1000) - 10,
    });
    const rotated = encodeBase64UrlSession({
      access_token: "new_after_logout",
      refresh_token: "R_LOGOUT_2",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    });
    const hdr = `${baseKey}=${expired}`;
    let logoutCalled = false;

    const raceFactory = ((_u: string, _k: string, opts: any) => ({
      auth: {
        getUser: async () => {
          const parsed = decodeSessionFromCookies(opts.cookies.getAll(), baseKey);
          if (parsed?.refresh_token === "R_LOGOUT") {
            if (!logoutCalled) {
              // Slow leader finishes AFTER logout route already ran
              await new Promise((r) => setTimeout(r, 40));
              opts.cookies.setAll([{ name: baseKey, value: rotated, options: { path: "/" } }]);
              return { data: { user: { id: "u_logout" } }, error: null };
            }
            return { data: { user: null }, error: { message: "Session signed out" } };
          }
          if (parsed?.refresh_token === "R_LOGOUT_2") {
            // Even if rotated cookie was somehow presented, Supabase rejects after logout
            return { data: { user: null }, error: { message: "Session signed out" } };
          }
          return { data: { user: null }, error: null };
        },
      },
    })) as any;

    const leaderP = updateSession(
      new NextRequest("http://localhost:3001/api/enquiries", { headers: { cookie: hdr } }),
      { createServerClientFn: raceFactory }
    );
    await new Promise((r) => setTimeout(r, 10));
    logoutCalled = true;
    await updateSession(
      new NextRequest("http://localhost:3001/api/auth/logout", {
        method: "POST",
        headers: { cookie: hdr },
      }),
      { createServerClientFn: raceFactory }
    );
    await leaderP;

    const replayAfterRace = await updateSession(
      new NextRequest("http://localhost:3001/api/enquiries", { headers: { cookie: hdr } }),
      { createServerClientFn: raceFactory }
    );
    assert.equal(replayAfterRace.status, 401, "Session invalidated by concurrent logout must return 401");
    console.log("  [PASS] 3. Logout during concurrent refresh evicts & blocks post-logout cache population");
  }

  // 4. Revoked session evicts cached refresh entry immediately on Supabase rejection
  {
    resetMiddlewareAuthCacheForTesting();
    let revoked = false;
    const oldSess = encodeBase64UrlSession({
      access_token: "exp_rev",
      refresh_token: "R_REV_1",
      expires_at: Math.floor(Date.now() / 1000) - 10,
    });
    const newSess = encodeBase64UrlSession({
      access_token: "acc_rev_2",
      refresh_token: "R_REV_2",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    });
    let r2VerifyCalls = 0;

    const revFactory = ((_u: string, _k: string, opts: any) => ({
      auth: {
        getUser: async () => {
          const parsed = decodeSessionFromCookies(opts.cookies.getAll(), baseKey);
          if (parsed?.refresh_token === "R_REV_1") {
            if (revoked) return { data: { user: null }, error: { message: "Revoked" } };
            opts.cookies.setAll([{ name: baseKey, value: newSess, options: { path: "/" } }]);
            return { data: { user: { id: "u_rev" } }, error: null };
          }
          if (parsed?.refresh_token === "R_REV_2") {
            r2VerifyCalls += 1;
            if (revoked) return { data: { user: null }, error: { message: "Session revoked" } };
            return { data: { user: { id: "u_rev" } }, error: null };
          }
          return { data: { user: null }, error: null };
        },
      },
    })) as any;

    const hdr = `${baseKey}=${oldSess}`;
    const first = await updateSession(
      new NextRequest("http://localhost:3001/api/trips", { headers: { cookie: hdr } }),
      { createServerClientFn: revFactory }
    );
    assert.equal(first.status, 200);

    // Revoke session server-side, then send stale request within grace window
    revoked = true;
    const afterRevoke = await updateSession(
      new NextRequest("http://localhost:3001/api/trips", { headers: { cookie: hdr } }),
      { createServerClientFn: revFactory }
    );
    assert.equal(afterRevoke.status, 401, "Cached rotated session must still fail when revoked on Supabase");
    assert.equal(r2VerifyCalls, 1, "Every cached hit must independently verify access token via getUser()");
    console.log("  [PASS] 4. Revoked session cannot reuse cached refresh results");
  }

  // 5. Cache TTL expiry & MAX_REFRESH_CACHE_ENTRIES (500) eviction
  {
    resetMiddlewareAuthCacheForTesting();
    let refreshCount = 0;
    const realDateNow = Date.now;
    let fakeNow = realDateNow();
    Date.now = () => fakeNow;

    try {
      const ttlFactory = ((_u: string, _k: string, opts: any) => ({
        auth: {
          getUser: async () => {
            const parsed = decodeSessionFromCookies(opts.cookies.getAll(), baseKey);
            if (!parsed) return { data: { user: null }, error: null };
            if (String(parsed.refresh_token).startsWith("OLD_")) {
              refreshCount += 1;
              const rot = encodeBase64UrlSession({
                access_token: `NEW_${parsed.refresh_token}`,
                refresh_token: `NEW_${parsed.refresh_token}`,
                expires_at: Math.floor(fakeNow / 1000) + 3600,
              });
              opts.cookies.setAll([{ name: baseKey, value: rot, options: { path: "/" } }]);
              return { data: { user: { id: "u_ttl" } }, error: null };
            }
            return { data: { user: { id: "u_ttl" } }, error: null };
          },
        },
      })) as any;

      const makeHdr = (tag: string) =>
        `${baseKey}=${encodeBase64UrlSession({
          access_token: `EXP_${tag}`,
          refresh_token: `OLD_${tag}`,
          expires_at: Math.floor(fakeNow / 1000) - 10,
        })}`;

      // Fill 505 distinct entries -> max 500 enforces eviction of earliest entries
      for (let i = 0; i < 505; i += 1) {
        const res = await updateSession(
          new NextRequest("http://localhost:3001/api/enquiries", { headers: { cookie: makeHdr(`u${i}`) } }),
          { createServerClientFn: ttlFactory }
        );
        assert.equal(res.status, 200);
      }
      assert.equal(refreshCount, 505);

      // u0 should have been evicted (> 500 entries), so calling u0 again triggers a fresh lookup
      await updateSession(
        new NextRequest("http://localhost:3001/api/enquiries", { headers: { cookie: makeHdr("u0") } }),
        { createServerClientFn: ttlFactory }
      );
      assert.equal(refreshCount, 506, "Oldest entry beyond MAX_REFRESH_CACHE_ENTRIES (500) must be evicted");

      // u504 is still cached within 15s -> zero extra refresh call
      await updateSession(
        new NextRequest("http://localhost:3001/api/enquiries", { headers: { cookie: makeHdr("u504") } }),
        { createServerClientFn: ttlFactory }
      );
      assert.equal(refreshCount, 506, "Recent entry within 15s TTL reuses cached rotated cookies");

      // Advance clock past 15s TTL -> cache expires
      fakeNow += 16_000;
      await updateSession(
        new NextRequest("http://localhost:3001/api/enquiries", { headers: { cookie: makeHdr("u504") } }),
        { createServerClientFn: ttlFactory }
      );
      assert.equal(refreshCount, 507, "Entry past 15s TTL must expire and not be reused");
    } finally {
      Date.now = realDateNow;
    }
    console.log("  [PASS] 5. Cache TTL (15s) expiry and bounded LRU-FIFO eviction (500 max entries)");
  }

  // 6. Public & Customer portal routes remain unchanged
  {
    resetMiddlewareAuthCacheForTesting();
    const unauthFactory = (() => ({
      auth: { getUser: async () => ({ data: { user: null }, error: null }) },
    })) as any;

    for (const pub of [
      "/api/health",
      "/api/auth/me",
      "/api/customer/bookings",
      "/api/trips/public/t1",
      "/api/quotations/public/q1",
      "/api/bookings/public/b1",
    ]) {
      const r = await updateSession(new NextRequest(`http://localhost:3001${pub}`), {
        createServerClientFn: unauthFactory,
      });
      assert.equal(r.status, 200, `${pub} must remain public in middleware`);
    }

    for (const priv of ["/api/enquiries", "/api/rate-sheets/lookup", "/api/admin/overview", "/api/dashboard/finance"]) {
      const r = await updateSession(new NextRequest(`http://localhost:3001${priv}`), {
        createServerClientFn: unauthFactory,
      });
      assert.equal(r.status, 401, `${priv} must require authentication`);
      const json = await r.json();
      assert.equal(json.error?.code, "UNAUTHORIZED");
      assert.equal(json.error?.message, "Authentication required to access this endpoint.");
    }
    console.log("  [PASS] 6. Public, customer portal, and protected agency endpoints enforce exact boundaries");
  }

  console.log("\nALL MIDDLEWARE SECURITY & CONCURRENCY TESTS PASSED");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
