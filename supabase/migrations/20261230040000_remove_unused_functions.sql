-- The pages for consultations, the résumé builder and the old text editor are gone. Their stored data stays; only the functions go.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname in ('submit_consultation', 'get_member_resume', 'save_member_resume', 'csc_save_content', 'save_content')
  loop execute 'drop function ' || f.signature; end loop;
end $$;
