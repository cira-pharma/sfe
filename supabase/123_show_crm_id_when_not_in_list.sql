-- =====================================================================
-- SFE Hub | 123_show_crm_id_when_not_in_list.sql   (2026-12-22)   NOT APPLIED YET: waiting for Mahmoud
-- A visit whose CRM ID is in no uploaded list (link_method id_not_in_list) now keeps that Account ID / Doctor ID on the visit,
-- so Data Quality shows the IDs and the reason "ID not found in list tables" instead of "no Doctor ID". It stays unlinked,
-- and links by itself on Re-match once the doctor is in an uploaded list. Patches link_visits (122). Safe to run again.
-- =====================================================================
do $$
declare d text := replace(pg_get_functiondef('public.link_visits(date,smallint,boolean)'::regprocedure), chr(13), '');
        a1 text := 'case when c.visit_id is not null then case when d.id is not null then c.account_id end';
        a2 text := 'case when c.visit_id is not null then case when d.id is not null then c.doctor_id end';
        a3 text := 'count(*) filter (where new_doc is not null and cur_doc is null)';
begin
  if position('then c.doctor_id' in d) > 0 and position(a2 in d) = 0 then return; end if;
  if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 then raise exception 'link_visits: expected text not found, nothing changed'; end if;
  d := replace(d, a1, 'case when c.visit_id is not null then c.account_id');
  d := replace(d, a2, 'case when c.visit_id is not null then c.doctor_id');
  d := replace(d, a3, 'count(*) filter (where new_doc is not null and cur_doc is null and method <> ''id_not_in_list'')');
  execute d;
end $$;
