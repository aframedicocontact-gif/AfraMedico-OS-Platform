-- Medical records for Leads.
-- Private bucket. Objects are stored as <organization_id>/<lead_id>/<uuid>-<filename>.
-- Partners never touch storage directly: the partner-portal edge function checks
-- that the referral belongs to the partner and hands out a one-time signed upload URL.
-- AfraMedico staff (authenticated users whose JWT carries the organization_id)
-- can read and upload files in their own organization folder only.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'lead-documents',
  'lead-documents',
  false,
  26214400, -- 25 MB per file
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "organization members can read lead documents" on storage.objects;
create policy "organization members can read lead documents"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'lead-documents'
  and public.current_organization_id() is not null
  and (storage.foldername(name))[1] = public.current_organization_id()::text
);

drop policy if exists "organization members can upload lead documents" on storage.objects;
create policy "organization members can upload lead documents"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'lead-documents'
  and public.current_organization_id() is not null
  and (storage.foldername(name))[1] = public.current_organization_id()::text
);

alter table public.lead_documents
  add column if not exists uploaded_by_user_id uuid,
  add column if not exists notes text;

create index if not exists lead_documents_lead_id_idx on public.lead_documents (lead_id, created_at desc);
create index if not exists lead_documents_source_referral_idx on public.lead_documents (source_referral_id);

comment on table public.lead_documents is
  'Medical records and other files for a Lead. Files live in the private lead-documents bucket.';
