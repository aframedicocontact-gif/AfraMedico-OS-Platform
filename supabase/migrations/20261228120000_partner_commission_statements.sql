-- Partner commission statements (My Earnings, stage 1).
-- Extends partner_commissions: one row per payment AfraMedico actually received.
-- The database computes net revenue and commission. Staff may prepare drafts;
-- only a listed finance approver may issue, verify, cancel or mark as paid.

create table public.finance_approvers (
  user_id uuid not null,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (user_id, organization_id),
  constraint finance_approvers_user_same_organization_fk
    foreign key (user_id, organization_id) references public.user_profiles(id, organization_id) on delete restrict
);
comment on table public.finance_approvers is
  'Staff who may approve and pay partner commissions. Changed by migration only; no client write access.';
alter table public.finance_approvers enable row level security;
revoke all on public.finance_approvers from anon, authenticated;
grant select on public.finance_approvers to authenticated;
create policy "staff can see own approver record" on public.finance_approvers
  for select to authenticated
  using (user_id = (select auth.uid()) and organization_id = public.current_organization_id());

insert into public.finance_approvers (user_id, organization_id)
values ('30e81532-184d-4cfa-9b81-cfa42b76df0c', 'e3b2dddc-9874-4911-b0f0-9dab1dd69248');

create function public.is_finance_approver(target_organization uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.finance_approvers a
    join public.user_profiles u on u.id = a.user_id and u.organization_id = a.organization_id
    where a.user_id = (select auth.uid())
      and a.organization_id = target_organization
      and u.status = 'active'
  );
$$;
revoke all on function public.is_finance_approver(uuid) from public, anon;
grant execute on function public.is_finance_approver(uuid) to authenticated, service_role;

-- Monday to Friday; public holidays are not excluded.
create function public.add_business_days(start_date date, day_count integer)
returns date language plpgsql immutable set search_path = ''
as $$
declare d date := start_date; n integer := 0;
begin
  while n < day_count loop
    d := d + 1;
    if extract(isodow from d) < 6 then n := n + 1; end if;
  end loop;
  return d;
end;
$$;

create sequence public.partner_commission_statement_seq;
revoke all on sequence public.partner_commission_statement_seq from public, anon, authenticated;

alter table public.partner_commissions
  alter column commission_rate set default 40,
  add column entry_type text not null default 'revenue',
  add column adjusts_commission_id uuid,
  add column correction_reason text,
  add column gross_received numeric(14,2) not null default 0,
  add column deduction_taxes numeric(14,2) not null default 0,
  add column deduction_processing_fees numeric(14,2) not null default 0,
  add column deduction_refunds numeric(14,2) not null default 0,
  add column deduction_other numeric(14,2) not null default 0,
  add column deduction_note text,
  add column net_revenue numeric(14,2) generated always as
    (gross_received - deduction_taxes - deduction_processing_fees - deduction_refunds - deduction_other) stored,
  add column received_on date,
  add column statement_number text,
  add column statement_issued_at timestamptz,
  add column partner_invoice_number text,
  add column invoice_received_on date,
  add column invoice_verified_on date,
  add column payment_due_on date,
  add column paid_on date,
  add column payment_reference text,
  add constraint partner_commissions_statement_number_unique unique (statement_number),
  add constraint partner_commissions_entry_type_check check (entry_type in ('revenue', 'adjustment')),
  add constraint partner_commissions_rate_check check (commission_rate between 0 and 100),
  add constraint partner_commissions_currency_check check (currency ~ '^[A-Z]{3}$'),
  add constraint partner_commissions_amounts_check check (
    gross_received >= 0 and deduction_taxes >= 0 and deduction_processing_fees >= 0
    and deduction_refunds >= 0 and deduction_other >= 0),
  add constraint partner_commissions_net_check check (
    entry_type = 'adjustment'
    or gross_received - deduction_taxes - deduction_processing_fees - deduction_refunds - deduction_other >= 0),
  add constraint partner_commissions_other_note_check check (
    deduction_other = 0 or nullif(btrim(deduction_note), '') is not null),
  add constraint partner_commissions_adjustment_check check (
    (entry_type = 'revenue' and adjusts_commission_id is null)
    or (entry_type = 'adjustment' and adjusts_commission_id is not null
        and nullif(btrim(correction_reason), '') is not null)),
  add constraint partner_commissions_adjusts_same_organization_fk
    foreign key (adjusts_commission_id, organization_id)
    references public.partner_commissions(id, organization_id) on delete restrict;
