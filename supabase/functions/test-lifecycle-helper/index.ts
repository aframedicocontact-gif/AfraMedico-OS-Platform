import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

// RETIRED. This was a temporary, test-only helper used during development to
// verify partner-lifecycle, partner-activation-routing, and OTP redirect_to
// fixes without sending real emails. It is neutralized and must not be
// reactivated with real functionality outside of an explicit, supervised
// debugging session.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  return new Response(JSON.stringify({ error: 'Gone' }), {
    status: 410,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
