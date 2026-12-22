-- =====================================================================
-- SFE Hub | 122_hybrid_visit_linking.sql   (Mahmoud, 2026-12-22)
-- The CRM visits report has no Account ID / Doctor ID, so:
--   * CERTAIN visits are linked automatically: Account type + Account name + Doctor name fit exactly ONE doctor ever listed in
--     that line, and he is in this month's list of the visiting rep (a manager's own visit: in the line's list).
--     The Territory name is not compared: the same rep can work a doctor of another Territory of his box.
--   * every other visit is linked by the Account ID / Doctor ID read from its CRM page (crm_visit_ids, 101).
--     Until that ID is read the visit keeps the link it had, marked 'pending' (link_method 'pending:...').
-- IDs already read are applied every time, so a re-upload never loses them again.
--
--   link_visits(month, line, apply)          replaces relink_strict in the upload and in Re-match. apply = false writes nothing.
--   pending_crm_ids(from, to, only_unlinked) -> the visits whose ID must be read ('pending' ones included)
--   process_visits_month(month)              same as before, but a link made by CRM ID is never swapped for a same-name doctor
--
-- link_method after this file: crm_id | sure | pending:<old method> | pending | id_not_in_list (the CRM ID is in no uploaded list)
-- =====================================================================

create or replace function link_visits(p_month date, p_line smallint default null, p_apply boolean default false)
returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare v_upd int := 0; v_out jsonb;
begin
  perform assert_admin();
  if p_month <> date_trunc('month', p_month)::date then raise exception 'p_month must be the first day of a month'; end if;
  drop table if exists _lv; drop table if exists _ln; drop table if exists _lc; drop table if exists _lp;

  -- one row per loaded visit row; the NSM / FT / TM ... copies ('<ref>/s<id>') follow their rep row
  create temp table _lv on commit drop as
  select v.id as visit_id, v.batch_id, v.crm_id, split_part(v.crm_id, '/', 1) as vid, split_part(v.crm_id, '/', 2)::smallint as line_id,
         v.account_type_id, v.doctor_raw, v.account_raw, v.rep_id, v.account_ext_id as cur_acc, v.doctor_ext_id as cur_doc, v.link_method
    from visits v
   where v.visit_date >= p_month and v.visit_date < (p_month + interval '1 month')::date
     and v.crm_id ~ '^[^/]+/[0-9]+/(AM|PM)$'
     and (p_line is null or split_part(v.crm_id, '/', 2) = p_line::text);
  create index on _lv (doctor_raw, account_raw);

  -- names are normalised once per distinct text
  create temp table _ln on commit drop as
  select n.*, ar_norm(regexp_replace(case when n.doctor_raw ~ '\(\s*\).*\(\s*\)' then regexp_replace(n.doctor_raw, '\(\s*\).*$', '') else n.doctor_raw end, '^[\s-]+', '')) as dn,
         ar_norm(regexp_replace(n.account_raw, '^[\s-]+', '')) as an
    from (select distinct line_id, account_type_id, doctor_raw, account_raw from _lv
           where doctor_raw is not null and account_raw is not null and account_type_id is not null) n;
  analyze _ln;

  -- same-name doctors that were ever in a list of this line, and whose list they are in this month
  create temp table _lc on commit drop as
  select n.line_id, n.account_type_id, n.doctor_raw, n.account_raw, d.account_id, d.doctor_ext_id,
         ls.doctor_id is not null as in_list, ls.rep_id as list_rep
    from _ln n
    join doctors d on d.account_type_id = n.account_type_id and d.name_ar = n.dn and d.account_ar = n.an
    left join list_snapshot ls on ls.month = p_month and ls.doctor_id = d.id and ls.line_id = n.line_id
   where ls.doctor_id is not null
      or exists (select 1 from list_snapshot e where e.doctor_id = d.id and e.line_id = n.line_id);

  create temp table _lp on commit drop as
  with one as (   -- exactly one doctor of that name in the line, and he is in this month's list
    select line_id, account_type_id, doctor_raw, account_raw, min(account_id) as account_id, min(doctor_ext_id) as doctor_ext_id, min(list_rep) as list_rep
      from _lc group by 1, 2, 3, 4 having count(*) = 1 and bool_and(in_list))
  select x.visit_id, x.batch_id, x.crm_id, x.cur_acc, x.cur_doc, x.link_method as old_method,
         case when c.visit_id is not null then case when d.id is not null then c.account_id end
              when o.account_id is not null then o.account_id
              else x.cur_acc end as new_acc,
         case when c.visit_id is not null then case when d.id is not null then c.doctor_id end
              when o.account_id is not null then o.doctor_ext_id
              else x.cur_doc end as new_doc,
         case when c.visit_id is not null then case when d.id is not null then 'crm_id' else 'id_not_in_list' end
              when o.account_id is not null then 'sure'
              when x.cur_doc is null then 'pending'
              else 'pending:' || regexp_replace(coalesce(x.link_method, 'name'), '^pending:', '') end as method
    from _lv x
    left join crm_visit_ids c on x.vid ~ '^[0-9]+$' and c.visit_id = case when x.vid ~ '^[0-9]+$' then x.vid::bigint end
                             and c.account_id is not null and c.doctor_id is not null
    left join doctors d on d.account_type_id = x.account_type_id and d.account_id = c.account_id and d.doctor_ext_id = c.doctor_id
    left join one o on o.line_id = x.line_id and o.account_type_id = x.account_type_id and o.doctor_raw = x.doctor_raw and o.account_raw = x.account_raw
                   and (x.rep_id is null or o.list_rep = x.rep_id);

  select jsonb_build_object('mode', case when p_apply then 'APPLIED' else 'DRY RUN (nothing written)' end, 'month', p_month,
    'visits_checked', count(*),
    'by_id', count(*) filter (where method = 'crm_id'),
    'sure', count(*) filter (where method = 'sure'),
    'need_id', count(*) filter (where method like 'pending%'),
    'id_not_in_list', count(*) filter (where method = 'id_not_in_list'),
    'already_correct', count(*) filter (where new_doc is not null and new_doc = cur_doc and new_acc = cur_acc),
    'would_newly_link', count(*) filter (where new_doc is not null and cur_doc is null),
    'would_relink_to_other_doctor', count(*) filter (where new_doc is not null and cur_doc is not null and (new_doc <> cur_doc or new_acc <> cur_acc)),
    'would_unlink_bad_links', count(*) filter (where new_doc is null and cur_doc is not null),
    'unlinked_stay_unlinked', count(*) filter (where new_doc is null and cur_doc is null))
    into v_out from _lp;

  if p_apply then
    delete from _lp where new_doc is not distinct from cur_doc and new_acc is not distinct from cur_acc and method is not distinct from old_method;
    create index on _lp (batch_id, crm_id);
    analyze _lp;
    update visits v set account_ext_id = p.new_acc, doctor_ext_id = p.new_doc, link_method = p.method
      from _lp p where v.id = p.visit_id;
    get diagnostics v_upd = row_count;
    update visits v set account_ext_id = p.new_acc, doctor_ext_id = p.new_doc, link_method = p.method
      from _lp p
     where v.visit_date >= p_month and v.visit_date < (p_month + interval '1 month')::date
       and v.crm_id ~ '/s[0-9]+$' and v.batch_id = p.batch_id and regexp_replace(v.crm_id, '/s[0-9]+$', '') = p.crm_id;
  end if;
  return v_out || jsonb_build_object('rows_updated', v_upd);