create index partner_commissions_adjusts_idx on public.partner_commissions (adjusts_commission_id);

create function public.guard_partner_commission()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  approver boolean := public.is_finance_approver(new.organization_id);
  old_status text := case when tg_op = 'UPDATE' then old.commission_status end;
  original public.partner_commissions;
begin
  if tg_op = 'INSERT' then
    if new.commission_status not in ('pending', 'calculated') then
      raise exception 'A commission must start as a draft.';
    end if;
    if new.approved_by is not null or new.approved_at is not null or new.statement_number is not null
       or new.statement_issued_at is not null or new.partner_invoice_number is not null
       or new.invoice_received_on is not null or new.invoice_verified_on is not null
       or new.payment_due_on is not null or new.paid_on is not null or new.paid_at is not null
       or new.payment_reference is not null then
      raise exception 'Statement, invoice and payment details cannot be set on a draft.';
    end if;
  else
    if (new.id, new.organization_id, new.created_at) is distinct from (old.id, old.organization_id, old.created_at) then
      raise exception 'Commission identity cannot be changed.';
    end if;
    if old_status in ('paid', 'cancelled', 'no_commission') then
      raise exception 'This commission is final. Record an adjustment instead.';
    end if;
    -- System-set values: ignore anything a client sends.
    new.approved_by := old.approved_by; new.approved_at := old.approved_at;
    new.statement_number := old.statement_number; new.statement_issued_at := old.statement_issued_at;
    new.payment_due_on := old.payment_due_on; new.paid_at := old.paid_at;
  end if;

  if old_status in ('approved', 'disputed') then
    if (new.case_id, new.partner_id, new.commission_owner_id, new.hospital_referral_id, new.commission_type,
        new.commission_rate, new.commission_amount, new.currency, new.calculation_basis, new.override_reason,
        new.entry_type, new.adjusts_commission_id, new.gross_received, new.deduction_taxes,
        new.deduction_processing_fees, new.deduction_refunds, new.deduction_other, new.deduction_note, new.received_on)
       is distinct from
       (old.case_id, old.partner_id, old.commission_owner_id, old.hospital_referral_id, old.commission_type,
        old.commission_rate, old.commission_amount, old.currency, old.calculation_basis, old.override_reason,
        old.entry_type, old.adjusts_commission_id, old.gross_received, old.deduction_taxes,
        old.deduction_processing_fees, old.deduction_refunds, old.deduction_other, old.deduction_note, old.received_on) then
      raise exception 'An issued statement cannot be edited. Record an adjustment instead.';
    end if;
  else
    if new.commission_type not in ('standard', 'override') then
      raise exception 'Only standard and override commissions are supported.';
    end if;
    if new.commission_type = 'standard' and new.commission_rate is distinct from 40 then
      raise exception 'The standard commission rate is 40 percent.';
    end if;
    if new.commission_rate is null then raise exception 'Commission rate is required.'; end if;
    if not exists (select 1 from public.leads l where l.converted_case_id = new.case_id
                   and l.partner_id = new.partner_id and l.organization_id = new.organization_id) then
      raise exception 'This partner did not refer this case.';
    end if;
    if new.entry_type = 'adjustment' then
      select * into original from public.partner_commissions c
        where c.id = new.adjusts_commission_id and c.organization_id = new.organization_id;
      if original.id is null or original.id = new.id or original.entry_type <> 'revenue'
         or original.commission_status not in ('approved', 'disputed', 'paid')
         or (original.case_id, original.partner_id, original.currency, original.commission_rate)
            is distinct from (new.case_id, new.partner_id, new.currency, new.commission_rate) then
        raise exception 'An adjustment must match an issued statement (case, partner, currency and rate).';
      end if;
    end if;
    new.commission_amount := round((new.gross_received - new.deduction_taxes - new.deduction_processing_fees
      - new.deduction_refunds - new.deduction_other) * new.commission_rate / 100, 2);
  end if;

  if tg_op = 'INSERT' then return new; end if;

  if new.commission_status is distinct from old_status then
    if not ((old_status in ('pending', 'calculated') and new.commission_status in ('pending', 'calculated', 'approved', 'cancelled', 'no_commission'))
         or (old_status = 'approved' and new.commission_status in ('disputed', 'paid', 'cancelled'))
         or (old_status = 'disputed' and new.commission_status in ('approved', 'cancelled'))) then
      raise exception 'Status cannot change from % to %.', old_status, new.commission_status;
    end if;
    if not approver and not (old_status in ('pending', 'calculated') and new.commission_status in ('pending', 'calculated')) then
      raise exception 'Only a finance approver can do this.' using errcode = '42501';
    end if;
  end if;

  if new.commission_status = 'cancelled' and nullif(btrim(new.correction_reason), '') is null then
    raise exception 'A reason is required to cancel a commission.';
  end if;

  if new.commission_status = 'approved' and old_status in ('pending', 'calculated') then
    if new.received_on is null or new.received_on > current_date then
      raise exception 'The date the money was received and cleared is required.';
    end if;
    if new.commission_amount = 0 then raise exception 'There is no commission to approve.'; end if;
    new.approved_by := auth.uid();
    new.approved_at := now();
    new.statement_issued_at := now();
    new.statement_number := 'CS-' || to_char(now(), 'YYYY') || '-'
      || lpad(nextval('public.partner_commission_statement_seq')::text, 5, '0');
  end if;

  if (new.partner_invoice_number, new.invoice_received_on, new.invoice_verified_on)
     is distinct from (old.partner_invoice_number, old.invoice_received_on, old.invoice_verified_on) then
    if old_status <> 'approved' then raise exception 'An invoice can be recorded only on an open issued statement.'; end if;
    if (old.invoice_verified_on is not null or new.invoice_verified_on is not null) and not approver then
      raise exception 'Only a finance approver can verify an invoice.' using errcode = '42501';
    end if;
    if new.invoice_verified_on is not null and (nullif(btrim(new.partner_invoice_number), '') is null
       or new.invoice_received_on is null or new.invoice_verified_on < new.invoice_received_on
       or new.invoice_verified_on > current_date) then
      raise exception 'Invoice number, received date and a valid verification date are required.';
    end if;
    new.payment_due_on := case when new.invoice_verified_on is null then null
      else public.add_business_days(new.invoice_verified_on, 15) end;
  end if;

  if new.commission_status = 'paid' then
    if new.commission_amount < 0 then raise exception 'A negative adjustment cannot be marked as paid.'; end if;
    if new.invoice_verified_on is null or new.paid_on is null or new.paid_on > current_date
       or nullif(btrim(new.payment_reference), '') is null then
      raise exception 'A verified invoice, payment date and payment reference are required.';
    end if;
    new.paid_at := now();
  elsif new.paid_on is not null or new.payment_reference is not null then
    raise exception 'Payment details can be set only when marking as paid.';
  end if;
  return new;
