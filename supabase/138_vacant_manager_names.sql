-- 138: a manager who left shows as "Vacant <District> <Line>" in every report, from the first month after he left.
-- The months he worked keep his name. Numbers do not change, only who the row belongs to.
-- * Every manager position (district of a line) gets an id: district_manager.pos_id.
-- * v_org_month = org_month, but a missing / departed manager is replaced by the NEGATIVE position id.
-- * v_manager_names = id -> name for both: people (id > 0) and vacant positions (id < 0).
-- The report functions and views below read these two instead of org_month / managers. org_month itself stays as it is.

alter table district_manager add column if not exists pos_id integer generated always as identity;
create unique index if not exists district_manager_pos_id_key on district_manager(pos_id);

create or replace view v_org_month with (security_invoker = true) as
select o.month, o.territory_id, o.line_id, o.box_id, o.rep_id,
       case when o.manager_id is not null and not coalesce(m.resign_date < o.month, false) then o.manager_id
            else -dm.pos_id end as manager_id,
       o.nsm_id
  from org_month o
  left join managers m on m.id = o.manager_id
  left join box_district bd on bd.box_id = o.box_id
  left join district_manager dm on dm.line_id = o.line_id and dm.district = bd.district;

create or replace view v_manager_names with (security_invoker = true) as
select m.id, m.name, true as in_use from managers m
union all
select -dm.pos_id, 'Vacant ' || dm.district || ' ' || l.name,
       exists (select 1 from v_org_month v where v.manager_id = -dm.pos_id)
  from district_manager dm join lines l on l.id = dm.line_id;

revoke all on v_org_month, v_manager_names from anon, authenticated;
grant select on v_org_month, v_manager_names to authenticated;

-- Patch the live definitions (several are newer than the files in this folder). Stops if a text is not found.
do $patch$
declare e record; v_def text; v_new text; v_opts text; v_oid oid;
begin
  for e in
    select x.kind, x.name, array_agg(x.old order by x.n) as olds, array_agg(x.new order by x.n) as news
      from (values
        (1,'f','coaching_rep_summary','from org_month om join managers mg on','from v_org_month om join v_manager_names mg on'),
        (2,'f','coaching_skill_matrix','from org_month om','from v_org_month om'),
        (3,'f','coaching_skill_matrix','join managers mg on','join v_manager_names mg on'),
        (4,'f','dash_effort_matrix','left join managers m on','left join v_manager_names m on'),
        (5,'f','dash_sales_series','left join org_month om','left join v_org_month om'),
        (6,'f','dash_sales_series','left join managers mg on','left join v_manager_names mg on'),
        (7,'f','dash_territory_month','left join org_month om','left join v_org_month om'),
        (8,'f','dash_territory_month','left join managers mg on','left join v_manager_names mg on'),
        (9,'f','kpi_range','from org_month om','from v_org_month om'),
        (10,'f','employee_performance_range','from org_month om','from v_org_month om'),
        (11,'f','sales_by_employee','left join managers mm on','left join v_manager_names mm on'),
        (12,'f','sales_gap','left join managers mm on','left join v_manager_names mm on'),
        (13,'f','sales_gap','left join managers m on','left join v_manager_names m on'),
        (14,'f','sales_rep_actions','left join managers m on','left join v_manager_names m on'),
        (15,'f','sales_rep_product','left join managers m on','left join v_manager_names m on'),
        (16,'f','speciality_roi_territories','from org_month om','from v_org_month om'),
        (17,'f','speciality_roi_territories','left join managers mg on','left join v_manager_names mg on'),
        (18,'f','speciality_roi_territories_scope','from org_month om','from v_org_month om'),
        (19,'f','speciality_roi_territories_scope','left join managers mg on','left join v_manager_names mg on'),
        (20,'f','suspicious_clusters_v2','from org_month om','from v_org_month om'),
        (21,'f','box_overview','bd.district, dm_m.name,','bd.district, coalesce(dm_m.name, ''Vacant '' || bd.district || '' '' || l.name),'),
        (22,'f','box_overview','from org_month om join managers m on','from v_org_month om join v_manager_names m on'),
        (23,'f','dash_company','left join org_month om on om.month = s.month','left join v_org_month om on om.month = s.month'),
        (24,'f','dash_company','from org_month om where om.month = k.month','from v_org_month om where om.month = k.month'),
        (25,'f','dash_company','from b join org_month o on o.month = b.last_sales where','from b join v_org_month o on o.month = b.last_sales where'),
        (26,'f','dash_company','''active'', status = ''Active'')), ''[]'') from managers)','''active'', id < 0 or status = ''Active'')), ''[]'') from (select id, name, status from managers union all select id, name, null from v_manager_names where id < 0) mn)'),
        -- his own coverage rows stay, but a range that starts after he left shows the vacant position
        (27,'f','manager_coverage','select p.manager_id, mg.name,','select p.manager_id, case when mg.resign_date < (select f from pm) then coalesce((select vn.name from v_org_month vo join v_manager_names vn on vn.id = vo.manager_id where vo.rep_id = p.rep_id and vo.manager_id < 0 and vo.month between (select f from pm) and (select t from pm) limit 1), mg.name) else mg.name end,'),
        (28,'f','manager_coverage_spec','select p.manager_id, mg.name,','select p.manager_id, case when mg.resign_date < (select f from pm) then coalesce((select vn.name from v_org_month vo join v_manager_names vn on vn.id = vo.manager_id where vo.rep_id = p.rep_id and vo.manager_id < 0 and vo.month between (select f from pm) and (select t from pm) limit 1), mg.name) else mg.name end,'),
        (40,'v','v_rep_org_month','org_month o','v_org_month o'),
        (41,'v','v_rep_org_month','JOIN managers m ON','JOIN v_manager_names m ON'),
        (42,'v','v_kpi_rep','FROM org_month','FROM v_org_month org_month'),
        (43,'v','v_sales_cube','JOIN org_month om','JOIN v_org_month om'),
        (44,'v','v_speciality_mix','FROM org_month','FROM v_org_month org_month'),
        (45,'v','v_speciality_mix','JOIN managers mg ON','JOIN v_manager_names mg ON'),
        (46,'v','v_visits_capacity','JOIN managers mg ON','JOIN v_manager_names mg ON')
      ) x(n, kind, name, old, new)
     group by x.kind, x.name
  loop
    if e.kind = 'f' then
      select p.oid into strict v_oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = e.name;
      v_def := replace(pg_get_functiondef(v_oid), E'\r', '');
    else
      v_oid := ('public.' || e.name)::regclass;
      v_def := pg_get_viewdef(v_oid);
      select array_to_string(reloptions, ', ') into v_opts from pg_class where oid = v_oid;
    end if;
    continue when v_def like '%v_org_month%' or v_def like '%v_manager_names%'; -- already patched
    v_new := v_def;
    for i in 1 .. array_length(e.olds, 1) loop
      if position(e.olds[i] in v_new) = 0 then raise exception '%: text not found: %', e.name, e.olds[i]; end if;
      v_new := replace(v_new, e.olds[i], e.news[i]);
    end loop;
    if e.kind = 'v' then
      v_new := format('create or replace view public.%I %s as %s', e.name, case when v_opts is null then '' else 'with (' || v_opts || ')' end, v_new);
    end if;
    execute v_new;
  end loop;
end $patch$;