end $$;
revoke all on function link_visits(date, smallint, boolean) from public, anon;
grant execute on function link_visits(date, smallint, boolean) to authenticated;

create or replace function pending_crm_ids(p_from date, p_to date, p_only_unlinked boolean default true)
returns bigint[]
language plpgsql security definer set search_path to 'public' as $$
declare r bigint[];
begin
  perform assert_admin();
  select coalesce(array_agg(x.vid order by x.vid), '{}') into r from (
    select distinct split_part(v.crm_id, '/', 1)::bigint as vid
      from visits v
     where v.visit_date between p_from and p_to
       and v.crm_id ~ '^[0-9]+/'
       and (not p_only_unlinked or v.doctor_ext_id is null or v.link_method like 'pending%')
       and v.link_method is distinct from 'crm_id'
       and not exists (select 1 from crm_visit_ids c where c.visit_id = split_part(v.crm_id, '/', 1)::bigint and c.account_id is not null and c.doctor_id is not null)
  ) x;
  return r;
end $$;
revoke all on function pending_crm_ids(date, date, boolean) from public, anon;
grant execute on function pending_crm_ids(date, date, boolean) to authenticated;

-- process_visits_month: one added condition in step 3 (the live definition is patched, so nothing else in it changes)
do $$
declare d text := replace(pg_get_functiondef('public.process_visits_month(date)'::regprocedure), chr(13), '');
        a text := 'and v2.rep_id is not null and v2.match_status = ''not_in_list'' and v2.doctor_id is not null';
begin
  if position('v2.link_method' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'process_visits_month: step 3 not found, nothing changed'; end if;
  execute replace(d, a, a || ' and v2.link_method is distinct from ''crm_id''');
end $$;

notify pgrst, 'reload schema';
