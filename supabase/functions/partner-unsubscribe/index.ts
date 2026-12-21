import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyUnsubscribeToken } from "../_shared/unsubscribeToken.ts";

// Public endpoint (deploy with --no-verify-jwt). Handles the unsubscribe link
// in partner outreach emails, both the one-click List-Unsubscribe POST from
// mail apps (RFC 8058) and the /unsubscribe page in Growth OS. A genuine
// signed token moves every prospect row with that email address to the
// "Talent Pool (Do Not Contact)" group, which the invitation sender and the
// pipeline UI already skip. Nothing about the prospect is returned.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DO_NOT_CONTACT_GROUP = "Talent Pool (Do Not Contact)";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function readToken(req: Request) {
  const fromQuery = new URL(req.url).searchParams.get("t");
  if (fromQuery) return fromQuery;
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const body = await req.json().catch(() => ({}));
    return typeof body?.t === "string" ? body.t : null;
  }
  return null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const prospectId = await verifyUnsubscribeToken(await readToken(req), SUPABASE_SERVICE_ROLE_KEY);
    if (!prospectId) return json({ error: "invalid_link" }, 400);
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: prospect, error: lookupError } = await admin
      .from("partner_prospects")
      .select("id, email_normalized")
      .eq("id", prospectId)
      .maybeSingle();
    if (lookupError) throw lookupError;
    // A deleted prospect is already out of every list: report success.
    if (!prospect) return json({ unsubscribed: true });
    const update = { email_campaign_group: DO_NOT_CONTACT_GROUP, updated_at: new Date().toISOString() };
    const query = admin.from("partner_prospects").update(update);
    const { error: updateError } = prospect.email_normalized
      ? await query.eq("email_normalized", prospect.email_normalized)
      : await query.eq("id", prospect.id);
    if (updateError) throw updateError;
    console.log("partner-unsubscribe: prospect opted out", prospect.id);
    return json({ unsubscribed: true });
  } catch (error) {
    console.error("partner-unsubscribe failed:", error instanceof Error ? error.message : String(error));
    return json({ error: "unsubscribe_failed" }, 500);
  }
});
