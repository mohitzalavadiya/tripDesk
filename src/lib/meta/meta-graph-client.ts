import "server-only";

export const DEFAULT_META_GRAPH_API_VERSION = "v27.0";
export const DEFAULT_META_REQUEST_TIMEOUT_MS = 10_000;

export interface MetaGraphErrorPayload {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

/**
 * Normalized Meta Graph API error.
 * Never stores or exposes access tokens, app secrets, or raw Authorization headers.
 */
export class MetaGraphApiError extends Error {
  readonly status: number;
  readonly code?: number;
  readonly subcode?: number;
  readonly errorType?: string;
  readonly fbtraceId?: string;
  readonly isAuthError: boolean;
  readonly isPermissionError: boolean;
  readonly isRateLimit: boolean;
  readonly isTransient: boolean;

  constructor(params: {
    message: string;
    status: number;
    code?: number;
    subcode?: number;
    errorType?: string;
    fbtraceId?: string;
    isTransient?: boolean;
  }) {
    super(params.message);
    this.name = "MetaGraphApiError";
    this.status = params.status;
    this.code = params.code;
    this.subcode = params.subcode;
    this.errorType = params.errorType;
    this.fbtraceId = params.fbtraceId;
    this.isAuthError = params.code === 190 || params.status === 401;
    this.isPermissionError = params.code === 10 || params.code === 200 || params.code === 100;
    this.isRateLimit = params.code === 4 || params.code === 17 || params.code === 613 || params.status === 429;
    this.isTransient = Boolean(params.isTransient) || this.isRateLimit || params.status >= 500;
  }
}

export interface MetaGraphClientOptions {
  apiVersion?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface MetaPageAccount {
  id: string;
  name: string;
  access_token?: string;
  category?: string;
  tasks?: string[];
  instagram_business_account?: { id: string; username?: string };
}

export interface MetaLeadFormItem {
  id: string;
  name: string;
  status?: string;
  locale?: string;
  created_time?: string;
  questions?: Array<{ key: string; label: string; type: string }>;
}

export interface MetaLeadFieldData {
  name: string;
  values: string[];
}

export interface MetaFormLeadSummary {
  id: string;
  created_time?: string;
  ad_id?: string;
  adset_id?: string;
  campaign_id?: string;
}

export interface MetaFormLeadsResponse {
  data: MetaFormLeadSummary[];
  paging?: {
    cursors?: {
      after?: string;
      before?: string;
    };
    next?: string;
  };
}

export interface MetaLeadRecord {
  id: string;
  created_time?: string;
  ad_id?: string;
  ad_name?: string;
  adset_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  form_id?: string;
  platform?: string;
  field_data?: MetaLeadFieldData[];
}

export interface MetaTokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
}

export function resolveMetaGraphApiVersion(override?: string): string {
  const version = (override ?? process.env.META_GRAPH_API_VERSION ?? DEFAULT_META_GRAPH_API_VERSION)
    .trim()
    .toLowerCase();
  if (!/^v\d+\.\d+$/.test(version)) {
    throw new Error(`Invalid META_GRAPH_API_VERSION "${version}". Expected format like "v27.0".`);
  }
  return version;
}

export function createMetaGraphClient(options: MetaGraphClientOptions = {}) {
  const apiVersion = resolveMetaGraphApiVersion(options.apiVersion);
  const timeoutMs = options.timeoutMs ?? DEFAULT_META_REQUEST_TIMEOUT_MS;
  const fetchFn = options.fetchImpl ?? fetch;
  const baseUrl = `https://graph.facebook.com/${apiVersion}`;

  async function request<T>(
    path: string,
    init: {
      method?: "GET" | "POST" | "DELETE";
      accessToken?: string;
      query?: Record<string, string | number | boolean | undefined>;
      body?: Record<string, unknown>;
    } = {}
  ): Promise<T> {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    const url = new URL(`${baseUrl}${cleanPath}`);

    if (init.query) {
      for (const [k, v] of Object.entries(init.query)) {
        if (v !== undefined && v !== null) {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
    };

    if (init.accessToken) {
      headers.Authorization = `Bearer ${init.accessToken}`;
    }

    let bodyString: string | undefined;
    if (init.body) {
      headers["Content-Type"] = "application/json";
      bodyString = JSON.stringify(init.body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetchFn(url.toString(), {
        method: init.method ?? "GET",
        headers,
        body: bodyString,
        signal: controller.signal,
        cache: "no-store",
      });

      const text = await res.text();
      let parsed: unknown = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }

      const errPayload = (parsed as MetaGraphErrorPayload | null)?.error;
      if (!res.ok || errPayload) {
        const safeMessage = errPayload?.message
          ? errPayload.message
              .replace(/EAA[A-Za-z0-9]+/g, "[REDACTED]")
              .replace(/(access_token|client_secret|fb_exchange_token)=([^&\s]+)/gi, "$1=[REDACTED]")
          : `Meta Graph API request failed with HTTP ${res.status}.`;

        throw new MetaGraphApiError({
          message: safeMessage,
          status: res.ok ? 502 : res.status,
          code: errPayload?.code,
          subcode: errPayload?.error_subcode,
          errorType: errPayload?.type,
          fbtraceId: errPayload?.fbtrace_id,
        });
      }

      return parsed as T;
    } catch (err) {
      if (err instanceof MetaGraphApiError) {
        throw err;
      }
      const isAbort = err instanceof Error && err.name === "AbortError";
      throw new MetaGraphApiError({
        message: isAbort
          ? `Meta Graph API request timed out after ${timeoutMs}ms.`
          : "Network error while communicating with Meta Graph API.",
        status: isAbort ? 504 : 503,
        isTransient: true,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    apiVersion,

    /** Exchange an OAuth authorization code for a short-lived user token. */
    async exchangeCodeForToken(params: {
      appId: string;
      appSecret: string;
      redirectUri: string;
      code: string;
    }): Promise<MetaTokenResponse> {
      return request<MetaTokenResponse>("/oauth/access_token", {
        query: {
          client_id: params.appId,
          client_secret: params.appSecret,
          redirect_uri: params.redirectUri,
          code: params.code,
        },
      });
    },

    /** Exchange a short-lived user token for a long-lived (~60 day) user token. */
    async exchangeForLongLivedToken(params: {
      appId: string;
      appSecret: string;
      shortLivedUserToken: string;
    }): Promise<MetaTokenResponse> {
      return request<MetaTokenResponse>("/oauth/access_token", {
        query: {
          grant_type: "fb_exchange_token",
          client_id: params.appId,
          client_secret: params.appSecret,
          fb_exchange_token: params.shortLivedUserToken,
        },
      });
    },

    /** Fetch authenticated Meta user identity (id, name). */
    async getMe(userAccessToken: string): Promise<{ id: string; name?: string }> {
      return request<{ id: string; name?: string }>("/me", {
        accessToken: userAccessToken,
        query: { fields: "id,name" },
      });
    },

    /** Fetch actual granted/declined permissions for the authenticated Meta user token. */
    async getGrantedPermissions(
      userAccessToken: string
    ): Promise<{ data: Array<{ permission: string; status: string }> }> {
      return request<{ data: Array<{ permission: string; status: string }> }>("/me/permissions", {
        accessToken: userAccessToken,
      });
    },

    /** Revoke app permissions granted by the user (best-effort on disconnect). */
    async revokeAppPermissions(metaUserId: string, userAccessToken: string): Promise<{ success: boolean }> {
      return request<{ success: boolean }>(`/${encodeURIComponent(metaUserId)}/permissions`, {
        method: "DELETE",
        accessToken: userAccessToken,
      });
    },

    /** Inspect an OAuth user access token's validity, app_id, and granular_scopes. */
    async debugToken(
      inputToken: string,
      appId: string,
      appSecret: string
    ): Promise<{
      data?: {
        app_id?: string;
        type?: string;
        is_valid?: boolean;
        scopes?: string[];
        granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
      };
    }> {
      return request<{
        data?: {
          app_id?: string;
          type?: string;
          is_valid?: boolean;
          scopes?: string[];
          granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
        };
      }>("/debug_token", {
        query: {
          input_token: inputToken,
          access_token: `${appId}|${appSecret}`,
        },
      });
    },

    /** List Facebook Pages managed by the authenticated user token. */
    async getManagedPages(userAccessToken: string): Promise<{ data: MetaPageAccount[] }> {
      return request<{ data: MetaPageAccount[] }>("/me/accounts", {
        accessToken: userAccessToken,
        query: {
          fields: "id,name,access_token,category,tasks,instagram_business_account{id,username}",
          limit: 100,
        },
      });
    },

    /**
     * Fetch a single authorized Facebook Page directly using the user access token.
     * Used as fallback when Facebook Login for Business returns `[]` from `/me/accounts`.
     * Never requests `tasks` (unsupported on direct Page node).
     */
    async getPageById(pageId: string, userAccessToken: string): Promise<MetaPageAccount> {
      return request<MetaPageAccount>(`/${encodeURIComponent(pageId)}`, {
        accessToken: userAccessToken,
        query: {
          fields: "id,name,access_token,category,instagram_business_account{id,username}",
        },
      });
    },

    /** Subscribe a Facebook Page to `leadgen` webhook notifications. */
    async subscribePageToLeadgen(pageId: string, pageAccessToken: string): Promise<{ success: boolean }> {
      return request<{ success: boolean }>(`/${encodeURIComponent(pageId)}/subscribed_apps`, {
        method: "POST",
        accessToken: pageAccessToken,
        query: {
          subscribed_fields: "leadgen",
        },
      });
    },

    /** Verify apps and webhook fields currently subscribed on a Facebook Page. */
    async getPageSubscribedApps(
      pageId: string,
      pageAccessToken: string
    ): Promise<{ data: Array<{ id?: string; name?: string; subscribed_fields?: string[] }> }> {
      return request<{ data: Array<{ id?: string; name?: string; subscribed_fields?: string[] }> }>(
        `/${encodeURIComponent(pageId)}/subscribed_apps`,
        {
          accessToken: pageAccessToken,
        }
      );
    },

    /** Unsubscribe this app from a Facebook Page's webhooks. */
    async unsubscribePageFromLeadgen(pageId: string, pageAccessToken: string): Promise<{ success: boolean }> {
      return request<{ success: boolean }>(`/${encodeURIComponent(pageId)}/subscribed_apps`, {
        method: "DELETE",
        accessToken: pageAccessToken,
      });
    },

    /** List Lead Ads Instant Forms for a Facebook Page. */
    async getPageLeadForms(pageId: string, pageAccessToken: string): Promise<{ data: MetaLeadFormItem[] }> {
      return request<{ data: MetaLeadFormItem[] }>(`/${encodeURIComponent(pageId)}/leadgen_forms`, {
        accessToken: pageAccessToken,
        query: {
          fields: "id,name,status,locale,created_time,questions{key,label,type}",
          limit: 100,
        },
      });
    },

    /**
     * List recent lead IDs & metadata for a Lead Ads Instant Form (NO personal fields fetched).
     * Supports cursor pagination and optional `sinceUnix` filtering for missed-lead reconciliation.
     */
    async getFormLeads(
      formId: string,
      pageAccessToken: string,
      options?: { limit?: number; after?: string; sinceUnix?: number }
    ): Promise<MetaFormLeadsResponse> {
      const limit = Math.max(1, Math.min(options?.limit ?? 25, 100));
      const query: Record<string, string | number | undefined> = {
        fields: "id,created_time,ad_id,adset_id,campaign_id",
        limit,
      };
      if (options?.after) {
        query.after = options.after;
      }
      if (typeof options?.sinceUnix === "number" && Number.isFinite(options.sinceUnix) && options.sinceUnix > 0) {
        query.filtering = JSON.stringify([
          {
            field: "time_created",
            operator: "GREATER_THAN_OR_EQUAL",
            value: Math.floor(options.sinceUnix),
          },
        ]);
      }

      return request<MetaFormLeadsResponse>(`/${encodeURIComponent(formId)}/leads`, {
        accessToken: pageAccessToken,
        query,
      });
    },

    /** Fetch a single lead submission by `leadgen_id` using the Page Access Token. */
    async getLeadById(leadgenId: string, pageAccessToken: string): Promise<MetaLeadRecord> {
      return request<MetaLeadRecord>(`/${encodeURIComponent(leadgenId)}`, {
        accessToken: pageAccessToken,
        query: {
          fields: "id,created_time,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,platform,field_data",
        },
      });
    },
  };
}