end;
$$;

create function public.audit_partner_commission()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare previous jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - 'updated_at' end;
        current_row jsonb := to_jsonb(new) - 'updated_at';
begin
  if previous is not distinct from current_row then return null; end if;
  insert into public.financial_audit_events
    (organization_id, case_id, commission_id, user_id, action, old_value, new_value, reason)
  values (new.organization_id, new.case_id, new.id,
    (select u.id from public.user_profiles u where u.id = auth.uid() and u.organization_id = new.organization_id),
    case when tg_op = 'INSERT' then 'commission_created'
         when new.commission_status is distinct from old.commission_status then 'commission_' || new.commission_status
         else 'commission_updated' end,
    previous::text, current_row::text, coalesce(new.correction_reason, new.override_reason));
  return null;
end;
$$;
revoke all on function public.guard_partner_commission(), public.audit_partner_commission() from public, anon, authenticated;

create trigger partner_commissions_guard before insert or update on public.partner_commissions
  for each row execute function public.guard_partner_commission();
create trigger partner_commissions_audit after insert or update on public.partner_commissions
  for each row execute function public.audit_partner_commission();

-- Commissions are cancelled, never deleted.
drop policy "organization members can manage partner commissions" on public.partner_commissions;
create policy "staff can view partner commissions" on public.partner_commissions
  for select to authenticated using (organization_id = public.current_organization_id());
create policy "staff can prepare partner commissions" on public.partner_commissions
  for insert to authenticated with check (organization_id = public.current_organization_id());
create policy "staff can update partner commissions" on public.partner_commissions
  for update to authenticated using (organization_id = public.current_organization_id())
  with check (organization_id = public.current_organization_id());
revoke all on public.partner_commissions from anon;
revoke delete, truncate on public.partner_commissions from authenticated;
