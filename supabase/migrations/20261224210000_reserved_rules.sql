-- Run this after the release that knows the role "admin", and after the other accounts have it.

-- Full access belongs to one account. A second Super Admin cannot exist, whatever way it is tried.
create unique index if not exists admin_roles_one_super_admin on public.admin_roles (role) where role = 'super_admin';

-- Deleting for good is reserved. The website already checks this; these rules also hold for direct database requests.
do $$
declare
  t text;
begin
  foreach t in array array['resources','opportunities','community_updates','collaborations','collaboration_organizations'] loop
    execute format('drop policy if exists deletion_is_reserved on public.%I', t);
    execute format('create policy deletion_is_reserved on public.%I as restrictive for delete to authenticated using (private.has_permission(''records.delete''))', t);
  end loop;
end $$;

drop policy if exists payment_proof_deletion_is_reserved on storage.objects;
create policy payment_proof_deletion_is_reserved on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'payment-proofs' or private.has_permission('records.delete'));
