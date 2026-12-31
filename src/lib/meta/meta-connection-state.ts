export const META_REQUIRED_LEAD_ADS_PERMISSIONS = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_ads",
  "pages_manage_metadata",
  "leads_retrieval",
] as const;

export interface MetaPermissionEntryLike {
  permission?: string | null;
  status?: string | null;
}

export interface MetaPermissionEvaluation {
  valid: boolean;
  granted: string[];
  requiredGranted: string[];
  declined: string[];
  expired: string[];
  missing: string[];
  message: string | null;
}

/**
 * Evaluates actual permissions returned by `GET /me/permissions`.
 * Distinguishes granted, declined, expired, and missing required Lead Ads permissions.
 * Never fabricates or assumes requested scopes were granted.
 */
export function evaluateMetaPermissions(
  entries: MetaPermissionEntryLike[] | null | undefined,
  requiredPermissions: readonly string[] = META_REQUIRED_LEAD_ADS_PERMISSIONS
): MetaPermissionEvaluation {
  const statusMap = new Map<string, string>();
  const grantedSet = new Set<string>();

  if (Array.isArray(entries)) {
    for (const entry of entries) {
      const name = typeof entry?.permission === "string" ? entry.permission.trim() : "";
      const status = typeof entry?.status === "string" ? entry.status.trim().toLowerCase() : "";
      if (!name || !status) continue;
      statusMap.set(name, status);
      if (status === "granted") {
        grantedSet.add(name);
      }
    }
  }

  const requiredGranted: string[] = [];
  const declined: string[] = [];
  const expired: string[] = [];
  const missing: string[] = [];

  for (const perm of requiredPermissions) {
    const status = statusMap.get(perm);
    if (status === "granted") {
      requiredGranted.push(perm);
    } else if (status === "declined") {
      declined.push(perm);
    } else if (status === "expired") {
      expired.push(perm);
    } else {
      missing.push(perm);
    }
  }

  const problems: string[] = [];
  if (declined.length > 0) problems.push(`declined: ${declined.join(", ")}`);
  if (expired.length > 0) problems.push(`expired: ${expired.join(", ")}`);
  if (missing.length > 0) problems.push(`missing: ${missing.join(", ")}`);

  const valid = problems.length === 0;
  const message = valid
    ? null
    : `Required Meta Lead Ads permissions were not all granted (${problems.join("; ")}). Please reconnect and approve all required permissions.`;

  return {
    valid,
    granted: [...grantedSet].sort(),
    requiredGranted,
    declined,
    expired,
    missing,
    message,
  };
}

export type MetaPageConnectionState =
  | "CONNECTED_SUBSCRIBED"
  | "TOKEN_MISSING"
  | "TOKEN_INVALID"
  | "SUBSCRIPTION_UNVERIFIED"
  | "NOT_SUBSCRIBED"
  | "INACTIVE";

export interface MetaPageConnectionStateMeta {
  statusLabel: string;
  webhookLabel: string | null;
  statusTone: "emerald" | "rose" | "amber" | "slate";
  webhookTone: "blue" | "amber" | "slate" | null;
  actionHint: string | null;
}

const TOKEN_ERROR_PATTERN = /token.*(expired|invalid|revoked|missing|unable to read|decrypt)|reconnect/i;
const UNVERIFIED_ERROR_PATTERN = /unverified|unavailable|timed out|timeout|network|rate limit|http 5|temporarily/i;

/**
 * Derives an accurate, honest connection state for a Facebook Page without
 * assuming missing tokens or unverified API responses are healthy.
 */
export function deriveMetaPageConnectionState(page: {
  isActive: boolean;
  hasPageToken?: boolean;
  isSubscribed: boolean;
  subscribedFields?: string[];
  lastError?: string | null;
}): MetaPageConnectionState {
  if (!page.isActive) return "INACTIVE";

  if (page.hasPageToken === false) {
    return "TOKEN_MISSING";
  }

  const err = page.lastError?.trim() || "";
  if (err && TOKEN_ERROR_PATTERN.test(err)) {
    return "TOKEN_INVALID";
  }

  const hasLeadgenField =
    Array.isArray(page.subscribedFields) &&
    (page.subscribedFields.length === 0 || page.subscribedFields.includes("leadgen"));

  if (page.isSubscribed && hasLeadgenField) {
    return "CONNECTED_SUBSCRIBED";
  }

  if (err && UNVERIFIED_ERROR_PATTERN.test(err)) {
    return "SUBSCRIPTION_UNVERIFIED";
  }

  return "NOT_SUBSCRIBED";
}

export function getMetaPageConnectionStateMeta(
  state: MetaPageConnectionState
): MetaPageConnectionStateMeta {
  switch (state) {
    case "CONNECTED_SUBSCRIBED":
      return {
        statusLabel: "Connected",
        webhookLabel: "Webhook Subscribed",
        statusTone: "emerald",
        webhookTone: "blue",
        actionHint: null,
      };
    case "TOKEN_MISSING":
      return {
        statusLabel: "Reconnect Required",
        webhookLabel: "Page Token Missing",
        statusTone: "rose",
        webhookTone: "amber",
        actionHint:
          "Page access token is missing. Reconnect your Meta account to restore lead retrieval, reconciliation, and webhook subscriptions.",
      };
    case "TOKEN_INVALID":
      return {
        statusLabel: "Reconnect Required",
        webhookLabel: "Token Invalid",
        statusTone: "rose",
        webhookTone: "amber",
        actionHint:
          "Meta authorization for this Page is expired or revoked. Please reconnect your Meta account to restore access.",
      };
    case "SUBSCRIPTION_UNVERIFIED":
      return {
        statusLabel: "Connected",
        webhookLabel: "Webhook Unverified",
        statusTone: "amber",
        webhookTone: "amber",
        actionHint:
          "Could not verify the Page webhook subscription with Meta right now. Re-select the Page later to re-verify.",
      };
    case "NOT_SUBSCRIBED":
      return {
        statusLabel: "Action Required",
        webhookLabel: "Webhook Not Subscribed",
        statusTone: "amber",
        webhookTone: "amber",
        actionHint:
          "This Page is not subscribed to leadgen webhooks yet. Deselect and re-select the Page to subscribe.",
      };
    case "INACTIVE":
      return {
        statusLabel: "Inactive",
        webhookLabel: null,
        statusTone: "slate",
        webhookTone: null,
        actionHint: null,
      };
  }
}

/**
 * Checks whether a Meta `GET /{pageId}/subscribed_apps` response confirms that
 * the given app is subscribed to the `leadgen` webhook field.
 */
export function isAppSubscribedToLeadgen(
  apps: Array<{ id?: string; subscribed_fields?: string[] }> | null | undefined,
  appId?: string | null
): boolean {
  if (!Array.isArray(apps) || apps.length === 0) return false;
  const targetAppId = appId?.trim();
  return apps.some((app) => {
    const idMatches = !targetAppId || String(app?.id || "") === targetAppId;
    const fields = Array.isArray(app?.subscribed_fields) ? app.subscribed_fields : [];
    return idMatches && fields.includes("leadgen");
  });
}
