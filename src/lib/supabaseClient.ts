type QueryParams = Record<string, string | number | boolean | undefined>;

export type SupabaseClientConfig = {
  url: string;
  rawUrl: string;
  anonKey: string;
  isConfigured: boolean;
  configurationError: string | null;
};

export type SupabaseQueryResult<T> = {
  data: T | null;
  error: string | null;
  status: number;
};

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? "";
const sessionStorageKey = "aframedico.supabase.session";

function normalizeSupabaseUrl(rawUrl: string) {
  const value = rawUrl.trim().replace(/^['"]|['"]$/g, "").replace(/\/+$/, "");

  if (!value) {
    return { url: "", error: null };
  }

  const withProtocol =
    value.startsWith("http://") || value.startsWith("https://")
      ? value
      : value.includes(".")
        ? `https://${value}`
        : `https://${value}.supabase.co`;

  try {
    const parsedUrl = new URL(withProtocol);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      return {
        url: "",
        error: "VITE_SUPABASE_URL must use http or https.",
      };
    }

    return {
      url: parsedUrl.toString().replace(/\/+$/, ""),
      error: null,
    };
  } catch {
    return {
      url: "",
      error: "VITE_SUPABASE_URL is not a valid Supabase URL or project reference.",
    };
  }
}

const normalizedSupabaseUrl = normalizeSupabaseUrl(supabaseUrl);

export const supabaseConfig: SupabaseClientConfig = {
  url: normalizedSupabaseUrl.url,
  rawUrl: supabaseUrl,
  anonKey: supabaseAnonKey,
  isConfigured: Boolean(normalizedSupabaseUrl.url && supabaseAnonKey && !normalizedSupabaseUrl.error),
  configurationError: normalizedSupabaseUrl.error,
};

function buildRestUrl(tableName: string, queryParams: QueryParams = {}) {
  const baseUrl = supabaseConfig.url.replace(/\/$/, "");
  const url = new URL(`${baseUrl}/rest/v1/${tableName}`);

  Object.entries(queryParams).forEach(([key, value]) => {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  });

  return url.toString();
}

type StoredSession = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  expires_at?: number;
  token_type?: string;
  user?: unknown;
};

// Fired on window whenever this module rewrites the stored session (a token
// refresh, or clearing it because the refresh token is no longer valid).
// authService listens and forwards it to the app's auth listeners.
export const SESSION_CHANGED_EVENT = "aframedico:session-changed";

// Refresh this many seconds before the access token expires, so a request
// never leaves with a token that dies in flight (also absorbs small clock skew).
const REFRESH_MARGIN_SECONDS = 60;

let refreshInFlight: Promise<string | null> | null = null;

function readStoredSessionRaw(): StoredSession | null {
  if (typeof window === "undefined") return null;

  const value = window.localStorage.getItem(sessionStorageKey);
  if (!value) return null;

  try {
    return JSON.parse(value) as StoredSession;
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredSession | null) {
  if (typeof window === "undefined") return;

  if (session) {
    window.localStorage.setItem(sessionStorageKey, JSON.stringify(session));
  } else {
    window.localStorage.removeItem(sessionStorageKey);
  }
  window.dispatchEvent(new CustomEvent(SESSION_CHANGED_EVENT, { detail: session }));
}

function decodeJwtExpiry(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "="));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === "number" ? exp : null;
  } catch {
    return null;
  }
}

function sessionExpiresAt(session: StoredSession): number | null {
  if (typeof session.expires_at === "number") return session.expires_at;
  return session.access_token ? decodeJwtExpiry(session.access_token) : null;
}

async function refreshStoredSession(session: StoredSession): Promise<string | null> {
  const baseUrl = supabaseConfig.url.replace(/\/$/, "");

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: supabaseConfig.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
  } catch {
    // Network problem: keep the current session and let the request decide.
    return session.access_token ?? null;
  }

  const body = (await response.json().catch(() => null)) as (StoredSession & { user?: unknown }) | null;

  if (response.ok && body?.access_token) {
    writeStoredSession({
      access_token: body.access_token,
      refresh_token: body.refresh_token ?? session.refresh_token,
      expires_in: body.expires_in,
      expires_at: body.expires_at,
      token_type: body.token_type ?? session.token_type,
      user: body.user ?? session.user,
    });
    return body.access_token;
  }

  if (response.status >= 400 && response.status < 500) {
    // The refresh token was revoked or has expired: the user must sign in again.
    writeStoredSession(null);
    return null;
  }

  return session.access_token ?? null;
}

// Synchronous read of the stored token, with no refresh. Prefer
// getValidAccessToken for anything that sends a request.
export function getStoredAccessToken() {
  return readStoredSessionRaw()?.access_token ?? null;
}

