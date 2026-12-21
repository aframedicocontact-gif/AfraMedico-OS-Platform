// Signed unsubscribe tokens for partner outreach emails (CASL).
// Token = "<prospect uuid>.<base64url HMAC-SHA256 (first 18 bytes)>", keyed
// with the service-role key, so links cannot be guessed or forged and need
// no extra column or secret.

const encoder = new TextEncoder();

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signature(prospectId: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`partner-unsubscribe:${prospectId}`)));
  return base64Url(mac.slice(0, 18));
}

export async function createUnsubscribeToken(prospectId: string, secret: string) {
  return `${prospectId}.${await signature(prospectId, secret)}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Returns the prospect id when the token is genuine, otherwise null.
export async function verifyUnsubscribeToken(token: unknown, secret: string) {
  if (typeof token !== "string") return null;
  const [prospectId, sig] = token.trim().split(".");
  if (!prospectId || !sig || !UUID.test(prospectId)) return null;
  const expected = await signature(prospectId, secret);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0 ? prospectId : null;
}
