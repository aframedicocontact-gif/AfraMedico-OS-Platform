import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildCourseInviteEmail } from "./course-invite-email.ts";

// Admin-triggered: emails the sponsored course invitation to one partner whose
// agreement is fully executed. The email carries the partner coupon, so the
// signed-agreement check is enforced here and not only in the UI.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isValidUUID(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!token) return json({ error: 'Missing Authorization bearer token' }, 401);

    const callerClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser(token);
    if (callerError || !callerData?.user) return json({ error: 'Invalid or expired session' }, 401);

    const metadata = (callerData.user.app_metadata ?? {}) as Record<string, unknown>;
    const organizationId = metadata.organization_id;
    if (metadata.partner_portal === true || !isValidUUID(organizationId)) return json({ error: 'Forbidden' }, 403);

    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: isAdmin, error: adminErr } = await adminClient.rpc('is_active_org_admin', {
      p_auth_user_id: callerData.user.id,
      p_organization_id: organizationId,
    });
    if (adminErr) {
      console.error('is_active_org_admin check error:', adminErr);
      return json({ error: 'Failed to verify caller authorization' }, 500);
    }
    if (!isAdmin) return json({ error: 'Forbidden' }, 403);

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const partnerId = body?.partner_id;
    if (!isValidUUID(partnerId)) return json({ error: 'Invalid partner_id' }, 400);

    const { data: partner, error: partnerErr } = await adminClient
      .from('partners')
      .select('id, name')
      .eq('id', partnerId)
      .eq('organization_id', organizationId)
      .maybeSingle();
    if (partnerErr) {
      console.error('partner lookup error:', partnerErr);
      return json({ error: 'Failed to load partner' }, 500);
    }
    if (!partner) return json({ error: 'Partner not found' }, 404);

    const { data: agreements, error: agreementErr } = await adminClient
      .from('partner_agreements')
      .select('id')
      .eq('partner_id', partnerId)
      .eq('status', 'fully_executed')
      .limit(1);
    if (agreementErr) {
      console.error('agreement lookup error:', agreementErr);
      return json({ error: 'Failed to load the partner agreement' }, 500);
    }
    if (!agreements?.length) return json({ error: 'The partner agreement is not fully signed yet.' }, 409);

    const { data: intake, error: intakeErr } = await adminClient
      .from('partner_network_intake')
      .select('email, full_name')
      .eq('partner_id', partnerId)
      .maybeSingle();
    if (intakeErr) {
      console.error('intake lookup error:', intakeErr);
      return json({ error: 'Failed to load partner contact details' }, 500);
    }
    if (!intake?.email) return json({ error: 'No email address was found for this partner.' }, 422);

    const apiKey = Deno.env.get('RESEND_API_KEY');
    if (!apiKey) return json({ error: 'Email sending is not configured' }, 500);

    const email = buildCourseInviteEmail(intake.full_name ?? partner.name ?? null);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        // Repeated clicks within the same ten minutes deliver one email.
        'Idempotency-Key': `course-invite/${partnerId}/${Math.floor(Date.now() / 600_000)}`,
      },
      body: JSON.stringify({
        from: 'AfraMedico Partner Network <notifications@partners.aframedico.com>',
        reply_to: 'partners@aframedico.com',
        to: [intake.email.trim()],
        ...email,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.id) {
      console.error('Resend rejected course invite:', response.status, payload?.message);
      return json({ error: 'The email service rejected the email. Please try again.' }, 502);
    }

    // The email is already out, so a failed save is reported, not treated as a failed send.
    const sentAt = new Date().toISOString();
    const { error: recordErr } = await adminClient
      .from('partners')
      .update({ course_invited_at: sentAt })
      .eq('id', partnerId)
      .eq('organization_id', organizationId);
    if (recordErr) console.error('course invite date not saved:', recordErr);
    return json({ sent: true, sent_at: recordErr ? null : sentAt });
  } catch (err) {
    console.error('send-partner-course-invite error:', err);
    return json({ error: 'Unexpected error' }, 500);
  }
});
