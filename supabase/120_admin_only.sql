-- =====================================================================
-- SFE Hub | 120_admin_only.sql   (Mahmoud, 2026-12-22: "lock everything, admin only")
-- What a rep, a District Manager or a visitor without a login could still reach is closed.
--   1. Functions: nothing but ping() (the keep-alive job) can be called without a login.
--   2. plan_actuals / vacant_manager_boxes answer the SFE Team only.
--   3. Internal portal helpers are called by the portal functions only, never from the API.
--   4. Reference tables that every login could read are readable by the SFE Team only.
-- Not changed: the scoped_read policies (a rep reads his own rows, a District Manager his team's)
-- and the portal_* functions the Rep Portal calls. The portal reads no table except user_roles.
-- The sales functions and v_sales_cube / v_manager_joint_days already return nothing to non-admins.
-- Safe to run again. New functions still get Supabase's default grants: revoke anon in their own file.
-- =====================================================================

-- 1. No login, no functions (signed-in access stays exactly as it was)
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, has_function_privilege('authenticated', p.oid, 'execute') as signed_in
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname <> 'ping'
       and has_function_privilege('anon', p.oid, 'execute')
       and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.signed_in then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

-- 2. SFE Team only
create or replace function plan_actuals(p_rep int, p_month date)
returns table(day date, doctor_id int, visit_time time)
language sql stable security definer set search_path = public as $$
  select v.visit_date, v.doctor_id, v.visit_time
    from visits v
   where is_admin()
     and v.rep_id = p_rep and v.doctor_id is not null and v.acc_type_code in ('C','PC')
     and v.visit_date >= date_trunc('month', p_month)::date
     and v.visit_date <  (date_trunc('month', p_month) + interval '1 month')::date
   order by 1, 3
$$;

create or replace function vacant_manager_boxes(p_month date default (date_trunc('month', current_date::timestamptz))::date)
returns table(box_id int, box_name text, line_name text, district text, district_manager text)
language sql stable security definer set search_path = public as $$
  select distinct b.id, b.name, l.name, bd.district, m.name
  from org_month om
  join boxes b on b.id = om.box_id
  join lines l on l.id = b.line_id
  left join box_district bd on bd.box_id = b.id
  left join district_manager dm on dm.line_id = b.line_id and dm.district = bd.district
  left join managers m on m.id = dm.manager_id
  where is_admin() and om.month = p_month and om.manager_id is null
  order by 3, 4, 2;
$$;

-- 3. Internal helpers: only other database functions call them
revoke execute on function
  portal_notify(uuid, bigint, text), portal_log(bigint, text, text, text), portal_user_of(int, int),
  portal_box_manager(int), portal_rep_box(int), portal_item_label(bigint), portal_actor_name(),
  portal_dup_check(text, text), visit_cost_for(date)
from public, anon, authenticated;

-- 4. Tables: drop "every login can read"; admin_all already covers the SFE Team
do $$
declare p record;
begin
  for p in
    select polname, polrelid::regclass as tbl from pg_policy
     where polname in ('read_all', 'bd_read', 'dm_read') and polcmd = 'r'
       and pg_get_expr(polqual, polrelid) = 'true'
       and polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)
  loop
    execute format('drop policy %I on %s', p.polname, p.tbl);
  end loop;
end $$;
drop policy if exists admin_all on box_district;
create policy admin_all on box_district for all to authenticated using (is_admin()) with check (is_admin());
drop policy if exists admin_all on district_manager;
create policy admin_all on district_manager for all to authenticated using (is_admin()) with check (is_admin());
