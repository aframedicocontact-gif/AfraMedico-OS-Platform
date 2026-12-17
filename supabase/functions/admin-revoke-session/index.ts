import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

// Retired. This was a temporary, single-use incident-response function
// (revoked all sessions for one specific test auth user after its tokens
// were accidentally exposed). Left inert since no function-deletion API is
// available.

serve(() => new Response(JSON.stringify({ error: 'retired' }), {
  status: 410,
  headers: { 'Content-Type': 'application/json' },
}));
