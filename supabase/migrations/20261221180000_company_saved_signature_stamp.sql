-- Saved company signature + stamp for AfraMedico countersignature.
--
-- An organization administrator can upload a signature image and a company
-- stamp image once; they are kept in the private partner-agreements bucket
-- (service-role only) under signature-assets/<organization_id>/... and can be
-- applied on countersign instead of drawing on a trackpad. The drawn-signature
-- path (countersign_partner_agreement) is left unchanged.

create table if not exists public.organization_signature_assets (
  organization_id uuid primary key,
  signature_image_path text,
  signature_image_sha256 text,
  stamp_image_path text,
  stamp_image_sha256 text,
  default_signer_title text,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

alter table public.organization_signature_assets enable row level security;
-- No policies: only the service-role Edge Function reads or writes this table.

comment on table public.organization_signature_assets is
  'Saved company signature/stamp image references per organization, used for admin countersignature. Service-role access only.';

alter table public.partner_agreements
  add column if not exists company_signature_method text,
  add column if not exists company_signature_image_path text,
  add column if not exists company_stamp_image_path text,
  add column if not exists company_stamp_image_sha256 text;

create or replace function public.countersign_partner_agreement_with_image(
  p_agreement_id uuid,
  p_countersigned_by uuid,
  p_organization_id uuid,
  p_signer_name text,
  p_signer_title text,
  p_signature_image_path text,
  p_signature_sha256 text,
  p_stamp_image_path text,
  p_stamp_sha256 text,
  p_verification_code text
)
returns public.partner_agreements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.partner_agreements;
begin
  select * into v_row
  from public.partner_agreements
  where id = p_agreement_id
    and organization_id = p_organization_id
  for update;

  if v_row.id is null then
    raise exception 'Agreement not found';
  end if;

  if v_row.status = 'fully_executed' then
    return v_row;
  end if;

  if v_row.status <> 'pending_aframedico_signature' then
    raise exception 'Agreement is not awaiting AfraMedico countersignature';
  end if;

  update public.partner_agreements
  set status = 'fully_executed',
      company_signer_name = p_signer_name,
      company_signer_title = p_signer_title,
      company_signature_strokes = '[]'::jsonb,
      company_signature_sha256 = p_signature_sha256,
      company_signature_method = 'saved_signature_image',
      company_signature_image_path = p_signature_image_path,
      company_stamp_image_path = p_stamp_image_path,
      company_stamp_image_sha256 = p_stamp_sha256,
      company_signed_at = now(),
      fully_executed_at = now(),
      verification_code = p_verification_code,
      countersigned_by = p_countersigned_by
  where id = p_agreement_id
  returning * into v_row;

  insert into public.partner_agreement_events (
    organization_id, agreement_id, partner_id, auth_user_id, event_type, event_data
  ) values (
    p_organization_id,
    p_agreement_id,
    v_row.partner_id,
    p_countersigned_by,
    'countersigned',
    jsonb_build_object(
      'verification_code', p_verification_code,
      'signature_method', 'saved_signature_image',
      'signature_sha256', p_signature_sha256,
      'stamp_sha256', p_stamp_sha256
    )
  );

  update public.partners
  set status = 'active', lifecycle_stage = 'active_partner'
  where id = v_row.partner_id
    and organization_id = p_organization_id;

  return v_row;
end;
$$;

revoke all on function public.countersign_partner_agreement_with_image(uuid, uuid, uuid, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.countersign_partner_agreement_with_image(uuid, uuid, uuid, text, text, text, text, text, text, text) to service_role;
