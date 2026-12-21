import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Public endpoint (deploy with --no-verify-jwt). Redeems the permanent
// invite token from a partner activation email.
//
// Supabase magic links expire (max 24h), and partners often open the email
// days later. send-partner-activation-invite therefore emails a stable
// /partner/activate?invite=<token> URL and stores only the token's SHA-256
// hash on partner_auth_links. This function looks the hash up, checks the
// link is still redeemable, and mints a fresh magic link at click time. The
// page redirects to it straight away.
//
// The token is 256 bits of randomness, so guessing is not a practical
// attack. A resend rotates the hash, which retires older emails. Once the
// partner moves past activation (lifecycle_stage leaves the activation
// stages) or staff revoke the link, the token stops working.
//
// Only the action_link is returned -- never the email, partner details,
// auth user id or any token.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Must match send-partner-activation-invite and the Supabase Auth redirect
// allow-list. Hard-coded on purpose.
const PARTNER_ACTIVATE_REDIRECT_URL = 'https://afra-medico-os-platform.vercel.app/partner/activate';

// Same stages in which staff may (re)send an activation invite.
const REDEEMABLE_LIFECYCLE_STAGES = new Set([
  'approved_activation_pending',
  'invitation_sent',
  'registration_started',
  'profile_completed',
]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isValidToken(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const INVALID = { error: 'invalid_invite', message: 'This activation link is no longer valid.' };

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const token = typeof body?.token === 'string' ? body.token.trim().toLowerCase() : null;
    if (!isValidToken(token)) return json(INVALID, 404);

    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const tokenHash = await sha256Hex(token);
    const { data: link, error: linkErr } = await adminClient
      .from('partner_auth_links')
      .select('partner_id, auth_user_id, status')
      .eq('invite_token_hash', tokenHash)
      .maybeSingle();
    if (linkErr) {
      console.error('partner_auth_links lookup error:', linkErr);
      return json({ error: 'Unable to open this activation link right now.' }, 500);
    }
    if (!link || !link.auth_user_id) return json(INVALID, 404);
    if (link.status === 'revoked') {
      return json({ error: 'invite_revoked', message: 'This activation invite has been revoked.' }, 403);
    }

    const { data: partner, error: partnerErr } = await adminClient
      .from('partners')
      .select('lifecycle_stage')
      .eq('id', link.partner_id)
      .maybeSingle();
    if (partnerErr) {
      console.error('partners lookup error:', partnerErr);
      return json({ error: 'Unable to open this activation link right now.' }, 500);
    }
    if (!partner || !REDEEMABLE_LIFECYCLE_STAGES.has(partner.lifecycle_stage)) {
      return json(
        { error: 'already_activated', message: 'This account is already set up. Please sign in.' },
        410,
      );
    }

    const { data: userData, error: userErr } = await adminClient.auth.admin.getUserById(link.auth_user_id);
    const email = userData?.user?.email;
    if (userErr || !email || userData.user.app_metadata?.partner_portal !== true) {
      if (userErr) console.error('getUserById error:', userErr);
      return json(INVALID, 404);
    }

    const { data: linkData, error: genErr } = await adminClient.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { redirectTo: PARTNER_ACTIVATE_REDIRECT_URL },
    });
    const actionLink = linkData?.properties?.action_link;
    if (genErr || !actionLink) {
      console.error('generateLink error:', genErr);
      return json({ error: 'Unable to open this activation link right now.' }, 500);
    }

    return json({ action_link: actionLink });
  } catch (err) {
    console.error('redeem-partner-invite error:', err);
    return json({ error: 'Unable to open this activation link right now.' }, 500);
  }
});
