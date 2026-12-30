-- Last time the sponsored course invitation email was sent to a signed partner.
alter table public.partners
  add column if not exists course_invited_at timestamptz;

-- First invitation, sent before this column existed (time taken from Resend).
update public.partners
set course_invited_at = '2026-12-30 22:42:46+00'
where id = '08e833c0-9142-4aa2-a572-8288588a07fd'
  and course_invited_at is null;
