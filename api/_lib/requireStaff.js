// Shared guard for the paid AI routes (OpenAI / Tavily). Only signed-in
// Growth OS staff may call them; partner-portal users and anonymous callers
// are rejected before any paid provider is contacted. The caller's Supabase
// access token is checked against Supabase Auth on every request.
// Files under api/_lib are not exposed as routes by Vercel.

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  return url && anonKey ? { url: url.replace(/\/+$/, ""), anonKey } : null;
}

function getBearerToken(request) {
  const header = request.headers?.authorization || request.headers?.Authorization;
  if (typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

// Returns the Supabase user when the caller is signed-in staff. Otherwise it
// sends the error response itself and returns null.
export async function requireStaff(request, response) {
  const config = getSupabaseConfig();
  if (!config) {
    response.status(503).json({ error: "Sign-in check is not configured on the server." });
    return null;
  }

  const token = getBearerToken(request);
  if (!token) {
    response.status(401).json({ error: "Sign in to Growth OS to use this feature." });
    return null;
  }

  let user = null;
  try {
    const authResponse = await fetch(`${config.url}/auth/v1/user`, {
      headers: { apikey: config.anonKey, Authorization: `Bearer ${token}` },
    });
    if (authResponse.ok) user = await authResponse.json();
  } catch {
    response.status(503).json({ error: "Could not verify your sign-in. Please try again." });
    return null;
  }

  if (!user?.id) {
    response.status(401).json({ error: "Your session has expired. Please sign in again." });
    return null;
  }

  if (user.app_metadata?.partner_portal === true) {
    response.status(403).json({ error: "This feature is only available to AfraMedico staff." });
    return null;
  }

  return user;
}
