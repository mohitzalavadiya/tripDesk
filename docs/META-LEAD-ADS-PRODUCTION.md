# Meta Lead Ads — Production Configuration & Deployment Checklist

This document covers **production** activation of the Facebook & Instagram Lead Ads integration for Your Travel Desk (`https://app.yourtraveldesk.in`). Staging (`https://staging.yourtraveldesk.in` / Supabase `nsqarlegqxymqfyvfrjw`) remains completely separate and untouched.

---

## 1. Exact Production URLs

| Purpose | URL |
| --- | --- |
| App Base URL (`NEXT_PUBLIC_APP_URL`) | `https://app.yourtraveldesk.in` |
| OAuth Callback (`META_OAUTH_REDIRECT_URI`) | `https://app.yourtraveldesk.in/api/integrations/meta/oauth/callback` |
| Webhook Callback (GET verify & POST `leadgen`) | `https://app.yourtraveldesk.in/api/webhooks/meta/lead-ads` |
| Scheduled Worker (`GET` / `POST`) | `https://app.yourtraveldesk.in/api/integrations/meta/process` |
| Integration Settings UI (direct tab) | `https://app.yourtraveldesk.in/settings?tab=integrations` |
| Privacy Policy URL | `https://yourtraveldesk.in/privacy` |
| Terms of Service URL | `https://yourtraveldesk.in/terms` |
| Data Deletion Instructions URL | `https://yourtraveldesk.in/data-deletion` |

---

## 2. Required Production Environment Variables (Vercel Production)

Never reuse staging secrets or encryption keys in production.

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | **Yes** | Production Supabase pooler (`qypkowejgqrmilckemcr`) |
| `DIRECT_URL` | **Yes** | Production Supabase direct connection (`qypkowejgqrmilckemcr`) |
| `NEXT_PUBLIC_APP_URL` | **Yes** | `https://app.yourtraveldesk.in` |
| `META_APP_ID` | **Yes** | Production Meta App ID |
| `META_APP_SECRET` | **Yes** | Production Meta App Secret (≥ 16 chars; used for OAuth + HMAC-SHA256 `X-Hub-Signature-256`) |
| `META_LOGIN_CONFIG_ID` | **Yes** *(for Business Login)* | Facebook Login for Business Configuration ID containing **only** the 5 approved permissions |
| `META_WEBHOOK_VERIFY_TOKEN` | **Yes** | Unique random secret (≥ 16 chars); enter identical value in Meta App Dashboard → Webhooks |
| `META_TOKEN_ENCRYPTION_KEY` | **Yes** | Fresh production-only 32-byte key (64 hex chars or 32-byte base64) for AES-256-GCM envelope encryption |
| `META_TOKEN_ENCRYPTION_KEY_VERSION` | Optional | Defaults to `1` (keep previous `META_TOKEN_ENCRYPTION_KEY_V<n>` vars during rotation) |
| `META_OAUTH_REDIRECT_URI` | **Yes** | `https://app.yourtraveldesk.in/api/integrations/meta/oauth/callback` |
| `META_GRAPH_API_VERSION` | Optional | Defaults to `v27.0` |
| `META_RAW_PAYLOAD_RETENTION_DAYS` | Optional | Defaults to `30` (prunes temporary webhook payload metadata on `PROCESSED`/`IGNORED` events) |
| `CRON_SECRET` | **Yes** | Production cron secret (≥ 16 chars); must match GitHub Actions secret `META_PRODUCTION_CRON_SECRET` |

---

## 3. GitHub Actions Scheduler Secret

Add to **GitHub → Settings → Secrets and variables → Actions**:
- **`META_PRODUCTION_CRON_SECRET`**: Exact same value as Vercel Production `CRON_SECRET`.

Workflow file: `.github/workflows/meta-lead-processing-production.yml`
- Runs every 5 minutes (`*/5 * * * *`) + `workflow_dispatch`.
- Calls **only** `https://app.yourtraveldesk.in/api/integrations/meta/process`.
- Safe pre-launch mode: exits `0` with a `SKIPPED` notice until `META_PRODUCTION_CRON_SECRET` is configured.
- Isolated concurrency group (`meta-lead-ads-processing-production`).

---

## 4. Production Database Migration (Requires Separate Explicit Approval)

Migration `prisma/migrations/20261229142000_add_meta_lead_ads_foundation` is strictly additive (3 enums, 5 new `meta_*` tables, 25 indexes including the partial unique index `meta_connected_pages_active_pageId_key`). It does **not** alter or lock any existing business table data.

Apply **only after explicit approval** against verified production Supabase (`qypkowejgqrmilckemcr`):
1. `npx prisma migrate status` (confirm `20261229142000_add_meta_lead_ads_foundation` is the only pending migration).
2. `npx prisma migrate deploy`.
3. Verify all 5 `meta_*` tables and `meta_connected_pages_active_pageId_key` exist.

---

## 5. Meta App Dashboard Checklist (Before Production Launch)

1. **Business Verification:** Approved (currently `IN REVIEW`).
2. **App Review:** Approved for the exact 5 required permissions only:
   - `pages_show_list`
   - `pages_read_engagement`
   - `pages_manage_metadata`
   - `pages_manage_ads`
   - `leads_retrieval`
   *(Ensure `ads_management` is removed from the Facebook Login for Business Configuration.)*
3. **Facebook Login for Business → Settings:** Add `https://app.yourtraveldesk.in/api/integrations/meta/oauth/callback` to **Valid OAuth Redirect URIs**.
4. **Webhooks → Page:** Configure callback URL `https://app.yourtraveldesk.in/api/webhooks/meta/lead-ads` with the production `META_WEBHOOK_VERIFY_TOKEN`, click **Verify and Save**, and subscribe to **`leadgen` (`v27.0`)**.
5. **Settings → Basic:** Confirm live Privacy Policy, Terms of Service, and Data Deletion Instructions URLs.
6. **Switch App Mode to Live** only after Steps 1–5 and production deployment are verified.

---

## 6. Post-Deployment Smoke Tests (Production)

1. Unauthenticated `GET https://app.yourtraveldesk.in/api/webhooks/meta/lead-ads?hub.mode=subscribe&hub.verify_token=invalid&hub.challenge=1` → **`HTTP 403`**.
2. Unauthenticated `POST https://app.yourtraveldesk.in/api/integrations/meta/process` → **`HTTP 401`** (`"Unauthorized cron request."`).
3. Unauthenticated `GET https://app.yourtraveldesk.in/api/integrations/meta/status` → **`HTTP 401`** (`"Authentication required to access this endpoint."`).
4. Connect a real agency Facebook Page via **Settings → Integrations**, select the Page (`Webhook Subscribed`), enable a form, submit a test lead, verify 1 `MetaLeadEvent` (`PROCESSED`), 1 `MetaLeadImport`, 1 `Customer`, and 1 `Enquiry`.
5. Replay the signed webhook or trigger the worker again → verify **`duplicates: 1`**, zero duplicate records.
