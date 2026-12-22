-- =====================================================================
-- SFE Hub | 121_planner_all_reps.sql   (Mahmoud, 2026-12-22: the planner is open to every rep). Run after 119.
--   * every active rep with a box can use portal_planner_*; the test rep list is gone
--   * portal_planner_report(month) returns the plans the reps saved for one month
-- If 119 is ever run again, run this file again after it.
-- =====================================================================

-- the signed-in rep, if he is active and has a box (the name is kept: the functions of 119 call it)
create or replace function planner_test_rep() returns int
language plpgsql stable security definer set search_path = public as $$
declare v_rep int := my_rep_id();
begin
  if v_rep is null or portal_rep_box(v_rep) is null or not exists (select 1 from reps where id = v_rep and status = 'Active') then
    raise exception 'The planner is open to active reps only';
  end if;
  return v_rep;
end $$;
revoke all on function planner_test_rep() from public, anon, authenticated;

/** SFE Team: the reps' saved plans of a month against the system's plan, and against what they then did. */
drop function if exists portal_planner_report();
create or replace function portal_planner_report(p_month date) returns table(
  rep_id int, name text, code text, status text, saves int, system_visits int, kept int, moved int, placed int, removed int,
  system_kpi numeric, plan_kpi numeric, due int, done_on_day int, actual_kpi numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  return query
  select r.id, r.name, r.code, p.status, s.saves, i.sys, i.kept, i.moved, i.placed, i.removed,
         (s.system_kpi->>'kpi')::numeric, (p.summary->'kpi'->>'kpi')::numeric, d.due, d.done, k.total_kpi
    from monthly_plans p
    join reps r on r.id = p.rep_id
    left join plan_rep_state s on s.plan_id = p.id
    left join lateral (
      select count(x.orig)::int as sys, count(*) filter (where x.orig = x.day)::int as kept,
             count(*) filter (where x.orig is not null and x.day is not null and x.orig <> x.day)::int as moved,
             count(*) filter (where x.orig is null and x.day is not null)::int as placed,
             count(*) filter (where x.orig is not null and x.day is null)::int as removed
        from jsonb_to_recordset(s.items) as x(day date, orig date)) i on true
    left join lateral (
      select count(*)::int as due,
             count(*) filter (where exists (select 1 from visits v where v.rep_id = r.id and v.doctor_id = pd.doctor_id and v.visit_date = pd.day))::int as done
        from monthly_plan_days pd
       where pd.plan_id = p.id and pd.day <= (select max(visit_date) from visits v where v.rep_id = r.id)) d on true
    left join rep_month_kpi k on k.rep_id = r.id and k.month = p.month
   where p.month = p_month and p.params->>'source' = 'rep'
   order by r.name;
end $$;
revoke all on function portal_planner_report(date) from public, anon;
grant execute on function portal_planner_report(date) to authenticated;

drop function if exists portal_planner_enabled();
drop table if exists portal_planner_testers;
