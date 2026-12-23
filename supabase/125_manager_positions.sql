-- =====================================================================
-- SFE Hub | 125_manager_positions.sql   (Mahmoud, 2026-12-23)
-- A manager position is a district of a line ("Delta East CIRA 2"). It keeps its boxes when the manager leaves ("Vacant Delta East
-- CIRA 2"), and hiring a manager into it puts them on ALL its boxes at once.
--   1. district_manager follows manager_box by itself (trigger), so it can no longer keep the name of somebody who left:
--      the manager of a district = the active DM holding most of its boxes with an open end; nobody = vacant (null).
--      Somebody else covering the boxes (an NSM) leaves the position vacant.
--   2. hire_manager_to_district: new manager (code + name) or an existing one, on every box of the district, one rebuild.
-- Safe to run again.
-- =====================================================================
create or replace function public.sync_district_managers()
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  insert into district_manager(line_id, district)
  select distinct b.line_id, bd.district from box_district bd join boxes b on b.id = bd.box_id
  on conflict (line_id, district) do nothing;

  update district_manager dm
     set manager_id = x.manager_id
    from (select d.line_id, d.district,
                 (select mb.manager_id
                    from box_district bd
                    join boxes b on b.id = bd.box_id and b.line_id = d.line_id
                    join manager_box mb on mb.box_id = b.id and mb.valid_to is null
                    join managers m on m.id = mb.manager_id and m.status = 'Active' and m.role_type = 'DM'
                   where bd.district = d.district
                   group by mb.manager_id
                   order by count(*) desc, max(mb.valid_from) desc, mb.manager_id
                   limit 1) as manager_id
            from district_manager d) x
   where dm.line_id = x.line_id and dm.district = x.district and dm.manager_id is distinct from x.manager_id;
end $$;
revoke all on function public.sync_district_managers() from public, anon, authenticated;

create or replace function public.trg_sync_district_managers()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  perform sync_district_managers();
  return null;
end $$;
revoke all on function public.trg_sync_district_managers() from public, anon, authenticated;

drop trigger if exists sync_district_managers on manager_box;
create trigger sync_district_managers after insert or update or delete on manager_box
  for each statement execute function trg_sync_district_managers();
drop trigger if exists sync_district_managers on managers;
create trigger sync_district_managers after update of status, role_type on managers
  for each statement execute function trg_sync_district_managers();
drop trigger if exists sync_district_managers on box_district;
create trigger sync_district_managers after insert or update or delete on box_district
  for each statement execute function trg_sync_district_managers();

-- p_manager = an existing manager, or null + p_code / p_name for a new one (a resigned manager's code is re-activated).
create or replace function public.hire_manager_to_district(
  p_line smallint, p_district text, p_first_day date,
  p_manager integer default null, p_code text default null, p_name text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_m managers; v_boxes int[]; v_todo int[]; v_clash text;
begin
  perform assert_admin();
  if p_first_day is null then raise exception 'The first day is required.'; end if;

  select array_agg(b.id order by b.id) into v_boxes
    from box_district bd join boxes b on b.id = bd.box_id
   where b.line_id = p_line and bd.district = p_district;
  if v_boxes is null then raise exception 'No boxes in district % of this line.', p_district; end if;

  if p_manager is not null then
    select * into v_m from managers where id = p_manager;
    if not found then raise exception 'Unknown manager.'; end if;
    if v_m.status <> 'Active' then raise exception '% has resigned. Hire them again with their code.', v_m.name; end if;
  else
    if nullif(trim(p_name), '') is null then raise exception 'The manager name is required.'; end if;
    select * into v_m from managers where code = nullif(trim(p_code), '');
    if found then
      if v_m.status = 'Active' then raise exception 'Code % already belongs to %.', v_m.code, v_m.name; end if;
      update managers set status = 'Active', resign_date = null, name = trim(p_name) where id = v_m.id returning * into v_m;
    else
      insert into managers(code, name, status, hire_date)
      values (nullif(trim(p_code), ''), trim(p_name), 'Active', p_first_day) returning * into v_m;
    end if;
  end if;
  if v_m.role_type <> 'DM' then raise exception '% is not a district manager (%).', v_m.name, v_m.role_type; end if;

  -- boxes this manager already holds from the first day on stay as they are
  select array_agg(x) into v_todo from unnest(v_boxes) x
   where not exists (select 1 from manager_box mb where mb.box_id = x and mb.manager_id = v_m.id
                      and mb.valid_from <= p_first_day and mb.valid_to is null);
  if v_todo is null then raise exception '% already has every box of this district.', v_m.name; end if;

  select string_agg(b.name || ' (' || m.name || ' from ' || mb.valid_from || ')', ', ') into v_clash
    from manager_box mb join boxes b on b.id = mb.box_id join managers m on m.id = mb.manager_id
   where mb.box_id = any(v_todo) and mb.valid_from >= p_first_day and mb.manager_id <> v_m.id;
  if v_clash is not null then raise exception 'Another manager starts on or after %: %. Choose a later first day.', p_first_day, v_clash; end if;

  delete from manager_box where box_id = any(v_todo) and valid_from >= p_first_day and manager_id = v_m.id;
  update manager_box set valid_to = p_first_day - 1
   where box_id = any(v_todo) and valid_from < p_first_day and coalesce(valid_to, 'infinity') >= p_first_day;
  insert into manager_box(manager_id, box_id, valid_from) select v_m.id, x, p_first_day from unnest(v_todo) x;
  insert into personnel_events(event_type, manager_id, box_id, event_date, created_by)
  select 'manager_assign', v_m.id, x, p_first_day, auth.uid() from unnest(v_todo) x;

  perform rebuild_org_from(p_first_day);
  return jsonb_build_object('manager_id', v_m.id, 'name', v_m.name, 'boxes', cardinality(v_todo));
end $$;
revoke all on function public.hire_manager_to_district(smallint, text, date, integer, text, text) from public, anon;
grant execute on function public.hire_manager_to_district(smallint, text, date, integer, text, text) to authenticated;

select sync_district_managers();
