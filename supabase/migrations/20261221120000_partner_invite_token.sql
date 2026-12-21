-- Permanent partner activation invite link.
--
-- Supabase magic links expire (max 24h), and partners often open the
-- invitation email days later. The invite email now carries a stable
-- /partner/activate?invite=<token> URL instead. The public
-- redeem-partner-invite Edge Function looks the token up by its SHA-256
-- hash and mints a fresh magic link at click time, so the link keeps
-- working until the partner finishes activation or staff revoke it.
--
-- Only the hash is stored; the raw token exists solely in the email.

alter table public.partner_auth_links
  add column if not exists invite_token_hash text;

create unique index if not exists partner_auth_links_invite_token_hash_key
  on public.partner_auth_links (invite_token_hash)
  where invite_token_hash is not null;

comment on column public.partner_auth_links.invite_token_hash is
  'SHA-256 hex of the permanent invite token in the activation email. Rotated on every resend.';
