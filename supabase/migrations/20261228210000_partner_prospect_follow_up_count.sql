-- Counts reminders sent after the first invitation, so each stage gets its own text
-- and nobody receives the same reminder twice.
alter table public.partner_prospects
  add column if not exists follow_up_count integer not null default 0;

-- Rounds 1-4 (24-25 Dec 2026) were first reminders; earlier rows had only the invitation date overwritten.
update public.partner_prospects
set follow_up_count = 1
where follow_up_count = 0
  and (
    invitation_sent_at between '2026-12-24 04:40+00' and '2026-12-24 04:52+00'
    or invitation_sent_at between '2026-12-24 12:55+00' and '2026-12-24 13:06+00'
    or invitation_sent_at between '2026-12-25 00:36+00' and '2026-12-25 01:02+00'
  );