// Returns an access token that is valid for at least REFRESH_MARGIN_SECONDS,
// refreshing it first when needed. Concurrent callers share one refresh, so a
// rotated refresh token is never spent twice by the same tab.
export async function getValidAccessToken(options: { forceRefresh?: boolean } = {}): Promise<string | null> {
  const session = readStoredSessionRaw();
  if (!session?.access_token) return null;

  const expiresAt = sessionExpiresAt(session);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const needsRefresh =
    options.forceRefresh || (expiresAt !== null && expiresAt - nowSeconds <= REFRESH_MARGIN_SECONDS);

  if (!needsRefresh || !session.refresh_token || !supabaseConfig.isConfigured) {
    return session.access_token;
  }

  if (!refreshInFlight) {
    refreshInFlight = refreshStoredSession(session).finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

// fetch with the current access token; on a 401 it refreshes the session
// once and retries, in case the token expired between the check and the call.
export async function fetchWithSession(url: string, buildInit: (accessToken: string | null) => RequestInit) {
  const accessToken = await getValidAccessToken();
  let response = await fetch(url, buildInit(accessToken));

  if (response.status === 401 && accessToken) {
    const freshToken = await getValidAccessToken({ forceRefresh: true });
    if (freshToken && freshToken !== accessToken) {
      response = await fetch(url, buildInit(freshToken));
    }
  }
  return response;
}

export async function querySupabaseTable<T>(
  tableName: string,
  queryParams: QueryParams = {},
): Promise<SupabaseQueryResult<T>> {
  if (!supabaseConfig.isConfigured) {
    return {
      data: null,
      error: "Supabase environment variables are not configured.",
      status: 0,
    };
  }

  try {
    const response = await fetchWithSession(buildRestUrl(tableName, queryParams), (accessToken) => ({
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${accessToken ?? supabaseConfig.anonKey}`,
      },
    }));

    const responseText = await response.text();
    const body = responseText ? JSON.parse(responseText) : null;

    if (!response.ok) {
      return {
        data: null,
        error: body?.message || response.statusText || `Request failed with status ${response.status}`,
        status: response.status,
      };
    }

    return {
      data: body as T,
      error: null,
      status: response.status,
    };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error.message : "Unknown Supabase request error.",
      status: 0,
    };
  }
}

export async function mutateSupabaseTable<T>(
  tableName: string,
  method: "POST" | "PATCH",
  body: unknown,
  queryParams: QueryParams = {},
): Promise<SupabaseQueryResult<T>> {
  if (!supabaseConfig.isConfigured) {
    return {
      data: null,
      error: "Supabase environment variables are not configured.",
      status: 0,
    };
  }

  try {
    const accessToken = await getValidAccessToken();
    if (!accessToken) {
      return {
        data: null,
        error: "Sign in with an internal AfraMedico staff account before changing records.",
        status: 401,
      };
    }

    const response = await fetchWithSession(buildRestUrl(tableName, queryParams), (token) => ({
      method,
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${token ?? accessToken}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify(body),
    }));

    const responseText = await response.text();
    const payload = responseText ? JSON.parse(responseText) : null;

    if (!response.ok) {
      return {
        data: null,
        error: payload?.message || response.statusText || `Request failed with status ${response.status}`,
        status: response.status,
      };
    }

    return {
      data: payload as T,
      error: null,
      status: response.status,
    };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error.message : "Unknown Supabase mutation error.",
      status: 0,
    };
  }
}

export async function callSupabaseFunction<T>(
  functionName: string,
  body: unknown = {},
): Promise<SupabaseQueryResult<T>> {
  if (!supabaseConfig.isConfigured) {
    return {
      data: null,
      error: "Supabase environment variables are not configured.",
      status: 0,
    };
  }

  try {
    const baseUrl = supabaseConfig.url.replace(/\/$/, "");
    const response = await fetchWithSession(`${baseUrl}/functions/v1/${functionName}`, (accessToken) => ({
      method: "POST",
      headers: {
        apikey: supabaseConfig.anonKey,
        Authorization: `Bearer ${accessToken ?? supabaseConfig.anonKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body ?? {}),
    }));

    const responseText = await response.text();
    const responseBody = responseText ? JSON.parse(responseText) : null;

    if (!response.ok) {
      return {
        data: null,
        error: responseBody?.message ?? responseBody?.error ?? response.statusText,
        status: response.status,
      };
    }

    return {
      data: responseBody as T,
      error: null,
      status: response.status,
    };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error.message : "Unknown Supabase function error.",
      status: 0,
    };
  }
}

export const supabaseClient = {
  config: supabaseConfig,
  from<T>(tableName: string, queryParams: QueryParams = {}) {
    return querySupabaseTable<T>(tableName, queryParams);
  },
  mutate<T>(tableName: string, method: "POST" | "PATCH", body: unknown, queryParams: QueryParams = {}) {
    return mutateSupabaseTable<T>(tableName, method, body, queryParams);
  },
};
