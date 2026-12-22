-- =====================================================================
-- SFE Hub | 118_lock_planner_inputs.sql   (Mahmoud, 2026-12-22: "a rep sees only his own data")
-- planner_inputs() returned any rep's list, visits and GPS to any caller, even without a login.
--   * the query moves, unchanged, to planner_inputs_core(), which no API role can execute
--   * planner_inputs() keeps its name and result, and answers the SFE Team, or a rep for himself only
--   * the plan tables are readable by the SFE Team only (they were readable by every login)
-- If 117 is ever run again, run this file again after it.
-- =====================================================================
do $$
begin
  if position('planner_inputs_core' in pg_get_functiondef('public.planner_inputs(int, date, date)'::regprocedure)) = 0 then
    drop function if exists planner_inputs_core(int, date, date);
    alter function planner_inputs(int, date, date) rename to planner_inputs_core;
  end if;
end $$;
revoke all on function planner_inputs_core(int, date, date) from public, anon, authenticated;

create or replace function planner_inputs(p_rep int, p_month date, p_from date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_admin() or coalesce(p_rep = my_rep_id(), false)) then
    raise exception 'You can only open your own plan';
  end if;
  return planner_inputs_core(p_rep, p_month, p_from);
end $$;
revoke all on function planner_inputs(int, date, date) from public, anon;
grant execute on function planner_inputs(int, date, date) to authenticated;

drop policy if exists read_all on monthly_plans;
drop policy if exists read_all on monthly_plan_days;
drop policy if exists read_all on plan_requests;
