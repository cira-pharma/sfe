-- =====================================================================
-- SFE Hub | 124_resigned_in_doubles.sql   (Mahmoud, 2026-12-22)
-- Somebody who leaves in the middle of a month gets the END OF THE PREVIOUS MONTH as resign date. His own visits of the unfinished
-- month are not wanted, but the Double visits of the colleague who stayed (manager or rep) must stay and stay Double.
--   1. Managers report: a visit of type D whose Members name a rep is a Double, also when the rep's own row is missing.
--   2. process_visits_month removes the visit rows dated after their OWNER's resign date (the colleague's row is kept).
--   3. v_dq_double_pairing: both directions, without the pairs whose missing person had resigned (or a Double of two managers).
-- The live definitions are patched. Safe to run again.
-- =====================================================================
do $$
declare d text; a text;
        u text := ' UNION
         SELECT m.visit_key, m.manager_id
           FROM visits m
          WHERE m.manager_id IS NOT NULL AND m.visit_type = ''D'' AND m.members IS NOT NULL
            AND EXISTS (SELECT 1 FROM unnest(string_to_array(m.members, '' | '')) t(n) JOIN reps rr ON rr.name_norm = norm_name(t.n))
';
begin
  -- 1a. the view
  d := pg_get_viewdef('public.v_manager_report'::regclass);
  if position('rr.name_norm' in d) = 0 then
    a := 'WHERE (m.manager_id IS NOT NULL)
        UNION
';
    if position(a in d) = 0 then raise exception 'v_manager_report: rep_keys not found, nothing changed'; end if;
    execute 'create or replace view public.v_manager_report with (security_invoker = true) as ' || replace(d, a, 'WHERE (m.manager_id IS NOT NULL)' || u || '        UNION
');
  end if;
  -- 1b. the same for a free date range
  d := replace(pg_get_functiondef('public.manager_report_range(date,date)'::regprocedure), chr(13), '');
  if position('rr.name_norm' in d) = 0 then
    a := '  where m.manager_id is not null
  union
';
    if position(a in d) = 0 then raise exception 'manager_report_range: rep_keys not found, nothing changed'; end if;
    execute replace(d, a, '  where m.manager_id is not null
' || u || '  union
');
  end if;
  -- 2. visits after the owner's resign date
  d := replace(pg_get_functiondef('public.process_visits_month(date)'::regprocedure), chr(13), '');
  if position('v_resigned' in d) = 0 then
    if position('r jsonb;' in d) = 0 or position('  -- 1) resolve the ID -> doctors.id' in d) = 0 or position('  return r;' in d) = 0 then
      raise exception 'process_visits_month: expected text not found, nothing changed';
    end if;
    d := replace(d, 'r jsonb;', 'r jsonb; v_resigned int := 0;');
    d := replace(d, '  -- 1) resolve the ID -> doctors.id', '  -- 0) a resigned owner has no visits after his resign date; the row of the colleague in a Double is another row and stays
  delete from visits v
   where v.visit_date >= p_month and v.visit_date < v_end
     and (exists (select 1 from reps o where o.id = v.rep_id and o.status = ''Resigned'' and v.visit_date > o.resign_date)
       or exists (select 1 from managers o where o.id = v.manager_id and o.status = ''Resigned'' and v.visit_date > o.resign_date));
  get diagnostics v_resigned = row_count;

  -- 1) resolve the ID -> doctors.id');
    d := replace(d, '  return r;', '  return r || jsonb_build_object(''resigned_removed'', v_resigned);');
    execute d;
  end if;
end $$;

-- 3. pairing problems
create or replace view v_dq_double_pairing with (security_invoker = true) as
with k as (
  select v.visit_key, min(v.visit_date) as visit_date, count(*) as rows,
         count(*) filter (where v.rep_id is not null) as rep_rows,
         count(*) filter (where v.manager_id is not null) as manager_rows,
         min(v.shift) as shift, string_agg(distinct r.name, ', ') as rep_names, string_agg(distinct g.name, ', ') as manager_names,
         min(v.doctor_raw) as doctor_raw, min(v.doctor_ext_id) as doctor_ext_id, max(v.members) as members
    from visits v
    left join reps r on r.id = v.rep_id
    left join managers g on g.id = v.manager_id
   where v.visit_type = 'D'
   group by v.visit_key
  having count(*) filter (where v.manager_id is not null) = 0 or count(*) filter (where v.rep_id is not null) = 0)
select k.visit_key, k.visit_date, k.rows, k.rep_rows, k.manager_rows,
       case when k.manager_rows = 0 then 'Double with no manager row' else 'Double with no rep row' end as issue,
       k.shift, k.rep_names, k.manager_names, k.doctor_raw, k.doctor_ext_id, k.members
  from k
 where case when k.manager_rows = 0
            then not exists (select 1 from unnest(string_to_array(k.members, ' | ')) t(n) join managers m on norm_name(m.name) = norm_name(t.n)
                              where m.status = 'Resigned' and m.resign_date < k.visit_date)
            else not exists (select 1 from unnest(string_to_array(k.members, ' | ')) t(n) join reps m on m.name_norm = norm_name(t.n)
                              where m.status = 'Resigned' and m.resign_date < k.visit_date)
             and (exists (select 1 from unnest(string_to_array(k.members, ' | ')) t(n) join reps m on m.name_norm = norm_name(t.n))
                  or not exists (select 1 from unnest(string_to_array(k.members, ' | ')) t(n) join managers m on norm_name(m.name) = norm_name(t.n)))
       end;

notify pgrst, 'reload schema';
