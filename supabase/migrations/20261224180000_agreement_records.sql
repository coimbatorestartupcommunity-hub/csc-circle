-- Signed agreements are legal records. Their text can only change through csc_amend_agreement, which keeps the text
-- that was signed together with its seal, and they cannot be deleted.
alter table public.digital_agreements
  add column if not exists amendments jsonb not null default '[]'::jsonb,
  add column if not exists issued_at timestamptz,
  add column if not exists accepted_sections integer;

comment on column public.digital_agreements.amendments is 'Every change made after signing, oldest first, each with the complete text and seal it replaced.';
comment on column public.digital_agreements.issued_at is 'When CSC sent the agreement for signing.';
comment on column public.digital_agreements.accepted_sections is 'How many sections the signer accepted one by one. Empty for agreements signed before this was introduced.';

-- The signing window was always 30 days, so the day an agreement was sent is known.
update public.digital_agreements
   set issued_at = expires_at - interval '30 days'
 where issued_at is null and status <> 'draft' and expires_at is not null;

create or replace function private.guard_signed_agreement()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'signed' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'signed agreement cannot be deleted';
  end if;
  if coalesce(current_setting('csc.agreement_amendment', true), '') <> 'on'
    and (to_jsonb(new) - array['partner_logo_path', 'updated_at', 'signed_user_id', 'created_by', 'issued_at', 'recipient_whatsapp'])
        is distinct from
        (to_jsonb(old) - array['partner_logo_path', 'updated_at', 'signed_user_id', 'created_by', 'issued_at', 'recipient_whatsapp'])
  then
    raise exception 'signed agreement cannot be changed';
  end if;
  return new;
end
$$;

drop trigger if exists guard_signed_agreement on public.digital_agreements;
create trigger guard_signed_agreement
  before update or delete on public.digital_agreements
  for each row execute function private.guard_signed_agreement();

-- Changes the text of an agreement. For a signed one, the earlier text, its seal and the reason are added to "amendments".
create or replace function public.csc_amend_agreement(target uuid, amended jsonb, amendment jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.digital_agreements;
  fields constant text[] := array[
    'title', 'eyebrow', 'subtitle', 'effective_date', 'duration_label', 'recipient_name', 'recipient_role', 'recipient_org',
    'csc_signatory_name', 'csc_signatory_role', 'form_data', 'sections', 'document_hash'];
  previous jsonb;
begin
  select * into a from public.digital_agreements d where d.id = target for update;
  if not found then
    raise exception 'agreement not found';
  end if;
  if a.status not in ('draft', 'sent', 'opened', 'signed') then
    raise exception 'agreement is closed';
  end if;
  if exists (select 1 from jsonb_object_keys(amended) k where k <> all (fields)) then
    raise exception 'unknown field';
  end if;
  if jsonb_typeof(coalesce(amended->'sections', to_jsonb(a.sections))) <> 'array'
    or jsonb_array_length(coalesce(amended->'sections', to_jsonb(a.sections))) = 0
    or coalesce(amended->>'document_hash', '') !~ '^[0-9a-f]{64}$'
  then
    raise exception 'incomplete text';
  end if;

  perform set_config('csc.agreement_amendment', 'on', true);
  if a.status = 'signed' then
    if coalesce(amendment->>'confirmed_by', '') = '' or jsonb_typeof(amendment->'changes') is distinct from 'array' or amendment->>'amended_at' is null then
      raise exception 'amendment details missing';
    end if;
    select jsonb_object_agg(key, value) into previous from jsonb_each(to_jsonb(a)) where key = any (fields);
    update public.digital_agreements
       set amendments = amendments || jsonb_build_array(jsonb_build_object(
             'number', jsonb_array_length(amendments) + 1,
             'amended_at', amendment->>'amended_at',
             'confirmed_by', amendment->>'confirmed_by',
             'changes', amendment->'changes',
             'previous', previous))
     where id = target;
  end if;

  update public.digital_agreements d
     set title = n.title, eyebrow = n.eyebrow, subtitle = n.subtitle, effective_date = n.effective_date,
         duration_label = n.duration_label, recipient_name = n.recipient_name, recipient_role = n.recipient_role,
         recipient_org = n.recipient_org, csc_signatory_name = n.csc_signatory_name, csc_signatory_role = n.csc_signatory_role,
         form_data = n.form_data, sections = n.sections, document_hash = n.document_hash, updated_at = now()
    from jsonb_populate_record(a, amended) n
   where d.id = target;
  perform set_config('csc.agreement_amendment', '', true);
end
$$;

revoke all on function public.csc_amend_agreement(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.csc_amend_agreement(uuid, jsonb, jsonb) to service_role;
